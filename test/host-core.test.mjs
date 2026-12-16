import { test } from 'node:test'
import assert from 'node:assert/strict'

import { RunStore } from '../lib/runs.js'
import { adviceCodes, computeStatus, platformBucket, readCuaEnabled, readService } from '../lib/status.js'
import {
  renderBeginForModel,
  renderCommandEnd,
  renderCommandGuide,
  renderCommandHelp,
  renderCommandStatus,
  renderCommandUsageError,
  renderEndForModel,
  renderStatusForModel,
  runLine,
} from '../lib/text.js'
import { buildCommand, detectLanguage, parseCommand } from '../lib/command.js'
import { RULES_EN, GUIDE_ZH, SKILL_DESCRIPTION, SETUP_TEXT, NOTE_TEXT } from '../lib/policy.js'
import { beginSchema, endSchema, statusSchema } from '../lib/schemas.js'
import { schemaViolations, valueViolations } from './support/schema.mjs'
import { settingsWith } from './support/fakes.mjs'

const AGENT = { id: 'sess-1' }

function fakeCtx({ enabled = false, provider = null, blocked = true, program = false, tools = [] } = {}) {
  const services = new Map()
  if (enabled) services.set('cuaEnabled', true)
  services.set('config', {
    resolveConfigByPackage(packageName) {
      if (packageName !== '@deepseek-ai/dsh-cua') return undefined
      return { enabled: { get: () => enabled } }
    },
  })
  if (provider !== null) services.set('computerUse', { providerName: provider })
  if (blocked !== null) services.set('cuaInputPreference', { blocked: { get: () => blocked } })
  if (program) services.set('cuaPrograms', {})
  services.set('tools', { get: (name) => (tools.includes(name) ? { name } : undefined) })
  return { get: (name) => services.get(name) }
}

const EMPTY_RUNS = new RunStore(() => 1_700_000_000_000)

test('RunStore counts operations only inside an active run', () => {
  let now = 1000
  const runs = new RunStore(() => now)
  assert.equal(runs.get('s1'), null)
  const begun = runs.begin('s1', { goal: 'Tidy the desktop', target: 'Notepad' })
  assert.deepEqual(begun, {
    active: true,
    goal: 'Tidy the desktop',
    target: 'Notepad',
    startedAt: 1000,
    endedAt: null,
    summary: null,
    operations: 0,
    lastApp: null,
    lastMethod: null,
    lastOperationAt: null,
  })
  now = 2000
  runs.observeOperation({ sessionId: 's1', method: 'click', target: { appName: 'Notepad' } })
  runs.observeOperation({ sessionId: 's1', method: 'typeText' })
  runs.observeOperation({ sessionId: 'other', method: 'click' })
  runs.observeOperation({ method: 'click' })
  runs.observeOperation({ sessionId: 's1', method: 'click', target: { appName: '' } })
  const live = runs.get('s1')
  assert.equal(live.operations, 3)
  assert.equal(live.lastApp, 'Notepad')
  assert.equal(live.lastMethod, 'click')
  assert.equal(live.lastOperationAt, 2000)
  now = 3000
  const ended = runs.end('s1', 'Done')
  assert.equal(ended.ended, true)
  assert.equal(ended.run.active, false)
  assert.equal(ended.run.endedAt, 3000)
  assert.equal(ended.run.summary, 'Done')
  now = 4000
  runs.observeOperation({ sessionId: 's1', method: 'click' })
  assert.equal(runs.get('s1').operations, 3, 'operations after end are not counted')
  const endedAgain = runs.end('s1', 'Revised')
  assert.equal(endedAgain.ended, true)
  assert.equal(endedAgain.run.summary, 'Revised')
  assert.equal(runs.end('missing').ended, false)
  runs.forget('s1')
  assert.equal(runs.get('s1'), null)
})

test('computeStatus reports a disabled Computer Use with enable steps', () => {
  const status = computeStatus(fakeCtx(), AGENT, EMPTY_RUNS, { platform: 'win32' })
  assert.equal(status.mode, 'oceandive')
  assert.equal(status.version, '0.2.0')
  assert.equal(status.ready, false)
  assert.equal(status.cua.enabled, false)
  assert.equal(status.cua.provider, null)
  assert.deepEqual(status.cua.tools, { cuaRunCode: false, rawCua: false, programRuntime: false, reachable: false })
  assert.equal(status.session.id, 'sess-1')
  assert.equal(status.session.run, null)
  assert.deepEqual(adviceCodes(status).setup, ['enable', 'session', 'windows', 'consent', 'system-input'])
  assert.ok(status.setup[0].includes('Plugins → Built-in plugin settings → Computer use'))
  assert.ok(status.notes.some((note) => note.includes('system mouse and keyboard')))
  assert.equal(valueViolations(statusSchema(), status).length, 0)
})

