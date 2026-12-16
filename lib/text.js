/**
 * Text renderers for the tool results and the `/oceandive` command.
 * Rendering is deliberately separate from `computeStatus`: the value is stable
 * JSON for scripts/integrations, while prose follows the surface's language.
 */

import { COMMAND_HELP, GUIDE_ZH, NOTE_TEXT, RULES_EN, SETUP_TEXT } from './policy.js'
import { adviceCodes } from './status.js'

/** ISO timestamp for model/CLI output; never throws on bad input. */
export function iso(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'unknown'
  try {
    return new Date(ms).toISOString()
  } catch {
    return 'unknown'
  }
}

/** One-line description of a run for model and command output. */
export function runLine(run, lang = 'en') {
  if (run === null || run === undefined) return lang === 'zh' ? '无' : 'none'
  const target = run.target === null ? null : run.target
  if (lang === 'zh') {
    const parts = [`目标「${run.goal}」`]
    if (target !== null) parts.push(`应用：${target}`)
    parts.push(`CUA 操作 ${run.operations} 次`)
    const lastApp = run.lastApp ?? target
    if (run.lastMethod !== null) parts.push(`最近：${run.lastMethod}${lastApp !== null ? ` on ${lastApp}` : ''}`)
    parts.push(run.active ? `进行中，开始于 ${iso(run.startedAt)}` : `已结束 ${iso(run.endedAt)}`)
    if (!run.active && run.summary !== null) parts.push(`总结：${run.summary}`)
    return parts.join(' · ')
  }
  const parts = [`goal "${run.goal}"`]
  if (target !== null) parts.push(`target: ${target}`)
  parts.push(`${run.operations} CUA operation${run.operations === 1 ? '' : 's'}`)
  const lastApp = run.lastApp ?? target
  if (run.lastMethod !== null) parts.push(`last: ${run.lastMethod}${lastApp !== null ? ` on ${lastApp}` : ''}`)
  parts.push(run.active ? `started ${iso(run.startedAt)}` : `ended ${iso(run.endedAt)}`)
  if (!run.active && run.summary !== null) parts.push(`summary: ${run.summary}`)
  return parts.join(' · ')
}

/** Setup and note lines for one language from shared advice codes. */
export function adviceLines(status, lang = 'en') {
  const { setup, notes } = adviceCodes(status)
  const setupText = SETUP_TEXT[lang] ?? SETUP_TEXT.en
  const noteText = NOTE_TEXT[lang] ?? NOTE_TEXT.en
  return {
    setup: setup.map((code) => setupText[code]).filter((text) => typeof text === 'string'),
    notes: notes.map((code) => noteText[code]).filter((text) => typeof text === 'string'),
  }
}

/** Two-line CUA state used by both surfaces. */
function cuaLine(status) {
  const { enabled, provider, tools } = status.cua
  if (status.ready) return `Computer Use: on (provider: ${provider}; CUA reachable in this session)`
  if (!enabled) return 'Computer Use: off (ui-cua.enabled is off)'
  if (!provider) return 'Computer Use: switched on, but no native provider is registered'
  if (!tools.reachable) return `Computer Use: on (provider: ${provider}), but no CUA tool is visible to this session yet`
  return `Computer Use: on (provider: ${provider})`
}

/** Model-facing status text for `oceandive_status`. */
export function renderStatusForModel(status) {
  const lines = [
    `OceanDive ${status.version} — ${status.ready ? 'READY' : 'NOT READY'}`,
    cuaLine(status),
    `CUA surface for this session: cua_run_code=${status.cua.tools.cuaRunCode ? 'yes' : 'no'}, raw cua=${status.cua.tools.rawCua ? 'yes' : 'no'}, program runtime=${status.cua.tools.programRuntime ? 'yes' : 'no'} (reachable: ${status.cua.tools.reachable ? 'yes' : 'no'})`,
    `System mouse/keyboard requests: ${status.cua.systemInputBlocked === true ? 'blocked' : status.cua.systemInputBlocked === false ? 'allowed' : 'unknown'}`,
    `OceanDive run: ${runLine(status.session.run)}`,
  ]
  if (status.session.id !== null) lines.splice(3, 0, `Session: ${status.session.id}`)
  if (status.setup.length > 0) {
    lines.push('Setup:')
    status.setup.forEach((step, index) => lines.push(`${index + 1}. ${step}`))
  }
  if (status.notes.length > 0) {
    lines.push('Notes:')
    for (const note of status.notes) lines.push(`- ${note}`)
  }
  if (!status.ready) lines.push('Do not attempt desktop actions until the setup above is done; report these steps to the user.')
  return lines.join('\n')
}

