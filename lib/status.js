/**
 * Read-only snapshot of OceanDive readiness.
 *
 * Sources, all inspected live from the running DSH 0.3.0-rc.2 services:
 * - `ctx.get('settings').describe()`: reads active plugin schemas and their live
 *   values. The `ui-cua` entry's `value.enabled` is the real profile switch.
 *   (Verified on a live install: even with Computer Use off, this reports
 *   `enabled: false` while `ctx.get('cuaEnabled')` reports `true`.)
 * - `ctx.get('config').resolveConfigByPackage('@deepseek-ai/dsh-cua')`:
 *   secondary source if a profile exposes the config service to this plugin
 *   (it is not visible to a normal Host plugin in the inspected install).
 * - `ctx.get('cuaEnabled')`: provided by `@deepseek-ai/dsh-cua` as
 *   `ctx.reflect.provide('cuaEnabled', true, () => config.enabled.get())`. In
 *   Cordis the third argument is an availability predicate for dependents, so
 *   `ctx.get('cuaEnabled')` returns the provided value `true` whenever ui-cua
 *   is loaded — not the config switch. It is only a last-resort fallback for
 *   minimal contexts without settings/config services.
 * - `ctx.get('computerUse').providerName`: `'dsh-cua'` while the native CUA
 *   provider is registered (`@deepseek-ai/dsh-computer-use`).
 * - `ctx.get('cuaInputPreference').blocked.get()`: UI policy for system input.
 * - `ctx.get('cuaPrograms')`: present while the CUA program runtime exists.
 * - `ctx.tools.get('cua_run_code'|'cua', agent)`: best-effort tool visibility.
 * - `ctx.get('tools')` / `ctx.get('agents')` are never modified here.
 */

import { MODE, VERSION } from './constants.js'
import { NOTE_TEXT, SETUP_TEXT } from './policy.js'

const KNOWN_PLATFORMS = ['win32', 'darwin', 'linux']
const CUA_PACKAGE = '@deepseek-ai/dsh-cua'

/** Read one optional Cordis service/property without throwing. */
export function readService(ctx, name) {
  try {
    return ctx?.get?.(name)
  } catch {
    return undefined
  }
}

/**
 * Read the real `ui-cua.enabled` profile switch.
 *
 * The `cuaEnabled` service value is `true` whenever ui-cua is activated; its
 * third `reflect.provide` argument is an availability predicate, not a getter
 * for the value. In a live DSH 0.3.0-rc.2 install, `settings.describe()` is the
 * reliable read: it exposes the `ui-cua` entry with `value.enabled`.
 *
 * @param {object} ctx - Cordis Host context.
 * @returns {boolean} true only when the Computer Use switch is actually on.
 */
export function readCuaEnabled(ctx) {
  const settings = readService(ctx, 'settings')
  if (settings && typeof settings.describe === 'function') {
    try {
      const entries = settings.describe()
      if (Array.isArray(entries)) {
        const entry = entries.find((candidate) => candidate?.ns === 'ui-cua' || candidate?.ns === 'include:ui-cua')
        if (entry && typeof entry.value === 'object' && entry.value !== null) {
          if (typeof entry.value.enabled === 'boolean') return entry.value.enabled
        }
        // settings is readable but ui-cua is not an active entry: treat as off.
        return false
      }
    } catch {
      // Fall through to the config / legacy signals.
    }
  }
  const configService = readService(ctx, 'config')
  if (configService && typeof configService.resolveConfigByPackage === 'function') {
    try {
      const synced = configService.resolveConfigByPackage(CUA_PACKAGE)
      if (synced === undefined) return false // ui-cua is not activated
      const field = synced.enabled
      if (typeof field?.get === 'function') return field.get() === true
      if (typeof field === 'boolean') return field
      return false
    } catch {
      // Fall through to the legacy signal when the config service throws.
    }
  }
  return readService(ctx, 'cuaEnabled') === true
}

