import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * Logic smoke test for the OceanDiveBar component using a minimal hooks runtime.
 *
 * This is NOT a rendering or visual verification: it runs the component
 * function with useState/useEffect/useRef semantics to prove that effects,
 * handlers, notices, the stop call, and the subagent guard behave as intended
 * without a browser or a DOM. Actual layout, theme, focus, and slot mounting
 * remain unverified until the bundle is installed (see VERIFICATION.md).
 */

const CLIENT_PATH = new URL('../client.js', import.meta.url)

function createHooksRuntime() {
  const states = []
  const effects = []
  const refs = []
  let stateIndex = 0
  let effectIndex = 0
  let refIndex = 0

  const depsEqual = (a, b) => Array.isArray(a) && Array.isArray(b)
    && a.length === b.length && a.every((value, index) => Object.is(value, b[index]))

  const react = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false) }
    },
    useState(initial) {
      const index = stateIndex++
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
      const set = (next) => {
        states[index] = typeof next === 'function' ? next(states[index]) : next
      }
      return [states[index], set]
    },
    useEffect(effect, deps) {
      const index = effectIndex++
      const previous = effects[index]
      if (!previous || !depsEqual(previous.deps, deps)) {
        if (previous && typeof previous.cleanup === 'function') previous.cleanup()
        const cleanup = effect()
        effects[index] = { deps, cleanup }
      }
    },
    useRef(initial) {
      const index = refIndex++
      if (!(index in refs)) refs[index] = { current: initial }
      return refs[index]
    },
  }

  return {
    react,
    render(component, props) {
      stateIndex = 0
      effectIndex = 0
      refIndex = 0
      return component(props)
    },
    unmount() {
      for (const effect of effects) if (effect && typeof effect.cleanup === 'function') effect.cleanup()
    },
  }
}

function textOf(node) {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf(node.children ?? [])
}

function findButtons(node, out = []) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) findButtons(child, out)
    return out
  }
  if (node.type === 'button') out.push(node)
  findButtons(node.children ?? [], out)
  return out
}

function buttonByText(tree, label) {
  const button = findButtons(tree).find((candidate) => textOf(candidate).trim() === label)
  assert.ok(button, `button "${label}" exists; buttons: ${findButtons(tree).map((candidate) => textOf(candidate).trim()).join(' | ')}`)
  return button
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

const CUA_ON = {
  entries: [
    { entryId: 'ui-cua', moduleName: '@deepseek-ai/dsh-cua', enabled: true, fiberPhase: 'active' },
    { entryId: 'cua-windows', moduleName: '@deepseek-ai/dsh-cua-windows', enabled: true, fiberPhase: 'active' },
    { entryId: 'cua-macos', moduleName: '@deepseek-ai/dsh-cua-macos', enabled: false, fiberPhase: 'pending' },
  ],
}
const CUA_OFF = {
  entries: [
    { entryId: 'ui-cua', moduleName: '@deepseek-ai/dsh-cua', enabled: true, fiberPhase: 'active' },
    { entryId: 'cua-windows', moduleName: '@deepseek-ai/dsh-cua-windows', enabled: true, fiberPhase: 'pending' },
  ],
}

async function loadPlugin(react, ctx) {
  let definition = null
  globalThis.window = { __ModuleLoader__: { load: (loaded) => { definition = loaded } } }
  await import(`${CLIENT_PATH.href}?render=${Date.now()}-${Math.random()}`)
  const plugin = definition.factory((name) => {
    if (name === 'react') return react
    throw new Error(`unexpected require: ${name}`)
  })
  let component = null
  plugin.apply({
    effect: (fn) => fn(),
    locale: { register: () => () => {} },
    slots: {
      inject: (_slot, callback) => { callback(); return () => {} },
      register: (_options, registered) => { component = registered; return () => {} },
    },
    get: (name) => ctx.get(name),
  })
  return { plugin, component }
}

function makeProps(component, { snapshot = { running: false, subagent: null }, draft = '', access = true, inputActions, t } = {}) {
  return {
    t: t ?? ((key) => component.dictionaries.en[key] ?? key),
    sessionId: 'sess-1',
    useSession: (selector) => selector(snapshot),
    useInput: (selector) => selector({ draft }),
    useAccess: () => access,
    inputActions,
  }
}

test('bar renders, reports Computer Use from inventory, opens and closes the panel', async () => {
  const runtime = createHooksRuntime()
  const ctx = {
    get: (name) => {
      if (name === 'remote.pluginInventory') return { list: async () => ({ ok: true, value: CUA_ON }) }
      return undefined
    },
  }
  const { component } = await loadPlugin(runtime.react, ctx)
  const props = makeProps(component)

  let tree = runtime.render(component, props)
  assert.equal(tree.type, 'div')
  assert.equal(tree.props.className, 'oceandive')
  assert.ok(textOf(tree).includes('OceanDive'))
  await flush()
  tree = runtime.render(component, props)
  const flat = textOf(tree)
  assert.ok(flat.includes('Computer Use on'), `expected CUA on; got: ${flat}`)
  assert.ok(!flat.includes('Guardrails'), 'panel starts closed')

  buttonByText(tree, 'Details').props.onClick()
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('Guardrails'))
  assert.ok(textOf(tree).includes('How to start'))
  assert.ok(textOf(tree).includes('Idle'))
  assert.ok(textOf(tree).includes('Nothing is running in this session right now.'))
  assert.ok(textOf(tree).includes('Turn-based screenshots and accessibility trees'))
  // Toggle button now reads Hide and is expanded.
  const toggle = buttonByText(tree, 'Hide')
  assert.equal(toggle.props['aria-expanded'], true)

  buttonByText(tree, 'Close').props.onClick()
  tree = runtime.render(component, props)
  assert.ok(!textOf(tree).includes('Guardrails'))
  assert.equal(buttonByText(tree, 'Details').props['aria-expanded'], false)
  runtime.unmount()
})