/** Model-facing text for `oceandive_begin`. */
export function renderBeginForModel(value) {
  const { run, status, rules } = value
  const lines = [
    'OceanDive run recorded for this session.',
    `Goal: ${run.goal}`,
    `Target: ${run.target === null ? 'not specified' : run.target}`,
    `Run: active · operations: 0 · started ${iso(run.startedAt)}`,
    `Status: ${status.ready ? 'READY — CUA is reachable for this session.' : 'NOT READY — do not operate the desktop yet.'}`,
  ]
  if (!status.ready && status.setup.length > 0) {
    lines.push('Setup:')
    status.setup.forEach((step, index) => lines.push(`${index + 1}. ${step}`))
    lines.push('Do not attempt desktop actions until the user completes this setup. After it is done, call oceandive_begin again (or oceandive_status) before touching an app.')
  }
  if (status.notes.length > 0) {
    lines.push('Notes:')
    for (const note of status.notes) lines.push(`- ${note}`)
  }
  lines.push('', 'Rules for this run (also the dsh-oceandive skill; do not load that skill again while these rules are in context):', '', rules)
  return lines.join('\n')
}

/** Model-facing text for `oceandive_end`. */
export function renderEndForModel(value) {
  if (!value.ended || value.run === null) return value.message
  return [
    value.message,
    `Goal: ${value.run.goal}`,
    `Run: ${runLine(value.run)}`,
  ].join('\n')
}

/** Human-facing `/oceandive status` text, localized to en or zh. */
export function renderCommandStatus(status, lang = 'en') {
  const zh = lang === 'zh'
  const lines = [`OceanDive ${status.version} — ${zh ? '状态' : 'status'}`]
  if (zh) {
    if (!status.cua.enabled) lines.push('Computer Use：未开启（ui-cua.enabled 处于关闭状态）')
    else if (status.cua.provider === null) lines.push('Computer Use：已开启，但原生 provider 尚未注册')
    else if (!status.cua.tools.reachable) lines.push(`Computer Use：已开启（provider：${status.cua.provider}），但当前会话还看不到 CUA 工具`)
    else lines.push(`Computer Use：已开启（provider：${status.cua.provider}；当前会话可用 CUA）`)
    lines.push(`系统鼠标/键盘请求：${status.cua.systemInputBlocked === true ? '已禁止（默认）' : status.cua.systemInputBlocked === false ? '允许' : '未知'}`)
    lines.push(`OceanDive 运行：${runLine(status.session.run, 'zh')}`)
  } else {
    lines.push(cuaLine(status))
    lines.push(`System mouse/keyboard requests: ${status.cua.systemInputBlocked === true ? 'blocked (default)' : status.cua.systemInputBlocked === false ? 'allowed' : 'unknown'}`)
    lines.push(`OceanDive run: ${runLine(status.session.run)}`)
  }
  const { setup, notes } = adviceLines(status, lang)
  if (setup.length > 0) {
    lines.push(zh ? '开启步骤：' : 'Setup:')
    setup.forEach((step, index) => lines.push(`${index + 1}. ${step}`))
  }
  if (notes.length > 0) {
    lines.push(zh ? '注意：' : 'Notes:')
    for (const note of notes) lines.push(`- ${note}`)
  }
  if (zh) {
    lines.push('限制：CUA 按需截图与无障碍树、操作均记录；没有连续全屏视频，也没有实时音频。')
    lines.push('开始：点输入框下方 OceanDive 条的「填入 OceanDive 指令」，或直接发送「OceanDive：<任务>」；发送 /dsh-oceandive 可载入规则。')
    lines.push('命令：/oceandive status | guide | end | help；可加 zh 或 en；--json 供脚本使用。')
  } else {
    lines.push('Limits: CUA screenshots and accessibility trees are turn-based and logged; no continuous full-screen video and no live audio.')
    lines.push('Start: click "Insert OceanDive prompt" in the OceanDive bar, or send "OceanDive: <task>"; send /dsh-oceandive to load the rules.')
    lines.push('Commands: /oceandive status | guide | end | help; add zh or en; --json for scripts.')
  }
  return lines.join('\n')
}

/** `/oceandive guide` text. */
export function renderCommandGuide(lang = 'en') {
  return lang === 'zh' ? GUIDE_ZH : RULES_EN
}

/** `/oceandive end` text. */
export function renderCommandEnd(outcome, lang = 'en') {
  const zh = lang === 'zh'
  if (!outcome.ended || outcome.run === null) {
    return zh ? '当前会话没有记录中的 OceanDive 运行。' : 'No OceanDive run is recorded for this session.'
  }
  if (zh) {
    const lines = ['OceanDive 运行已标记为结束。', `目标：${outcome.run.goal}`, `记录：${runLine(outcome.run, 'zh')}`]
    if (outcome.run.summary === null) lines.push('提示：可用 /oceandive end <一句话总结> 补上总结。')
    return lines.join('\n')
  }
  const lines = ['OceanDive run marked ended.', `Goal: ${outcome.run.goal}`, `Record: ${runLine(outcome.run)}`]
  if (outcome.run.summary === null) lines.push('Tip: /oceandive end <one-line summary> adds a summary.')
  return lines.join('\n')
}

/** `/oceandive help` text. */
export function renderCommandHelp(lang = 'en') {
  return COMMAND_HELP[lang] ?? COMMAND_HELP.en
}

/** Error text for an unknown `/oceandive` argument. */
export function renderCommandUsageError(lang = 'en', token = '') {
  if (lang === 'zh') {
    return `无法识别参数${token ? `「${token}」` : ''}。\n\n${COMMAND_HELP.zh}`
  }
  return `Unrecognized argument${token ? ` "${token}"` : ''}.\n\n${COMMAND_HELP.en}`
}
