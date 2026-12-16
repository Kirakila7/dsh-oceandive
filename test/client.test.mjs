import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { PROMPT_START } from '../lib/policy.js'

const CLIENT_PATH = new URL('../client.js', import.meta.url)
const source = readFileSync(CLIENT_PATH, 'utf8')

let loadSeq = 0

/** Load client.js the way the Web module loader does, with a fake React. */
async function loadClient() {
  let definition = null
  globalThis.window = {
    __ModuleLoader__: {
      load(loaded) {
        definition = loaded
      },
    },
  }
  await import(`${CLIENT_PATH.href}?t=${Date.now()}-${++loadSeq}`)
  assert.ok(definition, 'client.js registered a module with window.__ModuleLoader__')
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState: (value) => [value, () => {}],
    useEffect: () => {},
    useRef: (value) => ({ current: value }),
  }
  const plugin = definition.factory((name) => {
    if (name === 'react') return react
    throw new Error(`unexpected require: ${name}`)
  })
  return { definition, plugin, react }
}

test('client module registers as the package id and returns a lazy slot plugin', async () => {
  const { definition, plugin } = await loadClient()
  assert.equal(definition.id, 'dsh-oceandive')
  assert.deepEqual(plugin.inject, ['slots', 'locale'])
  assert.equal(typeof plugin.apply, 'function')
})

test('apply registers the locale dictionary and the composer dock entry with the right options', async () => {
  const { plugin } = await loadClient()
  const calls = { effects: [], locale: [], slots: [], registered: [] }
  const ctx = {
    effect(fn, label) {
      calls.effects.push(label)
      const dispose = fn()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    locale: {
      register(ns, dictionaries) {
        calls.locale.push({ ns, dictionaries })
        return () => {}
      },
    },
    slots: {
      inject(slot, callback) {
        calls.slots.push(slot)
        callback()
        return () => {}
      },
      register(options, component) {
        calls.registered.push({ options, component })
        return () => {}
      },
    },
    get() {
      return undefined
    },
  }
  plugin.apply(ctx)

  assert.deepEqual(calls.slots, ['conversation.composer.dock'])
  assert.equal(calls.registered.length, 1)
  const { options, component } = calls.registered[0]
  assert.equal(options.name, 'conversation.composer.dock')
  assert.equal(options.id, 'oceandive')
  assert.equal(options.order, 20)
  assert.equal(options.locale, 'oceandive')
  assert.equal(typeof component, 'function')

  assert.equal(calls.locale.length, 1)
  assert.equal(calls.locale[0].ns, 'oceandive')
  assert.deepEqual(Object.keys(calls.locale[0].dictionaries).sort(), ['en', 'zh'])
  assert.ok(calls.effects.some((label) => label === 'oceandive: locale'))

  // Component statics used by the unit tests and future adapters.
  assert.equal(component.slot, 'conversation.composer.dock')
  assert.equal(component.entryId, 'oceandive')
  assert.equal(component.localeNamespace, 'oceandive')
  const { en, zh } = component.dictionaries
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort(), 'en and zh dictionaries have the same keys')
  for (const [key, value] of Object.entries(en)) assert.ok(typeof value === 'string' && value.length > 0, `en.${key}`)
  for (const [key, value] of Object.entries(zh)) assert.ok(typeof value === 'string' && value.length > 0, `zh.${key}`)
  assert.equal(en['prompt.start'], PROMPT_START.en)
  assert.equal(zh['prompt.start'], PROMPT_START.zh)
})

