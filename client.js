/**
 * Skydive-lite — Client half.
 *
 * A lazy browser module registered by the DSH Web module loader (same format as
 * the decoration template: `window.__ModuleLoader__.load({ id, factory })`).
 * It renders one ambient bar plus an expandable inline panel into the real
 * `conversation.composer.dock` slot (session scope, below the composer card):
 *
 * - reads Computer Use state from the Host's read-only `pluginInventory/list`
 *   Remote (no session-log writes, no polling);
 * - "Insert Skydive prompt" fills or appends a localized start prompt through
 *   the composer dock's standard `inputActions` (the user adds the task and
 *   sends it with Enter);
 * - "Stop" cancels the running turn through the session-scoped `sessions`
 *   service (`ISession.cancel()`), with a `remote.session.cancel` fallback;
 * - all copy goes through the Client locale dictionary; all colors are
 *   `--dsw-alias-*` theme tokens; styles are component-local; no DOM outside the
 *   component and no Harness Client package is imported.
 */

window.__ModuleLoader__.load({
  id: 'dsh-skydive-lite',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'skydive'
    const SLOT = 'conversation.composer.dock'
    const ENTRY_ID = 'skydive-lite'
    const CUA_CORE_PACKAGE = '@deepseek-ai/dsh-cua'
    const CUA_PROVIDER_PACKAGES = ['@deepseek-ai/dsh-cua-windows', '@deepseek-ai/dsh-cua-macos']

    // Prompt template mirrors lib/policy.js PROMPT_START.en/zh; keep both in sync.
    const EN = {
      'bar.title': 'Skydive-lite',
      'bar.label': 'Skydive-lite controls',
      'bar.cua.loading': 'Checking CUA…',
      'bar.cua.on': 'Computer Use on',
      'bar.cua.off': 'Computer Use off',
      'bar.cua.starting': 'Computer Use starting…',
      'bar.cua.error': 'Computer Use error',
      'bar.cua.unknown': 'Computer Use unknown',
      'bar.cua.unavailable': 'Computer Use unavailable',
      'bar.running': 'Running',
      'bar.idle': 'Idle',
      'bar.insert': 'Insert Skydive prompt',
      'bar.stop': 'Stop',
      'bar.stopping': 'Stopping…',
      'bar.expand': 'Details',
      'bar.collapse': 'Hide',
      'bar.refresh': 'Refresh',
      'bar.close': 'Close',
      'panel.title': 'Skydive-lite controls',
      'panel.cua': 'Computer Use',
      'panel.session': 'Session',
      'panel.howTo': 'How to start',
      'panel.rulesTitle': 'Guardrails',
      'panel.help.loading': 'Checking the Host for Computer Use…',
      'panel.help.on': 'Computer Use is on. Ask for a task and the model will operate the app with DSH CUA while you watch. If it reports CUA is unreachable, start a new session or check tool restrictions.',
      'panel.help.off': 'Turn it on in Plugins → Built-in plugin settings → Computer use. On Windows keep the desktop unlocked and prefer standard-privilege windows. The first time the model selects an app, DSH asks you to allow it.',
      'panel.help.starting': 'The native Computer Use provider is starting. Refresh in a moment.',
      'panel.help.error': 'Computer Use is switched on but its provider did not start. Check the Computer use settings page or restart DSH.',
      'panel.help.unknown': 'Could not read the Computer Use state from the Host. Open Plugins → Built-in plugin settings → Computer use to check it.',
      'panel.help.unavailable': 'Computer Use is disabled or unsupported in this profile. Check the Computer use row under Plugins.',
      'panel.step1': 'Turn on Computer Use in Plugins → Built-in plugin settings → Computer use; on Windows keep the desktop unlocked.',
      'panel.step1On': 'Computer Use is on — no setup needed.',
      'panel.step2': 'Click “Insert Skydive prompt”, replace the task placeholder, and press Enter.',
      'panel.step3': 'Watch the first app prompt and allow the app; the model narrates and asks before high-risk actions.',
      'panel.voice': 'Voice is optional: use the Voice input plugin if enabled, OS dictation, or just type. The model receives text.',
      'panel.rule1': 'Uses DSH Computer Use only; every app needs your Allow in the DSH prompt.',
      'panel.rule2': 'Sending, submitting, deleting, paying, or changing permissions asks you first.',
      'panel.rule3': 'Say stop or press Stop and the agent yields immediately.',
      'panel.rule4': 'Turn-based screenshots and accessibility trees; no continuous screen video, no live audio.',
      'panel.stopHint': 'Stop cancels the running turn; already-queued messages stay.',
      'panel.idleHint': 'Nothing is running in this session right now.',
      'panel.stopUnavailable': 'Session control is unavailable in this window.',
      'panel.stopSent': 'Stop requested.',
      'panel.stopFailed': 'Could not stop the turn.',
      'panel.insertDone': 'Prompt inserted into the composer. Add your task and press Enter.',
      'panel.insertAppended': 'Prompt appended to your draft. Add your task and press Enter.',
      'panel.insertFailed': 'Could not edit the draft. Click the composer and try again.',
      'prompt.start': 'Skydive-lite: please call skydive_begin first, then use DSH\'s built-in Computer Use tools to do the task below. Report briefly every few actions. Ask me before sending, submitting, deleting, paying, or changing permissions. Stop at once when I say stop. If Computer Use is not ready, tell me the enable steps instead of attempting desktop actions.\n\nTask: ',
    }

    const ZH = {
      'bar.title': 'Skydive-lite',
      'bar.label': 'Skydive-lite 控制条',
      'bar.cua.loading': '正在检查 CUA…',
      'bar.cua.on': 'Computer Use 已开启',
      'bar.cua.off': 'Computer Use 未开启',
      'bar.cua.starting': 'Computer Use 启动中…',
      'bar.cua.error': 'Computer Use 异常',
      'bar.cua.unknown': 'Computer Use 状态未知',
      'bar.cua.unavailable': 'Computer Use 不可用',
      'bar.running': '运行中',
      'bar.idle': '空闲',
      'bar.insert': '填入 Skydive 指令',
      'bar.stop': '停止',
      'bar.stopping': '正在停止…',
      'bar.expand': '详情',
      'bar.collapse': '收起',
      'bar.refresh': '刷新',
      'bar.close': '关闭',
      'panel.title': 'Skydive-lite 控制面板',
      'panel.cua': 'Computer Use',
      'panel.session': '当前会话',
      'panel.howTo': '怎么开始',
      'panel.rulesTitle': '安全约定',
      'panel.help.loading': '正在向 Host 查询 Computer Use 状态…',
      'panel.help.on': 'Computer Use 已开启。你说出任务后，模型会用 DSH CUA 操作应用，你在旁边看着。如果模型说用不了 CUA，请新开会话或检查工具限制。',
      'panel.help.off': '在 Plugins → Built-in plugin settings → Computer use 打开开关。Windows 上保持桌面解锁，尽量操作普通权限窗口。模型第一次选择应用时，DSH 会弹窗让你允许。',
      'panel.help.starting': 'Computer Use 原生 provider 正在启动，稍等片刻后点刷新。',
      'panel.help.error': 'Computer Use 已开启但 provider 没有启动成功。到 Computer use 设置页看告警，或重启 DSH。',
      'panel.help.unknown': '没能从 Host 读到 Computer Use 状态。请到 Plugins → Built-in plugin settings → Computer use 查看。',
      'panel.help.unavailable': '此 profile 中 Computer Use 被禁用或不受支持。请到 Plugins 页查看 Computer use 一行。',
      'panel.step1': '在 Plugins → Built-in plugin settings → Computer use 开启 Computer Use；Windows 上保持桌面解锁。',
      'panel.step1On': 'Computer Use 已开启，无需额外设置。',
      'panel.step2': '点“填入 Skydive 指令”，把「任务：」后面补成你要做的事，然后按 Enter 发送。',
      'panel.step3': '留意第一次的应用授权弹窗并允许；模型会边做边汇报，高风险动作前先问你。',
      'panel.voice': '语音可选：启用了 Voice input 插件就用它，或用系统听写，或直接打字；模型收到的始终是文字。',
      'panel.rule1': '只用 DSH 内置 Computer Use；每个应用都要你在 DSH 弹窗里允许。',
      'panel.rule2': '发送、提交、删除、支付、改权限前都会先问你。',
      'panel.rule3': '你说“停”或点“停止”，Agent 立即让路。',
      'panel.rule4': '按需截图 + 无障碍树；没有连续全屏视频，也没有实时音频。',
      'panel.stopHint': '停止会取消当前回合；已排队的消息保留。',
      'panel.idleHint': '当前会话没有正在运行的回合。',
      'panel.stopUnavailable': '当前窗口无法控制会话停止。',
      'panel.stopSent': '已请求停止。',
      'panel.stopFailed': '停止失败。',
      'panel.insertDone': '已填入输入框，补充任务后按 Enter 发送。',
      'panel.insertAppended': '已追加到当前草稿，补充任务后按 Enter 发送。',
      'panel.insertFailed': '无法写入输入框，请点一下输入框后重试。',
      'prompt.start': 'Skydive-lite：请先调用 skydive_begin 记录本次任务，然后使用 DSH 内置的 Computer Use 工具完成下面的任务。每完成几步简要汇报一次；涉及发送、提交、删除、支付或修改权限前先停下来问我；我说“停”就立即停止。如果 Computer Use 还没就绪，请告诉我如何开启，不要尝试操作桌面。\n\n任务：',
    }

    const HELP_KEY = {
      loading: 'panel.help.loading',
      on: 'panel.help.on',
      off: 'panel.help.off',
      starting: 'panel.help.starting',
      error: 'panel.help.error',
      unknown: 'panel.help.unknown',
      unavailable: 'panel.help.unavailable',
    }

    const CSS = `
.skydive-lite { width: 100%; min-width: 0; color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 1.45; }
.skydive-lite *, .skydive-lite *::before, .skydive-lite *::after { box-sizing: border-box; }
.skydive-lite-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; padding: 4px 2px 0; min-height: 28px; }
.skydive-lite-brand { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; color: var(--dsw-alias-label-primary); white-space: nowrap; }
.skydive-lite-logo { display: inline-flex; width: 16px; height: 16px; flex: none; color: var(--dsw-alias-brand-primary); }
.skydive-lite-logo svg { width: 16px; height: 16px; display: block; }
.skydive-lite-chip { display: inline-flex; align-items: center; gap: 5px; min-width: 0; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.skydive-lite-dot { width: 7px; height: 7px; border-radius: 999px; flex: none; background: var(--dsw-alias-state-idle-primary); }
.skydive-lite-dot[data-state="on"] { background: var(--dsw-alias-state-success-primary); }
.skydive-lite-dot[data-state="starting"] { background: var(--dsw-alias-state-warn-primary); }
.skydive-lite-dot[data-state="error"] { background: var(--dsw-alias-state-error-primary); }
.skydive-lite-dot[data-state="running"] { background: var(--dsw-alias-brand-primary); }
.skydive-lite-spacer { flex: 1 1 auto; min-width: 0; }
.skydive-lite-btn { appearance: none; border: 1px solid var(--dsw-alias-border-l1); background: transparent; color: var(--dsw-alias-label-primary); border-radius: 8px; padding: 4px 9px; height: 26px; font: inherit; font-size: 12px; line-height: 1; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px; white-space: nowrap; }
.skydive-lite-btn:hover { background: var(--dsw-alias-bg-layer-2); }
.skydive-lite-btn:active { background: var(--dsw-alias-bg-layer-1); }
.skydive-lite-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skydive-lite-btn[disabled] { opacity: 0.55; cursor: default; }
.skydive-lite-btn[disabled]:hover { background: transparent; }
.skydive-lite-btn--primary { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.skydive-lite-btn--danger { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.skydive-lite-panel { margin-top: 8px; padding: 10px 12px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
.skydive-lite-panel-head { display: flex; align-items: center; gap: 6px; margin-bottom: 2px; }
.skydive-lite-panel-title { font-size: 13px; font-weight: 600; }
.skydive-lite-row { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 4px 10px; align-items: start; padding: 7px 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.skydive-lite-panel-head + .skydive-lite-row { border-top: 0; }
.skydive-lite-label { color: var(--dsw-alias-label-secondary); font-size: 12px; padding-top: 1px; }
.skydive-lite-value { min-width: 0; display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
.skydive-lite-value-head { display: inline-flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.skydive-lite-text { overflow-wrap: anywhere; }
.skydive-lite-muted { color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; margin: 0; }
.skydive-lite-note { font-size: 11.5px; }
.skydive-lite-steps { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 3px; overflow-wrap: anywhere; }
.skydive-lite-steps li { margin: 0; }
.skydive-lite-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.skydive-lite-notice { margin: 6px 0 0; padding-top: 6px; border-top: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.skydive-lite-notice[data-kind="success"] { color: var(--dsw-alias-state-success-primary); }
.skydive-lite-notice[data-kind="error"] { color: var(--dsw-alias-state-error-primary); }
@media (max-width: 560px) {
  .skydive-lite-row { grid-template-columns: minmax(0, 1fr); gap: 2px; }
}
`

    /** Trim a host diagnostic to a bounded, single-line hint. */
    function clip(text) {
      return String(text || '').replace(/\s+/gu, ' ').trim().slice(0, 200)
    }

    /**
     * Map a Host `pluginInventory/list` snapshot to the bar's Computer Use state.
     * The `ui-cua` row is always present on desktop; its provider row
     * (`cua-windows` / `cua-macos`) is active only while `ui-cua.enabled` is on.
     * Pure function; exported on the component for unit tests.
     */
    function classifyCua(snapshot) {
      const entries = snapshot && Array.isArray(snapshot.entries) ? snapshot.entries : null
      if (entries === null) return { state: 'unknown', detail: '' }
      const core = entries.find((entry) => entry && entry.moduleName === CUA_CORE_PACKAGE)
      if (!core) return { state: 'unknown', detail: 'cua package absent' }
      if (core.fiberPhase === 'failed') return { state: 'error', detail: clip(core.diagnostic) }
      if (core.enabled === false) return { state: 'unavailable', detail: '' }
      const providers = entries.filter((entry) => entry
        && CUA_PROVIDER_PACKAGES.includes(entry.moduleName)
        && entry.enabled !== false)
      if (providers.length === 0) return { state: 'unknown', detail: 'no provider row' }
      const provider = providers.find((entry) => entry.fiberPhase === 'active')
        || providers.find((entry) => entry.fiberPhase === 'failed')
        || providers[0]
      if (provider.fiberPhase === 'active') return { state: 'on', detail: '' }
      if (provider.fiberPhase === 'failed') return { state: 'error', detail: clip(provider.diagnostic) }
      if (provider.fiberPhase === 'loading') return { state: 'starting', detail: '' }
      return { state: 'off', detail: '' }
    }

    // The Client runtime context is captured when `apply` runs and is read by
    // the component's action handlers on demand. One factory instance serves
    // one plugin instance, so the slot registration and the component share it.
    let runtimeCtx = null

    /** Inline logo for the bar: parachute canopy carrying a cursor. */
    const LOGO = h('svg', { viewBox: '0 0 36 36', 'aria-hidden': true, focusable: 'false' },
      h('path', { d: 'M5.5 14C8.5 4 27.5 4 30.5 14C27.5 10.5 23 10 18 10C13 10 8.5 10.5 5.5 14Z', fill: 'currentColor', opacity: 0.92 }),
      h('path', { d: 'M10.6 13.6L16.8 19.8M25.4 13.6L19.8 19.8', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', fill: 'none', opacity: 0.65 }),
      h('path', { d: 'M16.6 18.4L16.6 28.6L19.5 26L21.7 30.2L24 29L21.8 24.8L25.5 24.4Z', fill: 'currentColor' }),
    )

    function SkydiveBar(props) {
      const { t, sessionId, useSession, useInput, inputActions, useAccess } = props
      const tr = typeof t === 'function' ? t : (key) => EN[key] || ZH[key] || key

      // Standard conversation-session props: running state, draft, stop access.
      const running = useSession((snapshot) => snapshot.running)
      // Subagent conversations keep the composer; Skydive-lite is for the main
      // conversation only, so its bar renders nothing there.
      const isSubagent = useSession((snapshot) => snapshot.subagent !== null)
      const draft = useInput((snapshot) => snapshot.draft)
      const canCancel = useAccess('session/cancel') !== false

      const [open, setOpen] = React.useState(false)
      const [cua, setCua] = React.useState({ state: 'loading', detail: '' })
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [busyAction, setBusyAction] = React.useState(null)

      const mountedRef = React.useRef(false)
      const requestRef = React.useRef(0)
      const toggleRef = React.useRef(null)

      function getService(name) {
        try {
          return runtimeCtx ? runtimeCtx.get(name) : undefined
        } catch {
          return undefined
        }
      }

      function loadCua(showLoading) {
        const request = ++requestRef.current
        if (showLoading && mountedRef.current) setCua({ state: 'loading', detail: '' })
        const remote = getService('remote')
        const inventory = getService('remote.pluginInventory') || (remote && remote.pluginInventory)
        if (!inventory || typeof inventory.list !== 'function') {
          if (mountedRef.current && request === requestRef.current) setCua({ state: 'unknown', detail: '' })
          return
        }
        Promise.resolve()
          .then(() => inventory.list())
          .then((result) => {
            if (!mountedRef.current || request !== requestRef.current) return
            if (!result || result.ok !== true) {
              setCua({ state: 'unknown', detail: '' })
              return
            }
            setCua(classifyCua(result.value))
          })
          .catch(() => {
            if (!mountedRef.current || request !== requestRef.current) return
            setCua({ state: 'unknown', detail: '' })
          })
      }

      // Load once per session; reset transient notices on session change and
      // stop applying late results after unmount or a newer request.
      React.useEffect(() => {
        mountedRef.current = true
        if (!isSubagent) {
          setNotice(null)
          setBusyAction(null)
          void loadCua(false)
        }
        return () => {
          mountedRef.current = false
          requestRef.current += 1
        }
      }, [sessionId, isSubagent])

      // Refresh silently when the panel opens.
      React.useEffect(() => {
        if (open) void loadCua(false)
      }, [open])

      function closePanel() {
        setOpen(false)
        if (toggleRef.current && typeof toggleRef.current.focus === 'function') toggleRef.current.focus()
      }

      function insertPrompt() {
        const promptText = tr('prompt.start')
        try {
          if (!inputActions || typeof inputActions.setDraft !== 'function') {
            setNotice({ kind: 'error', key: 'panel.insertFailed' })
            return
          }
          if (typeof draft === 'string' && draft.trim().length > 0
            && typeof inputActions.captureInsertion === 'function'
            && typeof inputActions.insertText === 'function') {
            const span = inputActions.captureInsertion()
            const appended = inputActions.insertText(`\n\n${promptText}`, span)
            setNotice(appended === false
              ? { kind: 'error', key: 'panel.insertFailed' }
              : { kind: 'success', key: 'panel.insertAppended' })
            return
          }
          inputActions.setDraft(promptText)
          setNotice({ kind: 'success', key: 'panel.insertDone' })
        } catch {
          setNotice({ kind: 'error', key: 'panel.insertFailed' })
        }
      }

      function stopTurn() {
        if (busy) return
        setBusy(true)
        setBusyAction('stop')
        const finish = (nextNotice) => {
          if (!mountedRef.current) return
          setBusy(false)
          setBusyAction(null)
          setNotice(nextNotice)
        }
        let request
        try {
          const sessions = getService('sessions')
          let session
          try {
            session = sessions && typeof sessions.binding === 'function'
              ? sessions.binding(sessionId)?.session
              : undefined
          } catch {
            session = undefined
          }
          if (session && typeof session.cancel === 'function') {
            request = session.cancel()
          } else {
            const remote = getService('remote')
            const sessionRemote = getService('remote.session') || (remote && remote.session)
            if (!sessionRemote || typeof sessionRemote.cancel !== 'function') {
              finish({ kind: 'error', key: 'panel.stopUnavailable' })
              return
            }
            request = sessionRemote.cancel({ sessionId })
          }
        } catch {
          finish({ kind: 'error', key: 'panel.stopFailed' })
          return
        }
        Promise.resolve(request).then(
          (result) => finish(result && result.ok === true
            ? { kind: 'success', key: 'panel.stopSent' }
            : { kind: 'error', key: 'panel.stopFailed' }),
          () => finish({ kind: 'error', key: 'panel.stopFailed' }),
        )
      }

      if (isSubagent) return null

      const stateKey = `bar.cua.${cua.state}`
      const helpKey = HELP_KEY[cua.state] || 'panel.help.unknown'
      const helpText = tr(helpKey)
      const cuaHelp = cua.detail ? `${helpText} (${cua.detail})` : helpText

      const stopButton = (className) => h('button', {
        type: 'button',
        className,
        onClick: stopTurn,
        disabled: busy || !canCancel,
      }, busyAction === 'stop' ? tr('bar.stopping') : tr('bar.stop'))

      const bar = h('div', { className: 'skydive-lite-bar', role: 'group', 'aria-label': tr('bar.label') },
        h('span', { className: 'skydive-lite-brand' },
          h('span', { className: 'skydive-lite-logo' }, LOGO),
          h('span', null, tr('bar.title')),
        ),
        h('span', { className: 'skydive-lite-chip', 'data-state': cua.state, title: cuaHelp },
          h('span', { className: 'skydive-lite-dot', 'data-state': cua.state, 'aria-hidden': true }),
          h('span', null, tr(stateKey)),
        ),
        running ? h('span', { className: 'skydive-lite-chip' },
          h('span', { className: 'skydive-lite-dot', 'data-state': 'running', 'aria-hidden': true }),
          h('span', null, tr('bar.running')),
        ) : null,
        h('span', { className: 'skydive-lite-spacer' }),
        running && canCancel ? stopButton('skydive-lite-btn skydive-lite-btn--danger') : null,
        h('button', {
          type: 'button',
          className: 'skydive-lite-btn skydive-lite-btn--primary',
          onClick: insertPrompt,
        }, tr('bar.insert')),
        h('button', {
          type: 'button',
          ref: toggleRef,
          className: 'skydive-lite-btn',
          'aria-expanded': open,
          onClick: () => setOpen((value) => !value),
        }, tr(open ? 'bar.collapse' : 'bar.expand')),
      )

      const panel = open ? h('div', {
        className: 'skydive-lite-panel',
        role: 'region',
        'aria-label': tr('panel.title'),
      },
        h('div', { className: 'skydive-lite-panel-head' },
          h('span', { className: 'skydive-lite-panel-title' }, tr('panel.title')),
          h('span', { className: 'skydive-lite-spacer' }),
          h('button', {
            type: 'button',
            className: 'skydive-lite-btn',
            onClick: () => { void loadCua(true) },
            disabled: cua.state === 'loading' || busy,
          }, tr('bar.refresh')),
          h('button', {
            type: 'button',
            className: 'skydive-lite-btn',
            onClick: closePanel,
          }, tr('bar.close')),
        ),
        h('div', { className: 'skydive-lite-row' },
          h('span', { className: 'skydive-lite-label' }, tr('panel.cua')),
          h('div', { className: 'skydive-lite-value' },
            h('span', { className: 'skydive-lite-value-head' },
              h('span', { className: 'skydive-lite-dot', 'data-state': cua.state, 'aria-hidden': true }),
              h('span', { className: 'skydive-lite-text' }, tr(stateKey)),
            ),
            h('p', { className: 'skydive-lite-muted' }, cuaHelp),
          ),
        ),
        h('div', { className: 'skydive-lite-row' },
          h('span', { className: 'skydive-lite-label' }, tr('panel.session')),
          h('div', { className: 'skydive-lite-value' },
            h('span', { className: 'skydive-lite-text' }, tr(running ? 'bar.running' : 'bar.idle')),
            h('p', { className: 'skydive-lite-muted' }, tr(running ? 'panel.stopHint' : 'panel.idleHint')),
            running
              ? (canCancel
                ? stopButton('skydive-lite-btn skydive-lite-btn--danger')
                : h('p', { className: 'skydive-lite-muted' }, tr('panel.stopUnavailable')))
              : null,
          ),
        ),
        h('div', { className: 'skydive-lite-row' },
          h('span', { className: 'skydive-lite-label' }, tr('panel.howTo')),
          h('div', { className: 'skydive-lite-value' },
            h('ol', { className: 'skydive-lite-steps' },
              h('li', null, tr(cua.state === 'on' ? 'panel.step1On' : 'panel.step1')),
              h('li', null, tr('panel.step2')),
              h('li', null, tr('panel.step3')),
            ),
            h('p', { className: 'skydive-lite-muted skydive-lite-note' }, tr('panel.voice')),
          ),
        ),
        h('div', { className: 'skydive-lite-row' },
          h('span', { className: 'skydive-lite-label' }, tr('panel.rulesTitle')),
          h('ul', { className: 'skydive-lite-steps skydive-lite-value' },
            h('li', null, tr('panel.rule1')),
            h('li', null, tr('panel.rule2')),
            h('li', null, tr('panel.rule3')),
            h('li', null, tr('panel.rule4')),
          ),
        ),
      ) : null

      // Notices sit outside the collapsible panel so feedback for an action
      // taken from the collapsed bar ("Insert", "Stop") is still visible.
      const noticeView = notice ? h('p', {
        className: 'skydive-lite-notice',
        'data-kind': notice.kind,
        role: 'status',
        'aria-live': 'polite',
      }, tr(notice.key)) : null

      return h('div', { className: 'skydive-lite' }, h('style', null, CSS), bar, panel, noticeView)
    }

    // Test seam: pure helpers and dictionaries are reachable from `node --test`
    // without rendering React; nothing reads these at runtime.
    SkydiveBar.classifyCua = classifyCua
    SkydiveBar.dictionaries = { en: EN, zh: ZH }
    SkydiveBar.slot = SLOT
    SkydiveBar.entryId = ENTRY_ID
    SkydiveBar.localeNamespace = NS

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        runtimeCtx = ctx
        ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), 'skydive-lite: locale')
        ctx.slots.inject(SLOT, () => ctx.slots.register({
          name: SLOT,
          id: ENTRY_ID,
          order: 20,
          locale: NS,
        }, SkydiveBar))
      },
    }
  },
})
