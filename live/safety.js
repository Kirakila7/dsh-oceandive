/**
 * OceanDive Live — Hard Local Safety Gate, Confirmation Queue & 6-Clock Telemetry.
 *
 * Unlike prompt-only rules, this gate runs in local code before ANY OS input is
 * dispatched. Neither Gemini Live nor MCP tool callers can bypass a local
 * confirmation gate once an action is classified as high-risk or blocked.
 */

import { randomBytes } from 'node:crypto'

const DESTRUCTIVE_TARGET_RE = /\b(send|submit|delete|remove|trash|erase|purge|pay|checkout|purchase|buy now|order|confirm payment|transfer|publish|post|tweet|share publicly|grant|allow all|authorize|uninstall|format|wipe|reset|revoke|sign out|logout)\b|(发送|提交|删除|移除|清空|永久删除|支付|付款|下单|购买|转账|发布|授权|卸载|格式化|注销|退出登录)/iu

const DANGEROUS_TEXT_RE = /\b(rm\s+-rf|sudo\s+|mkfs\.|dd\s+if=|curl\s+[^|\n]+\|\s*(?:ba)?sh|wget\s+[^|\n]+\|\s*(?:ba)?sh|chmod\s+777|diskutil\s+erase)/iu

const DANGEROUS_COMBO_RE = /^(?:cmd\+backspace|cmd\+shift\+delete|ctrl\+alt\+delete|alt\+f4|cmd\+q)$/iu

const PASSWORD_TARGET_RE = /\b(password|passcode|pin code|otp|secret|api[ _-]?key|token|credit card|cvv|ssn)\b|(密码|口令|验证码|密钥|信用卡|安全码)/iu

/**
 * Evaluate a single parsed action command against hard local safety rules.
 *
 * @param {object} command - Parsed command from `parseActionLine`.
 * @param {{ resolvedElement?: { role?: string, title?: string, secure?: boolean } | null }} [context]
 * @returns {{ decision: 'allow' | 'confirm' | 'block', reason: string | null, category: string | null }}
 */
export function evaluateActionSafety(command, context = {}) {
  const el = context.resolvedElement ?? null

  // Hard block: never read/inject into secure password fields automatically unless explicitly allowed via confirmation.
  if (el?.secure === true || el?.role === 'AXSecureTextField') {
    return {
      decision: 'confirm',
      category: 'credential',
      reason: 'Target is a secure password/credential field; requires explicit local human confirmation.',
    }
  }

  if (command.verb === 'type') {
    if (DANGEROUS_TEXT_RE.test(command.text)) {
      return {
        decision: 'block',
        category: 'dangerous-shell',
        reason: `Refused dangerous shell command pattern in typed text: "${command.text.slice(0, 60)}"`,
      }
    }
    if (PASSWORD_TARGET_RE.test(command.text)) {
      return {
        decision: 'confirm',
        category: 'credential',
        reason: 'Typed text mentions a secret/credential pattern; confirm locally before typing.',
      }
    }
  }

  if (command.verb === 'press' && DANGEROUS_COMBO_RE.test(command.combo)) {
    return {
      decision: 'confirm',
      category: 'destructive-shortcut',
      reason: `Shortcut "${command.combo}" can delete data or quit an app; requires local confirmation.`,
    }
  }

  const labelText = [
    command.target,
    command.fromTarget,
    command.toTarget,
    el?.title,
    el?.description,
  ].filter(Boolean).join(' ')

  if (labelText && PASSWORD_TARGET_RE.test(labelText)) {
    return {
      decision: 'confirm',
      category: 'credential',
      reason: `Target "${labelText}" appears to be a credential/payment field; confirm locally first.`,
    }
  }

  if (labelText && DESTRUCTIVE_TARGET_RE.test(labelText)) {
    return {
      decision: 'confirm',
      category: 'high-risk-ui',
      reason: `Action "${command.verb}" on "${labelText}" may send, delete, pay, publish, or change permissions.`,
    }
  }

  return { decision: 'allow', category: null, reason: null }
}

/**
 * Local confirmation gate + audit log + 6-clock telemetry store.
 * Confirmation tokens are generated locally and can ONLY be resolved by
 * a local human interaction (macOS HUD button or local Studio UI click).
 */
export class SafetyGate {
  constructor({ confirmTimeoutMs = 45_000, now = () => Date.now(), onPrompt = null } = {}) {
    this.confirmTimeoutMs = confirmTimeoutMs
    this.now = now
    this.onPrompt = onPrompt
    this.pending = new Map()
    this.audit = []
    this.paused = false
    this.pauseReason = null
  }

  pause(reason = 'user_interrupt') {
    this.paused = true
    this.pauseReason = reason
    this.record({ kind: 'pause', reason })
  }

  resume() {
    this.paused = false
    this.pauseReason = null
    this.record({ kind: 'resume' })
  }

  emergencyStop(reason = 'double_escape') {
    const started = this.now()
    this.paused = true
    this.pauseReason = reason
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer)
      entry.resolve({ approved: false, reason: 'emergency_stop' })
      this.pending.delete(id)
    }
    const ackMs = Math.max(0, this.now() - started)
    this.record({ kind: 'emergency_stop', reason, ackMs })
    return { stopped: true, reason, ackMs }
  }

  /**
   * Request local human confirmation for a high-risk action.
   * MCP callers cannot approve their own confirmation; only `resolveConfirmation`
   * invoked by the local HUD/Studio UI can approve it.
   */
  requestConfirmation({ summary, category, reason, command }) {
    const id = `cf_${randomBytes(6).toString('hex')}`
    const createdAt = this.now()
    const expiresAt = createdAt + this.confirmTimeoutMs
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return
        this.pending.delete(id)
        this.record({ kind: 'confirm_timeout', id, category, summary })
        resolve({ approved: false, id, reason: 'confirmation_timeout' })
      }, this.confirmTimeoutMs)
      if (typeof timer.unref === 'function') timer.unref()

      const payload = { id, summary, category, reason, command, createdAt, expiresAt }
      this.pending.set(id, { payload, resolve, timer })
      this.record({ kind: 'confirm_requested', id, category, summary })
      try {
        this.onPrompt?.(payload)
      } catch {
        // UI callback errors must never bypass the gate.
      }
    })
  }

  /** Called exclusively by the local macOS HUD or local Studio UI. */
  resolveConfirmation(id, approved, source = 'local_ui') {
    const entry = this.pending.get(id)
    if (!entry) return { ok: false, error: 'confirmation_not_found' }
    clearTimeout(entry.timer)
    this.pending.delete(id)
    this.record({ kind: approved ? 'confirm_approved' : 'confirm_denied', id, source, summary: entry.payload.summary })
    entry.resolve({ approved: Boolean(approved), id, source })
    return { ok: true, id, approved: Boolean(approved) }
  }

  listPending() {
    return [...this.pending.values()].map(({ payload }) => ({ ...payload }))
  }

  /**
   * Record an audit/6-clock event:
   * clocks: { observeMs, transportMs, inferMs, resolveMs, dispatchMs, verifyMs }
   */
  record(entry) {
    const item = { at: this.now(), ...entry }
    this.audit.push(item)
    if (this.audit.length > 200) this.audit.shift()
    return item
  }

  snapshot() {
    return {
      paused: this.paused,
      pauseReason: this.pauseReason,
      pendingConfirmations: this.listPending(),
      recentAudit: this.audit.slice(-25),
    }
  }
}