test('bar reports Computer Use off when the provider row is pending', async () => {
  const runtime = createHooksRuntime()
  const ctx = { get: (name) => (name === 'remote.pluginInventory' ? { list: async () => ({ ok: true, value: CUA_OFF }) } : undefined) }
  const { component } = await loadPlugin(runtime.react, ctx)
  const props = makeProps(component)
  let tree = runtime.render(component, props)
  await flush()
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('Computer Use off'))
  buttonByText(tree, 'Details').props.onClick()
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('Turn it on in Plugins → Built-in plugin settings → Computer use'))
  runtime.unmount()
})

test('unknown state when the Host inventory Remote is unavailable or fails', async () => {
  const runtime = createHooksRuntime()
  const { component } = await loadPlugin(runtime.react, { get: () => undefined })
  const props = makeProps(component)
  let tree = runtime.render(component, props)
  await flush()
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('Computer Use unknown'))
  assert.ok(!textOf(tree).includes('slot entry crashed'))

  const runtime2 = createHooksRuntime()
  const { component: component2 } = await loadPlugin(runtime2.react, {
    get: (name) => (name === 'remote.pluginInventory' ? { list: async () => ({ ok: false, error: { code: 'denied' } }) } : undefined),
  })
  const props2 = makeProps(component2)
  let tree2 = runtime2.render(component2, props2)
  await flush()
  tree2 = runtime2.render(component2, props2)
  assert.ok(textOf(tree2).includes('Computer Use unknown'))
})

test('Insert OceanDive prompt replaces an empty draft and appends to a non-empty draft', async () => {
  const runtime = createHooksRuntime()
  const { component } = await loadPlugin(runtime.react, { get: () => undefined })
  const calls = []
  const inputActions = {
    setDraft: (text) => calls.push(['setDraft', text]),
    captureInsertion: () => ({ kind: 'span', rev: 1 }),
    insertText: (text, span) => { calls.push(['insertText', text, span]); return true },
  }

  let props = makeProps(component, { inputActions })
  let tree = runtime.render(component, props)
  await flush()
  tree = runtime.render(component, props)
  buttonByText(tree, 'Insert OceanDive prompt').props.onClick()
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'setDraft')
  assert.equal(calls[0][1], component.dictionaries.en['prompt.start'])
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('Prompt inserted into the composer'))

  calls.length = 0
  props = makeProps(component, { inputActions, draft: 'existing draft' })
  tree = runtime.render(component, props)
  buttonByText(tree, 'Insert OceanDive prompt').props.onClick()
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'insertText')
  assert.ok(calls[0][1].startsWith('\n\nOceanDive: please call oceandive_begin first'))
  assert.deepEqual(calls[0][2], { kind: 'span', rev: 1 })
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('Prompt appended to your draft'))
})

test('Insert reports failure when the composer action refuses or is absent', async () => {
  const runtime = createHooksRuntime()
  const { component } = await loadPlugin(runtime.react, { get: () => undefined })
  let props = makeProps(component, { inputActions: undefined })
  let tree = runtime.render(component, props)
  await flush()
  tree = runtime.render(component, props)
  buttonByText(tree, 'Insert OceanDive prompt').props.onClick()
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('Could not edit the draft'))

  props = makeProps(component, { inputActions: { setDraft: () => { throw new Error('locked') } } })
  tree = runtime.render(component, props)
  buttonByText(tree, 'Insert OceanDive prompt').props.onClick()
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('Could not edit the draft'))
})