test('cuaEnabled is read from the ui-cua synced config, not the reflect value', () => {
  // Live DSH 0.3.0-rc.2 regression: `ctx.get('cuaEnabled')` is the provided
  // value `true` whenever ui-cua is loaded; its third argument is a predicate.
  const realShape = {
    get(name) {
      if (name === 'cuaEnabled') return true
      if (name === 'config') {
        return { resolveConfigByPackage: () => ({ enabled: { get: () => false } }) }
      }
      return undefined
    },
  }
  assert.equal(readCuaEnabled(realShape), false)
  assert.equal(computeStatus(realShape, AGENT, EMPTY_RUNS, { platform: 'win32' }).cua.enabled, false)

  const enabledShape = {
    get(name) {
      if (name === 'cuaEnabled') return true
      if (name === 'config') {
        return { resolveConfigByPackage: () => ({ enabled: { get: () => true } }) }
      }
      return undefined
    },
  }
  assert.equal(readCuaEnabled(enabledShape), true)

  // No config service (minimal test context): fall back to the legacy signal.
  assert.equal(readCuaEnabled({ get: (name) => (name === 'cuaEnabled' ? true : undefined) }), true)
  // Config service present but ui-cua not activated: treats it as off.
  assert.equal(readCuaEnabled({ get: (name) => (name === 'config' ? { resolveConfigByPackage: () => undefined } : true) }), false)
})

test('cuaEnabled prefers settings.describe() ui-cua value (live DSH shape)', () => {
  const withSettings = (enabled) => ({
    get(name) {
      if (name === 'cuaEnabled') return true // reflect value is true whenever ui-cua is loaded
      if (name === 'settings') {
        return {
          describe: () => [
            { ns: 'ui-cua', value: { enabled, blockSystemInput: true } },
            { ns: 'ui-conversation', value: { busyEnter: 'steer' } },
          ],
        }
      }
      return undefined
    },
  })
  assert.equal(readCuaEnabled(withSettings(false)), false)
  assert.equal(readCuaEnabled(withSettings(true)), true)
  assert.equal(computeStatus(withSettings(false), AGENT, EMPTY_RUNS, { platform: 'win32' }).cua.enabled, false)
  assert.equal(computeStatus(withSettings(true), AGENT, EMPTY_RUNS, { platform: 'win32' }).cua.enabled, true)

  // settings readable but ui-cua not activated -> off, not the reflect true.
  const withoutCua = {
    get(name) {
      if (name === 'cuaEnabled') return true
      if (name === 'settings') return { describe: () => [{ ns: 'ui-conversation', value: {} }] }
      return undefined
    },
  }
  assert.equal(readCuaEnabled(withoutCua), false)
})

test('computeStatus reports ready when enabled, provider registered, and CUA reachable', () => {
  const status = computeStatus(
    fakeCtx({ enabled: true, provider: 'dsh-cua', blocked: false, tools: ['cua_run_code'] }),
    AGENT,
    EMPTY_RUNS,
    { platform: 'win32' },
  )
  assert.equal(status.ready, true)
  assert.equal(status.cua.provider, 'dsh-cua')
  assert.equal(status.cua.tools.cuaRunCode, true)
  assert.equal(status.cua.tools.reachable, true)
  assert.deepEqual(status.setup, [])
  assert.deepEqual(status.notes, [])
  assert.equal(valueViolations(statusSchema(), status).length, 0)
  assert.equal(valueViolations(beginSchema(), {
    accepted: true,
    run: EMPTY_RUNS.begin('sess-1', { goal: 'x' }),
    status,
    rules: RULES_EN,
  }).length, 0)
})

test('computeStatus accepts the PTC program runtime and raw cua as reachability', () => {
  const ptc = computeStatus(fakeCtx({ enabled: true, provider: 'dsh-cua', program: true }), AGENT, EMPTY_RUNS)
  assert.equal(ptc.cua.tools.programRuntime, true)
  assert.equal(ptc.cua.tools.reachable, true)
  assert.equal(ptc.ready, true)
  const raw = computeStatus(fakeCtx({ enabled: true, provider: 'dsh-cua', tools: ['cua'] }), AGENT, EMPTY_RUNS)
  assert.equal(raw.cua.tools.rawCua, true)
  assert.equal(raw.ready, true)
})

