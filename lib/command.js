/**
 * Human-facing `/oceandive` command.
 *
 * Runs directly against the calling Agent (no model message), like shipped
 * commands such as `/goal`. It shares `computeStatus` with `oceandive_status` so
 * the UI/command path and the tool path report the same facts; rendering is
 * localized here. `/oceandive status --json` is the script/integration surface
 * for scripted integrations.
 */

import { COMMAND_NAME, SKILL_NAME } from './constants.js'
import { GUIDE_ZH, RULES_EN } from './policy.js'
import { computeStatus, readService } from './status.js'
import {
  renderCommandEnd,
  renderCommandGuide,
  renderCommandHelp,
  renderCommandStatus,
  renderCommandUsageError,
} from './text.js'

/**
 * Parse the command's own grammar: `[status|guide|end [summary]|help] [en|zh] [--json]`.
 * Unknown words are errors, except trailing words after `end`, which become its summary.
 */
export function parseCommand(rawInput) {
  const tokens = String(rawInput ?? '').trim().split(/\s+/u).filter(Boolean)
  const parsed = { action: 'status', lang: null, json: false, summary: null, error: null }
  let actionSeen = false
  const extra = []
  for (const token of tokens) {
    const lower = token.toLowerCase()
    if (lower === '--json') {
      parsed.json = true
      continue
    }
    if (lower === 'en' || lower === 'zh') {
      parsed.lang = lower
      continue
    }
    if (!actionSeen && (lower === 'status' || lower === 'guide' || lower === 'end' || lower === 'help')) {
      parsed.action = lower
      actionSeen = true
      continue
    }
    extra.push(token)
  }
  if (extra.length > 0) {
    if (parsed.action === 'end') parsed.summary = extra.join(' ').slice(0, 500)
    else parsed.error = extra[0]
  }
  return parsed
}

/**
 * Best-effort default language: the persisted DSH locale preference when the
 * Settings service exposes a `locale` namespace, otherwise English. The Client
 * bar is localized independently through `ctx.locale`; this only affects
 * `/oceandive` text typed without an explicit `zh`/`en` token.
 */
export function detectLanguage(ctx) {
  try {
    const settings = readService(ctx, 'settings')
    if (settings && typeof settings.describe === 'function') {
      const descriptors = settings.describe()
      if (Array.isArray(descriptors)) {
        for (const descriptor of descriptors) {
          const ns = typeof descriptor?.ns === 'string' ? descriptor.ns : ''
          if (!ns.toLowerCase().includes('locale')) continue
          const value = descriptor?.value
          const preference = value && typeof value === 'object' ? value.preference : undefined
          if (typeof preference === 'string' && preference.length > 0) {
            return preference.toLowerCase().startsWith('zh') ? 'zh' : 'en'
          }
        }
      }
    }
  } catch {
    // Settings is optional and may be mid-reload; fall through to English.
  }
  return 'en'
}

/**
 * Build the `/oceandive` command definition bound to one plugin instance.
 * @param {{ ctx: object, runs: import('./runs.js').RunStore }} deps
 * @returns {object} CommandDefinition for `ctx.commands.register`.
 */
export function buildCommand({ ctx, runs }) {
  return {
    name: COMMAND_NAME,
    description: 'Show OceanDive status and Computer Use setup, print the OceanDive rules, or end the recorded run',
    input: { hint: '[status|guide|end [summary]|help] [en|zh] [--json]' },
    handler(invocation) {
      const parsed = parseCommand(invocation?.rawInput)
      const lang = parsed.lang ?? detectLanguage(ctx)
      if (parsed.error !== null) {
        return { kind: 'error', text: renderCommandUsageError(lang, parsed.error) }
      }
      if (parsed.action === 'help') {
        return { kind: 'success', text: renderCommandHelp(lang) }
      }
      if (parsed.action === 'guide') {
        const rules = lang === 'zh' ? GUIDE_ZH : RULES_EN
        if (parsed.json) {
          return { kind: 'success', text: JSON.stringify({ skill: SKILL_NAME, language: lang, rules }, null, 2) }
        }
        return { kind: 'success', text: renderCommandGuide(lang) }
      }
      const agent = invocation?.agent
      if (parsed.action === 'end') {
        const sessionId = agent && typeof agent.id === 'string' ? agent.id : null
        const outcome = sessionId === null ? { ended: false, run: null } : runs.end(sessionId, parsed.summary)
        if (parsed.json) {
          return {
            kind: 'success',
            text: JSON.stringify({
              ended: outcome.ended,
              run: outcome.run,
              message: outcome.ended ? 'OceanDive run ended.' : 'No OceanDive run was recorded for this session.',
            }, null, 2),
          }
        }
        return { kind: 'success', text: renderCommandEnd(outcome, lang) }
      }
      // status
      const status = computeStatus(ctx, agent, runs)
      if (parsed.json) return { kind: 'success', text: JSON.stringify(status, null, 2) }
      return { kind: 'success', text: renderCommandStatus(status, lang) }
    },
  }
}
