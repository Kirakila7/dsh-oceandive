import { test } from 'node:test'
import assert from 'node:assert/strict'

import { apply } from '../index.js'
import { RULES_EN } from '../lib/policy.js'
import { beginSchema, endSchema, statusSchema } from '../lib/schemas.js'
import { schemaViolations, valueViolations } from './support/schema.mjs'
import { createHostHarness } from './support/fakes.mjs'

const AGENT = { id: 'sess-1' }

function registered(harness) {
  return {
    tools: Object.fromEntries(harness.registrations.tools.map((tool) => [tool.name, tool])),
    command: harness.registrations.commands[0],
    skill: harness.registrations.skills[0],
  }
}

test('apply registers three tools, /oceandive, and the dsh-oceandive skill', () => {
  const harness = createHostHarness({ cuaEnabled: true, provider: 'dsh-cua', systemInputBlocked: false, visibleTools: ['cua_run_code'] })
  apply(harness.ctx)
  const { tools, command, skill } = registered(harness)
  assert.deepEqual(Object.keys(tools).sort(), ['oceandive_begin', 'oceandive_end', 'oceandive_status'])
  assert.equal(command.name, 'oceandive')
  assert.equal(skill.name, 'dsh-oceandive')
  assert.equal(skill.source, 'runtime')
  assert.deepEqual(skill.invocation, { modelInvocable: true, userInvocable: true })
  assert.equal(skill.content, RULES_EN)
  assert.equal(skill.resourceBase.kind, 'opaque')
  assert.equal(harness.registrations.warnings.length, 0)
  // Tools are host-local (CUA operates the Host desktop), never bound to an execution host.
  for (const tool of Object.values(tools)) {
    assert.equal(tool.host, 'independent')
    assert.equal(typeof tool.execute, 'function')
    assert.equal(typeof tool.output.render, 'function')
    assert.deepEqual(schemaViolations(tool.parameters), [], `${tool.name} parameters`)
    assert.deepEqual(schemaViolations(tool.output.schema), [], `${tool.name} output schema`)
    assert.equal(tool.parameters.type, 'object')
  }
  // Listener ownership: both observation listeners are installed with ctx.on.
  assert.equal(harness.registrations.listeners.get('cua/operation-submit').length, 1)
  assert.equal(harness.registrations.listeners.get('agent/disposed').length, 1)
})

test('oceandive_status returns honest not-ready output when Computer Use is off', async () => {
  const harness = createHostHarness({ cuaEnabled: false, withTools: true, visibleTools: [] })
  apply(harness.ctx)
  const { tools } = registered(harness)
  const value = await tools.oceandive_status.execute({}, { agent: AGENT })
  assert.equal(value.ready, false)
  assert.equal(value.cua.enabled, false)
  assert.ok(value.setup.length > 0)
  assert.equal(valueViolations(statusSchema(), value).length, 0)
  const [block] = tools.oceandive_status.output.render({}, value)
  assert.equal(block.type, 'text')
  assert.ok(block.text.includes('NOT READY'))
  assert.ok(block.text.includes('Plugins → Built-in plugin settings → Computer use'))
  assert.ok(block.text.includes('Do not attempt desktop actions'))
})