test('computeStatus explains an enabled switch with no provider', () => {
  const status = computeStatus(fakeCtx({ enabled: true, provider: null }), AGENT, EMPTY_RUNS, { platform: 'darwin' })
  assert.equal(status.ready, false)
  assert.equal(status.cua.enabled, true)
  assert.equal(status.cua.provider, null)
  assert.deepEqual(adviceCodes(status).setup, ['provider', 'session', 'macos', 'consent', 'system-input'])
  assert.ok(status.notes.some((note) => note.includes('no CUA provider is registered')))
})

test('computeStatus explains an active provider that this session cannot reach', () => {
  const status = computeStatus(fakeCtx({ enabled: true, provider: 'dsh-cua', tools: [] }), AGENT, EMPTY_RUNS, { platform: 'win32' })
  assert.equal(status.ready, false)
  assert.equal(status.cua.provider, 'dsh-cua')
  assert.deepEqual(adviceCodes(status).setup.slice(0, 2), ['tool', 'session'])
  assert.ok(status.notes.some((note) => note.includes('sees no CUA tool yet')))
})

test('computeStatus handles agent-less calls and reflects the recorded run', () => {
  const runs = new RunStore(() => 1_700_000_000_000)
  runs.begin('sess-1', { goal: '整理桌面', target: '记事本' })
  const withAgent = computeStatus(fakeCtx({ enabled: true, provider: 'dsh-cua', tools: ['cua_run_code'] }), AGENT, runs)
  assert.equal(withAgent.session.run.goal, '整理桌面')
  assert.equal(withAgent.session.run.active, true)
  const withoutAgent = computeStatus(fakeCtx({ enabled: true, provider: 'dsh-cua' }), undefined, runs)
  assert.equal(withoutAgent.session.id, null)
  assert.equal(withoutAgent.session.run, null)
  assert.equal(withoutAgent.ready, true, 'no agent means tool visibility cannot be checked')
})

test('computeStatus tolerates throwing service getters and unknown platforms', () => {
  const ctx = {
    get(name) {
      if (name === 'computerUse') throw new Error('boom')
      if (name === 'cuaInputPreference') return { blocked: { get: () => { throw new Error('nope') } } }
      if (name === 'cuaEnabled') return true
      return undefined
    },
  }
  const status = computeStatus(ctx, AGENT, EMPTY_RUNS, { platform: 'freebsd' })
  assert.equal(status.platform, 'other')
  assert.equal(status.cua.provider, null)
  assert.equal(status.cua.systemInputBlocked, null)
  assert.deepEqual(adviceCodes(status).setup, ['provider', 'session', 'consent', 'system-input'])
  assert.ok(status.notes.some((note) => note.includes('could not be read')))
  assert.equal(platformBucket('win32'), 'win32')
  assert.equal(readService({ get: () => { throw new Error('x') } }, 'anything'), undefined)
})

test('status, begin, and end renderers state readiness and limits honestly', () => {
  const off = computeStatus(fakeCtx(), AGENT, EMPTY_RUNS, { platform: 'win32' })
  const offText = renderStatusForModel(off)
  assert.ok(offText.includes('NOT READY'))
  assert.ok(offText.includes('Setup:'))
  assert.ok(offText.includes('Do not attempt desktop actions'))

  const runs = new RunStore(() => 1_700_000_000_000)
  const run = runs.begin('sess-1', { goal: 'Fill the form' })
  const ready = computeStatus(fakeCtx({ enabled: true, provider: 'dsh-cua', blocked: false, tools: ['cua_run_code'] }), AGENT, runs)
  assert.ok(renderStatusForModel(ready).includes('READY'))
  assert.ok(renderStatusForModel(ready).includes('Fill the form'))

  const beginText = renderBeginForModel({ accepted: true, run, status: ready, rules: RULES_EN })
  assert.ok(beginText.includes('OceanDive run recorded'))
  assert.ok(beginText.includes('Rules for this run'))
  assert.ok(beginText.includes('Ask before high-risk actions'))
  assert.ok(beginText.includes('no continuous screen video'))

  const endText = renderEndForModel({ ended: true, run: runs.end('sess-1', 'Form filled').run, message: 'OceanDive run ended.' })
  assert.ok(endText.includes('OceanDive run ended.'))
  assert.ok(endText.includes('Form filled'))
  assert.equal(renderEndForModel({ ended: false, run: null, message: 'No OceanDive run was recorded for this session.' }), 'No OceanDive run was recorded for this session.')
  assert.ok(runLine(null).startsWith('none'))
  assert.ok(runLine(null, 'zh').startsWith('无'))
})