test('Stop appears only while running and calls the session cancel facade', async () => {
  const runtime = createHooksRuntime()
  let cancelCalls = 0
  const ctx = {
    get: (name) => {
      if (name === 'sessions') {
        return {
          binding: (id) => {
            assert.equal(id, 'sess-1')
            return { session: { cancel: async () => { cancelCalls += 1; return { ok: true, value: { accepted: true } } } } }
          },
        }
      }
      return undefined
    },
  }
  const { component } = await loadPlugin(runtime.react, ctx)

  let props = makeProps(component)
  let tree = runtime.render(component, props)
  await flush()
  tree = runtime.render(component, props)
  assert.ok(!findButtons(tree).some((button) => textOf(button).trim() === 'Stop'), 'no Stop while idle')

  props = makeProps(component, { snapshot: { running: true, subagent: null } })
  tree = runtime.render(component, props)
  const stop = buttonByText(tree, 'Stop')
  assert.equal(stop.props.disabled, false)
  stop.props.onClick()
  await flush()
  assert.equal(cancelCalls, 1)
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('Stop requested.'))

  // Denied access disables the control and shows no Stop button in the bar.
  props = makeProps(component, { snapshot: { running: true, subagent: null }, access: false })
  tree = runtime.render(component, props)
  assert.ok(!findButtons(tree).some((button) => textOf(button).trim() === 'Stop'))
  buttonByText(tree, 'Details').props.onClick()
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('Session control is unavailable in this window.'))
})

test('Stop falls back to remote.session.cancel and reports failures', async () => {
  const runtime = createHooksRuntime()
  let remoteCalls = 0
  let ok = false
  const ctx = {
    get: (name) => {
      if (name === 'remote.session') {
        return { cancel: async (request) => { remoteCalls += 1; assert.deepEqual(request, { sessionId: 'sess-1' }); return ok ? { ok: true, value: { accepted: true } } : { ok: false, error: { code: 'session/not-running' } } } }
      }
      return undefined
    },
  }
  const { component } = await loadPlugin(runtime.react, ctx)
  const props = makeProps(component, { snapshot: { running: true, subagent: null } })
  let tree = runtime.render(component, props)
  await flush()
  tree = runtime.render(component, props)
  buttonByText(tree, 'Stop').props.onClick()
  await flush()
  tree = runtime.render(component, props)
  assert.equal(remoteCalls, 1)
  assert.ok(textOf(tree).includes('Could not stop the turn.'))

  ok = true
  buttonByText(tree, 'Stop').props.onClick()
  await flush()
  tree = runtime.render(component, props)
  assert.equal(remoteCalls, 2)
  assert.ok(textOf(tree).includes('Stop requested.'))
})

test('subagent conversations render nothing and never load inventory', async () => {
  const runtime = createHooksRuntime()
  let listCalls = 0
  const ctx = { get: (name) => (name === 'remote.pluginInventory' ? { list: async () => { listCalls += 1; return { ok: true, value: CUA_ON } } } : undefined) }
  const { component } = await loadPlugin(runtime.react, ctx)
  const props = makeProps(component, { snapshot: { running: false, subagent: { address: { kind: 'subagent' } } } })
  const tree = runtime.render(component, props)
  assert.equal(tree, null)
  await flush()
  assert.equal(listCalls, 0)
  assert.equal(runtime.render(component, props), null)
})

test('Chinese locale renders Chinese copy and the Chinese prompt template', async () => {
  const runtime = createHooksRuntime()
  const { component } = await loadPlugin(runtime.react, { get: () => undefined })
  const calls = []
  const inputActions = { setDraft: (text) => calls.push(text) }
  const props = makeProps(component, {
    inputActions,
    t: (key) => component.dictionaries.zh[key] ?? key,
  })
  let tree = runtime.render(component, props)
  await flush()
  tree = runtime.render(component, props)
  const flat = textOf(tree)
  assert.ok(flat.includes('Computer Use 状态未知'))
  buttonByText(tree, '详情').props.onClick()
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('安全约定'))
  assert.ok(textOf(tree).includes('怎么开始'))
  buttonByText(tree, '填入 OceanDive 指令').props.onClick()
  assert.equal(calls[0], component.dictionaries.zh['prompt.start'])
  tree = runtime.render(component, props)
  assert.ok(textOf(tree).includes('已填入输入框'))
})
