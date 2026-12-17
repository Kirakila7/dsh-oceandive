/**
 * OceanDive Live — Core Multimodal Desktop Companion Engine.
 *
 * Orchestrates:
 * 1. Gemini Live WebSocket session (audio + <=1fps screen + semantic tool calling + session resumption)
 * 2. 1ms instant EN/ZH local fast-path commands
 * 3. macOS native Swift helper (AX semantic resolver, CGEvent executor, capture-excluded HUD,
 *    physical mouse-move pause, and double-Esc emergency kill switch)
 * 4. Hard local Safety Gate (destructive/credential actions pause behind local Confirm/Cancel)
 * 5. Four operating modes: `drive`, `guide`, `dry-run`, `demo` (zero-API-key interactive showcase)
 * 6. Six-clock latency telemetry per action (observe, transport, infer, resolve, dispatch, verify)
 */

import { EventEmitter } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import {
  DEFAULT_LIVE_MODEL,
  GeminiLiveClient,
  LIVE_MODEL_PRESETS,
} from './gemini-live.js'
import { createDesktopBridge } from './desktop-bridge.js'
import { detectSubscriptions } from './subscriptions.js'
import {
  VALID_MODES,
  matchInstantCommand,
  parseActionLine,
  parseDrawLine,
} from './protocol.js'
import { SafetyGate, evaluateActionSafety } from './safety.js'

const execFileAsync = promisify(execFile)

export class OceanDiveEngine extends EventEmitter {
  constructor({
    bridge = createDesktopBridge(),
    safety = null,
    apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '',
    model = DEFAULT_LIVE_MODEL,
    mode = 'dry-run',
    voiceName = 'Aoede',
    now = () => Date.now(),
    WebSocketImpl = globalThis.WebSocket,
  } = {}) {
    super()
    this.bridge = bridge
    this.apiKey = apiKey
    this.model = model
    this.mode = VALID_MODES.includes(mode) ? mode : 'dry-run'
    this.voiceName = voiceName
    this.now = now
    this.WebSocketImpl = WebSocketImpl

    this.safety = safety ?? new SafetyGate({
      now,
      onPrompt: (payload) => {
        this.bridge.sendHUD({
          op: 'confirm',
          id: payload.id,
          summary: payload.summary,
          reason: payload.reason,
        })
        this.emit('confirm_request', payload)
      },
    })

    this.live = null
    this.liveState = 'idle' // idle | connecting | live | paused | demo | error
    this.refCache = new Map() // t1 -> element snapshot
    this.activeDrawings = []
    this.captureTimer = null
    this.metrics = {
      startedAt: null,
      actionsExecuted: 0,
      instantCommands: 0,
      annotationsDrawn: 0,
      confirmationsRequested: 0,
      interrupts: 0,
      lastClocks: null,
    }

    this.bridge.on('hud_event', (evt) => this._handleHudEvent(evt))
  }

  _handleHudEvent(evt) {
    if (!evt || typeof evt !== 'object') return
    if (evt.event === 'user_interrupt') {
      this.metrics.interrupts += 1
      this.safety.pause(evt.reason || 'mouse_moved')
      if (this.liveState === 'live') this.liveState = 'paused'
      this.emit('state', this.status())
      this.emit('event', { type: 'user_interrupt', reason: evt.reason || 'mouse_moved' })
    } else if (evt.event === 'emergency_stop') {
      this.metrics.interrupts += 1
      const outcome = this.emergencyStop(evt.reason || 'double_escape')
      this.emit('event', { type: 'emergency_stop', ...outcome })
    } else if (evt.event === 'confirm_response') {
      this.resolveConfirmation(evt.id, Boolean(evt.approved), 'macos_hud')
    }
  }

  setMode(nextMode) {
    if (!VALID_MODES.includes(nextMode)) {
      return { ok: false, error: `invalid mode "${nextMode}"; valid: ${VALID_MODES.join(', ')}` }
    }
    this.mode = nextMode
    this.bridge.sendHUD({
      op: 'status',
      mode: this.mode,
      text: `Mode: ${this.mode}`,
      aiActive: this.liveState === 'live' && !this.safety.paused,
    })
    this.emit('state', this.status())
    return { ok: true, mode: this.mode }
  }