test('parseCommand understands actions, language, JSON, and end summaries', () => {
  assert.deepEqual(parseCommand(''), { action: 'status', lang: null, json: false, summary: null, error: null })
  assert.deepEqual(parseCommand('  STATUS zh --json '), { action: 'status', lang: 'zh', json: true, summary: null, error: null })
  assert.deepEqual(parseCommand('guide en'), { action: 'guide', lang: 'en', json: false, summary: null, error: null })
  assert.deepEqual(parseCommand('end 完成 了 en'), { action: 'end', lang: 'en', json: false, summary: '完成 了', error: null })
  assert.deepEqual(parseCommand('help'), { action: 'help', lang: null, json: false, summary: null, error: null })
  assert.equal(parseCommand('status extra').error, 'extra')
  assert.equal(parseCommand('bogus').error, 'bogus')
})

test('detectLanguage reads the locale preference when Settings exposes it', () => {
  assert.equal(detectLanguage({ get: (name) => (name === 'settings' ? settingsWith([{ ns: 'ui-locale', value: { preference: 'zh-CN' } }]) : undefined) }), 'zh')
  assert.equal(detectLanguage({ get: (name) => (name === 'settings' ? settingsWith([{ ns: 'locale', value: { preference: 'en' } }]) : undefined) }), 'en')
  assert.equal(detectLanguage({ get: (name) => (name === 'settings' ? settingsWith([{ ns: 'ui-locale', value: {} }, { ns: 'other', value: { preference: 'zh' } }]) : undefined) }), 'en')
  assert.equal(detectLanguage({ get: () => undefined }), 'en')
  assert.equal(detectLanguage({ get: () => { throw new Error('x') } }), 'en')
})

test('/oceandive handles status, guide, end, help, unknown args, and JSON in both languages', () => {
  const runs = new RunStore(() => 1_700_000_000_000)
  const ctx = fakeCtx({ enabled: true, provider: 'dsh-cua', blocked: false, tools: ['cua_run_code'] })
  runs.begin('sess-1', { goal: 'Fill the form', target: 'Notepad' })
  const command = buildCommand({ ctx, runs })
  assert.equal(command.name, 'oceandive')
  assert.ok(command.input.hint.includes('--json'))

  const enStatus = command.handler({ agent: AGENT, rawInput: 'status en' })
  assert.equal(enStatus.kind, 'success')
  assert.ok(!enStatus.text.includes('Computer Use：'))
  assert.ok(enStatus.text.includes('Computer Use: on (provider: dsh-cua'))
  assert.ok(enStatus.text.includes('Fill the form'))
  assert.ok(enStatus.text.includes('no continuous full-screen video'))

  const zhStatus = command.handler({ agent: AGENT, rawInput: 'status zh' })
  assert.ok(zhStatus.text.includes('Computer Use：已开启'))
  assert.ok(zhStatus.text.includes('OceanDive 运行：'))
  assert.ok(zhStatus.text.includes('限制：'))

  const json = command.handler({ agent: AGENT, rawInput: 'status en --json' })
  const parsed = JSON.parse(json.text)
  assert.equal(parsed.ready, true)
  assert.equal(parsed.session.run.goal, 'Fill the form')
  assert.equal(valueViolations(statusSchema(), parsed).length, 0)

  const guideEn = command.handler({ agent: AGENT, rawInput: 'guide en' })
  assert.equal(guideEn.text, RULES_EN)
  const guideZh = command.handler({ agent: AGENT, rawInput: 'guide zh' })
  assert.equal(guideZh.text, GUIDE_ZH)
  const guideJson = JSON.parse(command.handler({ agent: AGENT, rawInput: 'guide zh --json' }).text)
  assert.equal(guideJson.skill, 'dsh-oceandive')
  assert.equal(guideJson.rules, GUIDE_ZH)

  const help = command.handler({ agent: AGENT, rawInput: 'help' })
  assert.ok(help.text.includes('/oceandive status'))
  assert.ok(command.handler({ agent: AGENT, rawInput: 'help zh' }).text.includes('OceanDive 命令'))

  const bad = command.handler({ agent: AGENT, rawInput: 'wat' })
  assert.equal(bad.kind, 'error')
  assert.ok(bad.text.includes('Unrecognized argument'))
  assert.ok(command.handler({ agent: AGENT, rawInput: 'wat zh' }).text.includes('无法识别参数'))

  const ended = command.handler({ agent: AGENT, rawInput: 'end 完成 en' })
  assert.equal(ended.kind, 'success')
  assert.ok(ended.text.includes('OceanDive run marked ended.'))
  assert.ok(ended.text.includes('完成'))
  assert.equal(runs.get('sess-1').active, false)
  const endedJson = JSON.parse(command.handler({ agent: AGENT, rawInput: 'end --json' }).text)
  assert.equal(endedJson.ended, true)
  assert.equal(endedJson.run.active, false)

  const noRun = command.handler({ agent: { id: 'none' }, rawInput: 'end en' })
  assert.ok(noRun.text.includes('No OceanDive run is recorded'))
  const noAgent = command.handler({ agent: undefined, rawInput: 'status en' })
  assert.equal(noAgent.kind, 'success')
  assert.ok(noAgent.text.includes('OceanDive run: none'))
})