test('oceandive_begin records the run, returns the rules, and counts CUA operations until end', async () => {
  const harness = createHostHarness({ cuaEnabled: true, provider: 'dsh-cua', systemInputBlocked: false, visibleTools: ['cua_run_code'] })
  apply(harness.ctx)
  const { tools } = registered(harness)

  const beginValue = await tools.oceandive_begin.execute({ goal: '  Tidy the desktop  ', target: 'Notepad' }, { agent: AGENT })
  assert.equal(beginValue.accepted, true)
  assert.equal(beginValue.run.goal, 'Tidy the desktop')
  assert.equal(beginValue.run.target, 'Notepad')
  assert.equal(beginValue.run.active, true)
  assert.equal(beginValue.status.ready, true)
  assert.equal(beginValue.rules, RULES_EN)
  assert.equal(valueViolations(beginSchema(), beginValue).length, 0)
  const [beginBlock] = tools.oceandive_begin.output.render({ goal: 'Tidy the desktop' }, beginValue)
  assert.ok(beginBlock.text.includes('OceanDive run recorded'))
  assert.ok(beginBlock.text.includes('READY'))
  assert.ok(beginBlock.text.includes('Ask before high-risk actions'))

  harness.registrations.emit('cua/operation-submit', { sessionId: 'sess-1', method: 'getApp', target: { appName: 'Notepad' } })
  harness.registrations.emit('cua/operation-submit', { sessionId: 'sess-1', method: 'click', target: { appName: 'Notepad', windowId: 'w1' } })
  harness.registrations.emit('cua/operation-submit', { sessionId: 'someone-else', method: 'click', target: { appName: 'Chrome' } })
  harness.registrations.emit('cua/operation-submit', null)
  const status = await tools.oceandive_status.execute({}, { agent: AGENT })
  assert.equal(status.session.run.operations, 2)
  assert.equal(status.session.run.lastApp, 'Notepad')
  assert.equal(status.session.run.lastMethod, 'click')
  assert.equal(valueViolations(statusSchema(), status).length, 0)

  const endValue = await tools.oceandive_end.execute({ summary: 'Desktop tidied' }, { agent: AGENT })
  assert.equal(endValue.ended, true)
  assert.equal(endValue.run.active, false)
  assert.equal(endValue.run.summary, 'Desktop tidied')
  assert.equal(valueViolations(endSchema(), endValue).length, 0)
  const [endBlock] = tools.oceandive_end.output.render({}, endValue)
  assert.ok(endBlock.text.includes('OceanDive run ended.'))
  assert.ok(endBlock.text.includes('Desktop tidied'))

  harness.registrations.emit('cua/operation-submit', { sessionId: 'sess-1', method: 'click' })
  const afterEnd = await tools.oceandive_status.execute({}, { agent: AGENT })
  assert.equal(afterEnd.session.run.operations, 2, 'operations after end are not counted')
  assert.equal(afterEnd.session.run.active, false)

  const missing = await tools.oceandive_end.execute({}, { agent: AGENT })
  assert.equal(missing.ended, true, 'ending an ended run is idempotent')
  const none = await tools.oceandive_end.execute({}, { agent: { id: 'no-run' } })
  assert.equal(none.ended, false)
  assert.equal(none.run, null)
})

test('agent disposal drops the in-memory run and a new begin replaces the old run', async () => {
  const harness = createHostHarness({ cuaEnabled: true, provider: 'dsh-cua', visibleTools: ['cua_run_code'] })
  apply(harness.ctx)
  const { tools } = registered(harness)
  await tools.oceandive_begin.execute({ goal: 'first' }, { agent: AGENT })
  harness.registrations.emit('cua/operation-submit', { sessionId: 'sess-1', method: 'click' })
  const second = await tools.oceandive_begin.execute({ goal: 'second' }, { agent: AGENT })
  assert.equal(second.run.goal, 'second')
  assert.equal(second.run.operations, 0)
  harness.registrations.emit('agent/disposed', { agent: AGENT })
  const status = await tools.oceandive_status.execute({}, { agent: AGENT })
  assert.equal(status.session.run, null)
  harness.registrations.emit('agent/disposed', {})
  harness.registrations.emit('agent/disposed', null)
})

test('oceandive_begin also returns the checklist when Computer Use is not ready', async () => {
  const harness = createHostHarness({ cuaEnabled: true, provider: null, visibleTools: [] })
  apply(harness.ctx)
  const { tools } = registered(harness)
  const value = await tools.oceandive_begin.execute({ goal: 'Open the report' }, { agent: AGENT })
  assert.equal(value.status.ready, false)
  assert.equal(value.rules, RULES_EN, 'rules remain available so the model does not invent behaviour')
  assert.equal(valueViolations(beginSchema(), value).length, 0)
  const [block] = tools.oceandive_begin.output.render({}, value)
  assert.ok(block.text.includes('NOT READY'))
  assert.ok(block.text.includes('do not operate the desktop yet'))
  assert.ok(block.text.includes('provider'))
})