  async doctor({ probeOllama = false } = {}) {
    const [host, subscriptions] = await Promise.all([
      this.bridge.doctor(),
      detectSubscriptions({ platform: this.bridge.platform, probeOllama }),
    ])
    const hasGeminiKey = Boolean(this.apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)
    const missing = []
    if (host.platform === 'darwin') {
      if (!host.accessibility) {
        missing.push('Grant Accessibility permission in System Settings > Privacy & Security > Accessibility (needed for AX semantic lookup & clicks).')
      }
      if (!host.screenRecording) {
        missing.push('Grant Screen Recording permission in System Settings > Privacy & Security > Screen Recording (needed for live screen stream).')
      }
    }
    if (!hasGeminiKey && !subscriptions.zeroKeyReady) {
      missing.push('Set GEMINI_API_KEY for full-duplex Gemini Live voice+video, or enable OceanDive inside Antigravity Desktop / DSH Desktop to reuse your existing subscription with zero API key.')
    }
    return {
      ok: true,
      version: '1.0.0',
      readyForLive: hasGeminiKey && (host.platform !== 'darwin' || (host.accessibility && host.screenRecording)),
      readyForSubscriptionReuse: subscriptions.zeroKeyReady,
      readyForDemo: true,
      hasGeminiKey,
      subscriptions,
      model: this.model,
      availableModels: LIVE_MODEL_PRESETS,
      mode: this.mode,
      liveState: this.liveState,
      host,
      missing,
    }
  }