test('every dictionary key referenced by the component exists in both languages', async () => {
  const { plugin } = await loadClient()
  let component = null
  plugin.apply({
    effect: (fn) => fn(),
    locale: { register: () => () => {} },
    slots: {
      inject: (_slot, callback) => { callback(); return () => {} },
      register: (_options, registered) => { component = registered; return () => {} },
    },
    get: () => undefined,
  })
  const { en, zh } = component.dictionaries
  const candidates = new Set()
  for (const match of source.matchAll(/'((?:bar|panel|prompt)\.[A-Za-z0-9.]+)'/gu)) candidates.add(match[1])
  // Dynamic keys built from the Computer Use state and the help map.
  for (const state of ['loading', 'on', 'off', 'starting', 'error', 'unknown', 'unavailable']) {
    candidates.add(`bar.cua.${state}`)
    candidates.add(`panel.help.${state}`)
  }
  for (const key of candidates) {
    assert.ok(key in en, `missing en key: ${key}`)
    assert.ok(key in zh, `missing zh key: ${key}`)
  }
  assert.ok(candidates.size > 40, `expected many literal keys, saw ${candidates.size}`)
  // States the component can set must map to a help key.
  for (const state of ['loading', 'on', 'off', 'starting', 'error', 'unknown', 'unavailable']) {
    assert.ok(`panel.help.${state}` in en)
  }
})

test('classifyCua maps Host plugin inventory rows to honest Computer Use states', async () => {
  const { plugin } = await loadClient()
  let component = null
  plugin.apply({
    effect: (fn) => fn(),
    locale: { register: () => () => {} },
    slots: {
      inject: (_slot, callback) => { callback(); return () => {} },
      register: (_options, registered) => { component = registered; return () => {} },
    },
    get: () => undefined,
  })
  const classify = component.classifyCua
  const core = (extra = {}) => ({ entryId: 'ui-cua', moduleName: '@deepseek-ai/dsh-cua', enabled: true, fiberPhase: 'active', ...extra })
  const provider = (moduleName, extra = {}) => ({ entryId: 'cua', moduleName, enabled: true, fiberPhase: 'pending', ...extra })

  assert.deepEqual(classify(null), { state: 'unknown', detail: '' })
  assert.deepEqual(classify({}), { state: 'unknown', detail: '' })
  assert.deepEqual(classify({ entries: [] }), { state: 'unknown', detail: 'cua package absent' })
  assert.deepEqual(classify({ entries: [{ entryId: 'x', moduleName: 'other', enabled: true, fiberPhase: 'active' }] }), { state: 'unknown', detail: 'cua package absent' })

  // Switch off: the ui-cua row is active but its provider row waits for cuaEnabled.
  assert.deepEqual(classify({ entries: [core(), provider('@deepseek-ai/dsh-cua-windows'), provider('@deepseek-ai/dsh-cua-macos', { enabled: false })] }), { state: 'off', detail: '' })
  // On: the platform provider is active; the other platform's disabled row is ignored.
  assert.deepEqual(classify({ entries: [core(), provider('@deepseek-ai/dsh-cua-windows', { fiberPhase: 'active' }), provider('@deepseek-ai/dsh-cua-macos', { enabled: false })] }), { state: 'on', detail: '' })
  assert.deepEqual(classify({ entries: [core(), provider('@deepseek-ai/dsh-cua-macos', { fiberPhase: 'active' }), provider('@deepseek-ai/dsh-cua-windows', { enabled: false })] }), { state: 'on', detail: '' })
  // Loading, failed, disabled core, and missing provider row.
  assert.deepEqual(classify({ entries: [core(), provider('@deepseek-ai/dsh-cua-windows', { fiberPhase: 'loading' })] }), { state: 'starting', detail: '' })
  assert.deepEqual(classify({ entries: [core(), provider('@deepseek-ai/dsh-cua-windows', { fiberPhase: 'failed', diagnostic: 'helper missing' })] }), { state: 'error', detail: 'helper missing' })
  assert.deepEqual(classify({ entries: [core({ fiberPhase: 'failed', diagnostic: 'boom' }), provider('@deepseek-ai/dsh-cua-windows', { fiberPhase: 'active' })] }), { state: 'error', detail: 'boom' })
  assert.deepEqual(classify({ entries: [core({ enabled: false })] }), { state: 'unavailable', detail: '' })
  assert.deepEqual(classify({ entries: [core()] }), { state: 'unknown', detail: 'no provider row' })
  // Diagnostics are bounded to one line and 200 characters.
  const long = classify({ entries: [core(), provider('@deepseek-ai/dsh-cua-windows', { fiberPhase: 'failed', diagnostic: `a\nb ${'x'.repeat(400)}` })] })
  assert.equal(long.state, 'error')
  assert.ok(long.detail.length <= 200)
  assert.ok(!long.detail.includes('\n'))
})