test('command render helpers localize setup and notes', () => {
  const status = computeStatus(fakeCtx(), AGENT, EMPTY_RUNS, { platform: 'win32' })
  const zh = renderCommandStatus(status, 'zh')
  assert.ok(zh.includes('开启步骤：'))
  assert.ok(zh.includes('Plugins → Built-in plugin settings → Computer use'))
  assert.ok(zh.includes('Windows 上保持桌面解锁'))
  assert.ok(renderCommandStatus(status, 'en').includes('Setup:'))
  assert.ok(renderCommandUsageError('zh', 'x').includes('无法识别参数'))
  assert.ok(renderCommandUsageError('en', 'x').includes('Unrecognized argument'))
  assert.ok(renderCommandHelp('zh').includes('/oceandive'))
  assert.equal(renderCommandGuide('en'), RULES_EN)
  assert.equal(renderCommandGuide('zh'), GUIDE_ZH)
  assert.ok(renderCommandEnd({ ended: false, run: null }, 'zh').includes('没有记录中的 OceanDive 运行'))
  assert.ok(renderCommandEnd({ ended: true, run: { ...EMPTY_RUNS.begin('s', { goal: 'g' }), active: false, endedAt: 1 } }, 'zh').includes('已标记为结束'))
})

test('policy copy covers every advice code and stays within the skill description cap', () => {
  assert.ok(SKILL_DESCRIPTION.length <= 500, `skill description is ${SKILL_DESCRIPTION.length} chars`)
  assert.ok(RULES_EN.includes('## Ask before high-risk actions'))
  assert.ok(RULES_EN.includes('no continuous screen video'))
  assert.ok(GUIDE_ZH.includes('高风险'))
  for (const lang of ['en', 'zh']) {
    for (const code of ['enable', 'provider', 'tool', 'session', 'windows', 'macos', 'consent', 'system-input']) {
      assert.equal(typeof SETUP_TEXT[lang][code], 'string', `${lang} setup ${code}`)
    }
    for (const code of ['provider-missing', 'tool-not-visible', 'system-input-blocked', 'system-input-unknown']) {
      assert.equal(typeof NOTE_TEXT[lang][code], 'string', `${lang} note ${code}`)
    }
  }
})

test('all wire schemas stay inside the enforced JSON Schema subset', () => {
  for (const [name, schema] of [['status', statusSchema()], ['begin', beginSchema()], ['end', endSchema()]]) {
    assert.deepEqual(schemaViolations(schema), [], `${name} schema`)
  }
  const end = { ended: false, run: null, message: 'No OceanDive run was recorded for this session.' }
  assert.equal(valueViolations(endSchema(), end).length, 0)
  assert.ok(valueViolations(endSchema(), { ended: 'no', run: null, message: 'x' }).length > 0)
  assert.ok(valueViolations(statusSchema(), { mode: 'wrong' }).length > 0)
  assert.ok(valueViolations(statusSchema(), { ...computeStatus(fakeCtx(), AGENT, EMPTY_RUNS), extra: 1 }).length > 0)
})