test('raw argument validation rejects bad calls with actionable errors', async () => {
  const harness = createHostHarness({ cuaEnabled: true, provider: 'dsh-cua', visibleTools: ['cua_run_code'] })
  apply(harness.ctx)
  const { tools } = registered(harness)
  await assert.rejects(() => tools.oceandive_status.execute({ unexpected: true }, { agent: AGENT }), /unknown argument "unexpected"/)
  await assert.rejects(() => tools.oceandive_begin.execute({}, { agent: AGENT }), /goal is required/)
  await assert.rejects(() => tools.oceandive_begin.execute({ goal: '   ' }, { agent: AGENT }), /goal must not be empty/)
  await assert.rejects(() => tools.oceandive_begin.execute({ goal: 'x', target: 42 }, { agent: AGENT }), /target must be a string/)
  await assert.rejects(() => tools.oceandive_begin.execute({ goal: 'x', extra: 1 }, { agent: AGENT }), /unknown argument "extra"/)
  await assert.rejects(() => tools.oceandive_begin.execute({ goal: 'x' }), /requires an agent-owned session/)
  await assert.rejects(() => tools.oceandive_end.execute({}, {}), /requires an agent-owned session/)
  await assert.rejects(() => tools.oceandive_end.execute({ summary: 'y'.repeat(501) }, { agent: AGENT }), /at most 500 characters/)
  await assert.rejects(() => tools.oceandive_status.execute(null, { agent: AGENT }), /arguments must be an object/)
})

test('the registered /oceandive command reads the same status and run state', async () => {
  const harness = createHostHarness({ cuaEnabled: true, provider: 'dsh-cua', systemInputBlocked: false, visibleTools: ['cua_run_code'] })
  apply(harness.ctx)
  const { tools, command } = registered(harness)
  await tools.oceandive_begin.execute({ goal: '整理桌面', target: '记事本' }, { agent: AGENT })
  harness.registrations.emit('cua/operation-submit', { sessionId: 'sess-1', method: 'click', target: { appName: '记事本' } })

  const json = JSON.parse(command.handler({ agent: AGENT, rawInput: 'status zh --json' }).text)
  assert.equal(json.ready, true)
  assert.equal(json.session.run.operations, 1)
  assert.equal(json.session.run.lastApp, '记事本')
  assert.equal(valueViolations(statusSchema(), json).length, 0)

  const zh = command.handler({ agent: AGENT, rawInput: 'status zh' })
  assert.equal(zh.kind, 'success')
  assert.ok(zh.text.includes('整理桌面'))
  assert.ok(zh.text.includes('1 次'))
  assert.ok(zh.text.includes('限制：'))
  assert.ok(!zh.text.includes('未开启'))

  const ended = command.handler({ agent: AGENT, rawInput: 'end 用户叫停 zh' })
  assert.equal(ended.kind, 'success')
  assert.ok(ended.text.includes('已标记为结束'))
  assert.equal((await tools.oceandive_status.execute({}, { agent: AGENT })).session.run.summary, '用户叫停')
  assert.equal((await tools.oceandive_status.execute({}, { agent: AGENT })).session.run.active, false)
})

test('apply stays healthy when optional services are missing or a registration throws', () => {
  const bare = createHostHarness({ withTools: false, withCommands: false, withSkills: false })
  assert.doesNotThrow(() => apply(bare.ctx))
  assert.equal(bare.registrations.tools.length, 0)
  assert.equal(bare.registrations.commands.length, 0)
  assert.equal(bare.registrations.skills.length, 0)
  // Observation listeners still work without any registration service.
  bare.registrations.emit('cua/operation-submit', { sessionId: 'x', method: 'click' })
  bare.registrations.emit('agent/disposed', { agent: { id: 'x' } })

  const failing = createHostHarness({ cuaEnabled: true, provider: 'dsh-cua', visibleTools: ['cua_run_code'] })
  failing.registrations.services.get('skills').register = () => { throw new Error('duplicate skill') }
  failing.registrations.services.get('commands').register = () => { throw new Error('duplicate command') }
  assert.doesNotThrow(() => apply(failing.ctx))
  assert.equal(failing.registrations.tools.length, 3, 'tools still register')
  assert.equal(failing.registrations.warnings.length, 2)
  assert.ok(failing.registrations.warnings.some((line) => line.includes('registration failed')))
})