test('client source uses only allowed theme tokens, real slot props, and no DOM/Client-package side channels', () => {
  // Style block: every var() is a --dsw-alias-* token from the live Theme listing,
  // and no literal colors are used.
  const css = source.slice(source.indexOf('const CSS = `') + 'const CSS = `'.length, source.indexOf('`\n\n    /** Trim a host diagnostic'))
  assert.ok(css.length > 500, 'CSS extracted')
  const allowedTokens = new Set([
    'bg-base', 'bg-layer-1', 'bg-layer-2', 'bg-overlay', 'border-l1', 'border-l2', 'brand-primary',
    'label-primary', 'label-secondary', 'state-error-primary', 'state-idle-primary', 'state-success-primary',
    'state-warn-primary', 'specific-sidebar-fill',
  ])
  const usedTokens = [...css.matchAll(/var\((--[a-z0-9-]+)\)/gu)].map((match) => match[1])
  assert.ok(usedTokens.length > 10, 'expected several theme tokens')
  for (const token of usedTokens) {
    assert.ok(token.startsWith('--dsw-alias-'), `unexpected CSS variable ${token}`)
    assert.ok(allowedTokens.has(token.slice('--dsw-alias-'.length)), `token not in the live Theme listing: ${token}`)
  }
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/u.test(css), 'no literal hex colors in CSS')
  assert.ok(!/\brgba?\(/u.test(css), 'no literal rgb colors in CSS')
  assert.ok(!/\bhsla?\(/u.test(css), 'no literal hsl colors in CSS')
  // All selectors are prefixed with the plugin class.
  for (const match of css.matchAll(/(?:^|\})\s*([^{}]+)\{/gu)) {
    for (const selector of match[1].split(',')) {
      const trimmed = selector.trim()
      if (trimmed.length === 0 || trimmed.startsWith('@')) continue
      assert.ok(trimmed.startsWith('.oceandive'), `unprefixed selector: ${trimmed}`)
    }
  }
  // No DOM writes outside the component, no other plugin's DOM, no Host HTML page.
  for (const forbidden of ['document.body', 'document.querySelector', 'document.createElement', 'appendChild', 'innerHTML', 'iframe', 'localStorage', 'sessionStorage']) {
    assert.ok(!source.includes(forbidden), `client must not use ${forbidden}`)
  }
  // No Harness Client packages as modules; React comes from the module table.
  assert.ok(!source.includes('@deepseek-ai/dsh-client-ui-primitives'))
  for (const match of source.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/gu)) {
    assert.equal(match[1], 'react', `unexpected require(${match[1]})`)
  }
  // Real composer dock props the component relies on.
  for (const prop of ['sessionId', 'useSession', 'useInput', 'useAccess', 'inputActions', 't']) {
    assert.ok(new RegExp(`\\b${prop}\\b`, 'u').test(source), `expected prop ${prop}`)
  }
  // Standard slot registration options + load-bearing lifecycle strings.
  assert.ok(source.includes("name: SLOT"))
  assert.ok(source.includes('locale: NS'))
  assert.ok(source.includes("ctx.slots.inject(SLOT"))
  assert.ok(source.includes("ctx.effect(() => ctx.locale.register(NS"))
  assert.ok(source.includes('window.__ModuleLoader__.load'))
  assert.ok(source.includes("'aria-expanded': open"))
  assert.ok(source.includes('aria-live'))
  // Async results are guarded and unmount cleans up the mounted flag.
  assert.ok(source.includes('mountedRef.current = false'))
})

test('client helpers do not call CUA, the session log, or the network directly', () => {
  // The prompt template may name the agent tools, but the Client itself never
  // invokes them, subscribes to CUA events, or fetches anything itself.
  for (const forbidden of ['cua/operation-submit', 'cua_run_code', 'fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource']) {
    assert.ok(!source.includes(forbidden), `client should not use ${forbidden}`)
  }
  assert.ok(source.includes('prompt.start'))
})