  status() {
    return {
      liveState: this.liveState,
      mode: this.mode,
      model: this.model,
      voiceName: this.voiceName,
      hasGeminiKey: Boolean(this.apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
      hudRunning: Boolean(this.bridge.hudProc),
      framesSent: this.live?.framesSent ?? 0,
      framesSkipped: this.live?.framesSkipped ?? 0,
      reconnects: this.live?.reconnectCount ?? 0,
      safety: this.safety.snapshot(),
      metrics: { ...this.metrics },
      activeDrawings: [...this.activeDrawings],
    }
  }

  /** Inspect current desktop AX tree (passwords automatically redacted). */
  async inspectScreen({ maxElements = 100 } = {}) {
    const t0 = this.now()
    const tree = await this.bridge.axTree(maxElements)
    const observeMs = this.now() - t0
    if (tree.ok && Array.isArray(tree.elements)) {
      this.refCache.clear()
      for (const el of tree.elements) {
        if (el?.ref) this.refCache.set(el.ref.toLowerCase(), el)
      }
    }
    return { ...tree, observeMs }
  }

  /** Semantic element lookup: checks live ref cache (`t1`) then macOS AX tree. */
  async findElement(target) {
    const key = String(target ?? '').trim()
    if (!key) return { ok: false, found: false, error: 'target is required' }
    if (/^t\d+$/iu.test(key) && this.refCache.has(key.toLowerCase())) {
      const cached = this.refCache.get(key.toLowerCase())
      return { ok: true, found: true, cached: true, best: cached, matches: [cached] }
    }
    const res = await this.bridge.find(key)
    if (res.ok && res.best?.ref) {
      this.refCache.set(res.best.ref.toLowerCase(), res.best)
    }
    return res
  }

  /** Resolve a semantic target string into coordinates + AX metadata. */
  async _resolveTarget(target) {
    const t0 = this.now()
    const found = await this.findElement(target)
    const resolveMs = this.now() - t0
    if (!found.ok || !found.found || !found.best) {
      return { ok: false, resolveMs, error: `Could not locate @"${target}" via Accessibility tree` }
    }
    return {
      ok: true,
      resolveMs,
      x: found.best.centerX,
      y: found.best.centerY,
      element: found.best,
    }
  }

  /**
   * Draw click-through, capture-excluded annotations on the desktop HUD & Studio.
   */
  async drawLines(lines, { ttlMs = 6000 } = {}) {
    if (!Array.isArray(lines) || lines.length === 0) {
      return { ok: false, error: 'lines must be a non-empty array' }
    }
    const resolvedShapes = []
    for (const rawLine of lines.slice(0, 12)) {
      const parsed = parseDrawLine(rawLine)
      if (!parsed.ok) return { ok: false, error: parsed.error, line: rawLine }
      const shape = { ...parsed.shape }
      if (shape.kind === 'clear') {
        this.activeDrawings = []
        this.bridge.sendHUD({ op: 'clear' })
        this.emit('draw', { shapes: [] })
        return { ok: true, cleared: true, count: 0 }
      }
      if (shape.target) {
        const loc = await this._resolveTarget(shape.target)
        if (!loc.ok) {
          // Still surface a helpful answer/label fallback coordinates when AX unavailable
          shape.x = shape.x ?? 420
          shape.y = shape.y ?? 260
          shape.unresolved = true
        } else {
          shape.x = loc.x
          shape.y = loc.y
        }
      }
      if (shape.fromTarget) {
        const loc = await this._resolveTarget(shape.fromTarget)
        shape.x = loc.ok ? loc.x : 220
        shape.y = loc.ok ? loc.y : 220
      }
      if (shape.toTarget) {
        const loc = await this._resolveTarget(shape.toTarget)
        shape.x2 = loc.ok ? loc.x : 480
        shape.y2 = loc.ok ? loc.y : 280
      }
      if (shape.kind === 'arrow' && shape.x1 !== undefined) {
        shape.x = shape.x1
        shape.y = shape.y1
      }
      resolvedShapes.push(shape)
    }

    this.activeDrawings = resolvedShapes
    this.metrics.annotationsDrawn += resolvedShapes.length
    this.bridge.sendHUD({ op: 'draw', shapes: resolvedShapes, ttlMs })
    this.emit('draw', { shapes: resolvedShapes, ttlMs })
    return { ok: true, count: resolvedShapes.length, shapes: resolvedShapes }
  }

  /**
   * Execute semantic action lines through the mode guard + hard local safety gate.
   * Neither Gemini Live nor MCP can bypass high-risk confirmation or Guide/Dry-run mode.
   */
  async actLines(lines, { source = 'live' } = {}) {
    if (!Array.isArray(lines) || lines.length === 0) {
      return { ok: false, error: 'lines must be a non-empty array' }
    }
    if (this.safety.paused) {
      return {
        ok: false,
        paused: true,
        reason: this.safety.pauseReason || 'paused',
        error: 'OceanDive is paused. Resume before dispatching desktop actions.',
      }
    }
    if (this.mode === 'guide') {
      return {
        ok: false,
        mode: 'guide',
        error: 'OceanDive is in Guide mode (annotate & explain only). Switch to Drive mode to click or type, or use draw() instead.',
      }
    }

    const results = []
    for (const rawLine of lines.slice(0, 12)) {
      if (this.safety.paused) {
        results.push({ line: rawLine, ok: false, aborted: true, reason: 'paused_mid_batch' })
        break
      }

      const tStart = this.now()
      const parsed = parseActionLine(rawLine)
      if (!parsed.ok) {
        results.push({ line: rawLine, ok: false, error: parsed.error })
        continue
      }
      const cmd = { ...parsed.command }

      if (cmd.verb === 'wait') {
        await new Promise((r) => setTimeout(r, cmd.ms))
        results.push({ line: rawLine, ok: true, verb: 'wait', ms: cmd.ms })
        continue
      }
      if (cmd.verb === 'say' || cmd.verb === 'done') {
        this.bridge.sendHUD({ op: 'status', mode: this.mode, text: cmd.text || 'Done' })
        this.emit('caption', { text: cmd.text, kind: cmd.verb })
        results.push({ line: rawLine, ok: true, verb: cmd.verb, text: cmd.text })
        continue
      }

      // Resolve semantic @"target" via macOS AX tree
      let resolvedElement = null
      let resolveMs = 0
      if (cmd.target) {
        const loc = await this._resolveTarget(cmd.target)
        resolveMs = loc.resolveMs
        if (loc.ok) {
          cmd.x = loc.x
          cmd.y = loc.y
          resolvedElement = loc.element
        } else if (this.mode === 'drive') {
          results.push({ line: rawLine, ok: false, error: loc.error, resolveMs })
          continue
        }
      }

      // Hard local Safety Gate (ALWAYS evaluated, even in dry-run so users can verify guards!)
      const verdict = evaluateActionSafety(cmd, { resolvedElement })
      if (verdict.decision === 'block') {
        this.safety.record({ kind: 'blocked', source, line: rawLine, category: verdict.category, reason: verdict.reason })
        results.push({ line: rawLine, ok: false, blocked: true, category: verdict.category, reason: verdict.reason })
        continue
      }

      if (verdict.decision === 'confirm') {
        this.metrics.confirmationsRequested += 1
        const confirmation = await this.safety.requestConfirmation({
          summary: rawLine,
          category: verdict.category,
          reason: verdict.reason,
          command: cmd,
        })
        if (!confirmation.approved) {
          results.push({
            line: rawLine,
            ok: false,
            denied: true,
            category: verdict.category,
            reason: confirmation.reason || 'denied_by_user',
          })
          continue
        }
      }

      // Dry-run or Demo mode: highlight on HUD instead of touching OS input!
      if (this.mode === 'dry-run' || this.mode === 'demo') {
        const previewX = cmd.x ?? 460
        const previewY = cmd.y ?? 280
        await this.drawLines([`circle ${previewX} ${previewY} 26`, `label ${previewX} ${previewY} "Dry-run: ${cmd.verb}"`], { ttlMs: 4000 })
        const clocks = { resolveMs, dispatchMs: 0, totalMs: this.now() - tStart }
        this.metrics.lastClocks = clocks
        this.safety.record({ kind: 'dry_run_action', source, line: rawLine, clocks })
        results.push({ line: rawLine, ok: true, dryRun: true, verb: cmd.verb, x: cmd.x ?? null, y: cmd.y ?? null, clocks })
        continue
      }

      // Live Drive execution on macOS
      this.bridge.sendHUD({ op: 'status', mode: this.mode, text: rawLine, aiActive: true })
      const execResult = await this.bridge.act(cmd)
      const clocks = {
        resolveMs,
        dispatchMs: execResult.dispatchMs ?? 0,
        totalMs: this.now() - tStart,
      }
      this.metrics.lastClocks = clocks
      if (execResult.ok) this.metrics.actionsExecuted += 1
      this.safety.record({ kind: execResult.ok ? 'action_ok' : 'action_error', source, line: rawLine, clocks })
      results.push({ line: rawLine, ...execResult, clocks })
    }

    return {
      ok: results.every((r) => r.ok),
      mode: this.mode,
      results,
    }
  }

  /**
   * Handle user speech/text utterance:
   * 1. Check 1ms local instant command grammar first (scroll, next tab, stop, mode switch)
   * 2. Otherwise forward to active Gemini Live session (or run Demo walkthrough)
   */
  async handleUtterance(text, { source = 'user' } = {}) {
    const t0 = this.now()
    const instant = matchInstantCommand(text, this.bridge.platform)
    if (instant) {
      this.metrics.instantCommands += 1
      if (instant.kind === 'stop') {
        const stopped = this.emergencyStop('voice_stop')
        return { ok: true, fastPath: true, latencyMs: this.now() - t0, ...stopped }
      }
      if (instant.kind === 'mode') {
        const switched = this.setMode(instant.mode)
        return { ok: true, fastPath: true, latencyMs: this.now() - t0, ...switched }
      }
      if (instant.kind === 'actions') {
        const actRes = await this.actLines(instant.lines, { source: `instant:${source}` })
        return { ok: actRes.ok, fastPath: true, label: instant.label, latencyMs: this.now() - t0, ...actRes }
      }
    }

    if (this.liveState === 'demo') {
      return this.runDemoScript(text)
    }

    if (this.live && this.live.setupDone) {
      this.live.sendText(text)
      return { ok: true, fastPath: false, sentToLive: true }
    }

    return {
      ok: false,
      error: 'No active Gemini Live session. Start Live mode or Demo mode first.',
    }
  }

  /** Start a full Gemini Live session (real audio+video WebSocket + native macOS HUD). */
  async startLive({
    apiKey = this.apiKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '',
    model = this.model,
    mode = this.mode,
    voiceName = this.voiceName,
    withHUD = true,
    recordVisible = false,
    autoCaptureFps = 1,
  } = {}) {
    if (VALID_MODES.includes(mode)) this.mode = mode
    this.model = model || DEFAULT_LIVE_MODEL
    this.voiceName = voiceName || this.voiceName
    if (apiKey) this.apiKey = apiKey

    this.safety.resume()
    this.metrics.startedAt = this.now()

    const supportsNativeDesktop = this.bridge.isMacOS?.() || this.bridge.isWindows?.()
    if (withHUD && supportsNativeDesktop) {
      await this.bridge.startHUD({ recordVisible })
      this.bridge.sendHUD({ op: 'status', mode: this.mode, text: 'Connecting…', aiActive: false })
    }

    // Zero-API-key interactive Demo mode
    if (this.mode === 'demo' || !this.apiKey) {
      this.mode = 'demo'
      this.liveState = 'demo'
      this.bridge.sendHUD({ op: 'status', mode: 'demo', text: 'Demo ready (no API key needed)', aiActive: false })
      this.emit('state', this.status())
      return {
        ok: true,
        mode: 'demo',
        liveState: 'demo',
        note: this.apiKey ? 'Started in interactive Demo mode.' : 'GEMINI_API_KEY not set; started in zero-key Demo mode.',
      }
    }

    this.liveState = 'connecting'
    this.emit('state', this.status())

    const client = new GeminiLiveClient({
      apiKey: this.apiKey,
      model: this.model,
      voiceName: this.voiceName,
      maxFps: autoCaptureFps,
      WebSocketImpl: this.WebSocketImpl,
      now: this.now,
    })
    this.live = client

    client.on('ready', () => {
      this.liveState = 'live'
      this.bridge.sendHUD({ op: 'status', mode: this.mode, text: 'Listening & watching…', aiActive: true })
      this.emit('state', this.status())
    })

    client.on('audio', (chunk) => this.emit('audio', chunk))
    client.on('text', (text) => this.emit('text', text))
    client.on('input_transcript', (text) => {
      this.emit('input_transcript', text)
      // Check fast-path emergency stop even on partial voice transcripts!
      const instant = matchInstantCommand(text, this.bridge.platform)
      if (instant?.kind === 'stop') {
        this.emergencyStop('voice_barge_in_stop')
      }
    })
    client.on('output_transcript', (text) => {
      this.bridge.sendHUD({ op: 'status', mode: this.mode, text: text.slice(0, 80), aiActive: !this.safety.paused })
      this.emit('output_transcript', text)
    })
    client.on('interrupted', () => {
      this.emit('interrupted')
    })
    client.on('usage', (usage) => this.emit('usage', usage))
    client.on('error', (err) => this.emit('error', err))

    client.on('go_away', async () => {
      // Seamless session resumption before server closes long-lived socket
      try {
        await client.reconnect()
      } catch (err) {
        this.liveState = 'error'
        this.emit('error', err)
      }
    })

    client.on('close', async (info) => {
      if (info.resumable && this.live === client) {
        try {
          await client.reconnect()
          return
        } catch {
          // Fall through to idle
        }
      }
      if (this.live === client) {
        this.liveState = 'idle'
        this._stopCaptureLoop()
        this.emit('state', this.status())
      }
    })

    client.on('tool_call', async (call) => {
      const response = await this._dispatchLiveToolCall(call)
      client.sendToolResponses([{ id: call.id, name: call.name, response }])
    })

    try {
      await client.connect()
      if (autoCaptureFps > 0 && supportsNativeDesktop) {
        this._startCaptureLoop(autoCaptureFps)
      }
      return { ok: true, mode: this.mode, model: this.model, liveState: this.liveState }
    } catch (error) {
      this.liveState = 'error'
      this.emit('state', this.status())
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async _dispatchLiveToolCall(call) {
    this.emit('tool_call', call)
    try {
      if (call.name === 'act') {
        return await this.actLines(call.args?.lines ?? [], { source: 'gemini_live' })
      }
      if (call.name === 'find') {
        return await this.findElement(call.args?.target ?? '')
      }
      if (call.name === 'draw') {
        return await this.drawLines(call.args?.lines ?? [])
      }
      if (call.name === 'say') {
        const text = String(call.args?.text ?? '')
        this.bridge.sendHUD({ op: 'status', mode: this.mode, text })
        this.emit('caption', { text, kind: 'say' })
        return { ok: true, shown: true }
      }
      if (call.name === 'mode') {
        return this.setMode(call.args?.mode)
      }
      return { ok: false, error: `unknown live tool ${call.name}` }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  _startCaptureLoop(fps = 1) {
    this._stopCaptureLoop()
    const intervalMs = Math.max(500, Math.round(1000 / Math.max(0.2, fps)))
    let inFlight = false
    this.captureTimer = setInterval(async () => {
      if (inFlight || !this.live || !this.live.setupDone || this.safety.paused) return
      inFlight = true
      try {
        const shot = await this.bridge.capture({ maxWidth: 1024, quality: 0.6 })
        if (shot.ok && shot.dataBase64) {
          this.live.sendScreenFrame(shot.dataBase64)
        }
      } finally {
        inFlight = false
      }
    }, intervalMs)
    if (typeof this.captureTimer.unref === 'function') this.captureTimer.unref()
  }

  _stopCaptureLoop() {
    if (this.captureTimer) {
      clearInterval(this.captureTimer)
      this.captureTimer = null
    }
  }

  pushAudioBase64(base64Pcm, sampleRate = 16000) {
    if (!this.live || !this.live.setupDone) return false
    return this.live.sendAudioBase64(base64Pcm, sampleRate)
  }

  pushScreenFrame(base64Jpeg, opts = {}) {
    if (!this.live || !this.live.setupDone) return { sent: false, reason: 'not_connected' }
    return this.live.sendScreenFrame(base64Jpeg, opts)
  }

  resolveConfirmation(id, approved, source = 'local_ui') {
    const res = this.safety.resolveConfirmation(id, approved, source)
    this.emit('confirm_resolved', { id, approved, source, ok: res.ok })
    this.emit('state', this.status())
    return res
  }

  emergencyStop(reason = 'manual_stop') {
    const res = this.safety.emergencyStop(reason)
    this.activeDrawings = []
    this.bridge.sendHUD({ op: 'clear' })
    this.bridge.sendHUD({ op: 'status', mode: this.mode, text: `Stopped (${reason})`, aiActive: false })
    if (this.liveState === 'live') this.liveState = 'paused'
    this.emit('draw', { shapes: [] })
    this.emit('state', this.status())
    return res
  }

  stopLive() {
    this._stopCaptureLoop()
    if (this.live) {
      this.live.close()
      this.live = null
    }
    this.safety.emergencyStop('session_closed')
    this.bridge.stopHUD()
    this.liveState = 'idle'
    this.activeDrawings = []
    this.emit('state', this.status())
    return { ok: true, liveState: 'idle' }
  }

  /** Zero-API-key commercial Demo walkthrough showcasing Guide annotations + Dry-run + Hard Safety Gate! */
  async runDemoScript(prompt = 'Demo walkthrough') {
    this.emit('output_transcript', `OceanDive Demo: walking through "${prompt}" with zero clicks touched.`)
    await this.drawLines([
      'step 1 320 220 "OceanDive spots target via macOS AX Tree"',
      'circle 320 220 34',
      'arrow 180 140 296 204',
      `answer "Demo Mode: visual annotations + hard safety gate active (${prompt.slice(0, 48)})."`,
    ], { ttlMs: 8000 })
    const preview = await this.actLines(['click 320 220', 'type "Hello from OceanDive Live"'], { source: 'demo' })
    return { ok: true, demo: true, preview }
  }

  /**
   * 15-second choreographed commercial promo showcase for screen recording:
   * Step 1: Guide mode visual annotations (circle + arrow + step badge + caption)
   * Step 2: Dry-run semantic highlight without touching OS mouse/keyboard
   * Step 3: Trigger real Hard Local Safety Gate confirmation on a risky action ("Send Email")
   */
  async runShowcaseSequence() {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    this.safety.resume()
    this.setMode('guide')
    this.emit('input_transcript', '帮我在屏幕上标出关键按钮，然后测试发送前的本地安全拦截')
    this.bridge.sendHUD({ op: 'status', mode: 'guide', text: 'Listening · Analyzing screen via AX Tree…', aiActive: false })
    await sleep(900)

    this.emit('output_transcript', 'Step 1 · Guide 模式：不点击鼠标，直接在桌面画圈 + 箭头 + 步骤引导。')
    await this.drawLines([
      'step 1 560 260 "1. Semantic target resolved via macOS AX / Win UIA"',
      'circle 560 260 36',
      'arrow 360 180 530 245',
      'answer "OceanDive · Reuses Antigravity & DSH subscriptions (0 API key)"',
    ], { ttlMs: 5200 })
    await sleep(3600)

    this.setMode('dry-run')
    this.emit('output_transcript', 'Step 2 · Dry-run 演练：1ms 本地快路径 + 安全高亮预览，零误触。')
    this.bridge.sendHUD({ op: 'status', mode: 'dry-run', text: 'Dry-run · Highlighting target (0 clicks)', aiActive: false })
    await this.drawLines([
      'step 2 760 340 "2. Dry-run preview — safe non-clicking highlight"',
      'circle 760 340 32',
      'arrow 580 275 732 330',
    ], { ttlMs: 4200 })
    await sleep(2800)

    this.emit('output_transcript', 'Step 3 · 硬安全闸门：检测到高风险「发送邮件」，强制本地弹窗拦截！')
    this.bridge.sendHUD({ op: 'status', mode: 'drive', text: 'Safety Gate · Waiting for local confirmation…', aiActive: false })
    // Trigger a real local safety confirmation (user can click Confirm / Cancel in HUD or Studio!)
    const gateOutcome = await this.actLines(['click @"Send Email"'], { source: 'showcase' })
    this.emit('output_transcript', gateOutcome.ok ? '已本地确认放行。' : '已安全拦截并取消发送 · 0 误发风险（双击 Esc 随时急停）。')
    this.bridge.sendHUD({ op: 'status', mode: this.mode, text: gateOutcome.ok ? 'Confirmed locally' : 'Blocked safely · 0 accidental sends', aiActive: false })
    return { ok: true, showcase: true, gateOutcome }
  }

  /** Optional native macOS speech feedback (`say`) when voice synthesis isn't coming from Gemini Live. */
  async speakLocal(text) {
    const clean = String(text ?? '').trim().slice(0, 240)
    if (!clean) return { ok: false, error: 'text is empty' }
    this.bridge.sendHUD({ op: 'status', mode: this.mode, text: clean })
    this.emit('caption', { text: clean, kind: 'speak' })
    if (this.bridge.isMacOS()) {
      try {
        await execFileAsync('/usr/bin/say', [clean], { timeout: 10_000 })
        return { ok: true, spoken: true, text: clean }
      } catch {
        return { ok: true, spoken: false, text: clean }
      }
    }
    return { ok: true, spoken: false, text: clean }
  }
}