/** Best-effort tool lookup for one Agent scope; false on any failure. */
function toolVisible(tools, agent, name) {
  if (!tools || typeof tools.get !== 'function') return false
  try {
    return tools.get(name, agent) !== undefined
  } catch {
    return false
  }
}

/** Platform bucket used by setup copy and JSON consumers. */
export function platformBucket(platform = process.platform) {
  return KNOWN_PLATFORMS.includes(platform) ? platform : 'other'
}

/**
 * Compute the status value shared by `oceandive_status`, `oceandive_begin`, and
 * `/oceandive status [--json]`.
 * @param {object} ctx - Host plugin context.
 * @param {object|undefined} agent - Viewing Agent, when one exists.
 * @param {{ get: (id: string) => object|null }} runs - Run store.
 * @param {{ now?: number, platform?: string }} [options] - test seams.
 */
export function computeStatus(ctx, agent, runs, options = {}) {
  const platform = platformBucket(options.platform ?? process.platform)
  const cuaEnabled = readCuaEnabled(ctx)

  let provider = null
  let providerRegistered = false
  const computerUse = readService(ctx, 'computerUse')
  try {
    if (computerUse && typeof computerUse.providerName === 'string' && computerUse.providerName.length > 0) {
      provider = computerUse.providerName
      providerRegistered = true
    }
  } catch {
    provider = null
  }

  let systemInputBlocked = null
  try {
    const preference = readService(ctx, 'cuaInputPreference')
    const blocked = preference?.blocked
    if (blocked && typeof blocked.get === 'function') {
      const value = blocked.get()
      if (typeof value === 'boolean') systemInputBlocked = value
    }
  } catch {
    systemInputBlocked = null
  }

  const programRuntime = readService(ctx, 'cuaPrograms') !== undefined

  let cuaRunCode = false
  let rawCua = false
  if (agent) {
    const tools = readService(ctx, 'tools')
    cuaRunCode = toolVisible(tools, agent, 'cua_run_code')
    rawCua = toolVisible(tools, agent, 'cua')
  }
  const reachable = cuaRunCode || rawCua || programRuntime
  const ready = cuaEnabled && providerRegistered && (agent === undefined || reachable)

  const sessionId = agent && typeof agent.id === 'string' ? agent.id : null
  const run = sessionId === null ? null : runs.get(sessionId)

  const status = {
    mode: MODE,
    version: VERSION,
    platform,
    ready,
    cua: {
      enabled: cuaEnabled,
      provider,
      systemInputBlocked,
      tools: { cuaRunCode, rawCua, programRuntime, reachable },
    },
    session: { id: sessionId, run },
    setup: [],
    notes: [],
  }

  const { setup, notes } = adviceCodes(status)
  status.setup = setup.map((code) => SETUP_TEXT.en[code]).filter((text) => typeof text === 'string')
  status.notes = notes.map((code) => NOTE_TEXT.en[code]).filter((text) => typeof text === 'string')
  return status
}

/**
 * Decide which setup steps and notes apply to a status.
 * Shared by the English tool output and the localized `/oceandive` command.
 * @returns {{ setup: string[], notes: string[] }} ordered codes.
 */
export function adviceCodes(status) {
  const setup = []
  const notes = []
  if (!status.ready) {
    if (!status.cua.enabled) setup.push('enable')
    else if (!status.cua.provider) setup.push('provider')
    else if (status.session.id !== null && !status.cua.tools.reachable) setup.push('tool')
    setup.push('session')
    if (status.platform === 'win32') setup.push('windows')
    else if (status.platform === 'darwin') setup.push('macos')
    setup.push('consent')
    setup.push('system-input')
  }
  if (status.cua.enabled && !status.cua.provider) notes.push('provider-missing')
  if (status.cua.provider && status.session.id !== null && !status.cua.tools.reachable) notes.push('tool-not-visible')
  if (status.cua.systemInputBlocked === true) notes.push('system-input-blocked')
  else if (status.cua.systemInputBlocked === null) notes.push('system-input-unknown')
  return { setup, notes }
}
