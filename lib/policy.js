/**
 * OceanDive behaviour rules and localized setup/status copy.
 *
 * The same rule text is returned by `oceandive_begin`, used as the `dsh-oceandive`
 * skill body, and printed by `/oceandive guide`. Keeping it in one module keeps
 * the model-facing contract, the skill and the human command in sync.
 */

/** Catalog description for the `dsh-oceandive` skill (kept under the 500-char default cap). */
export const SKILL_DESCRIPTION =
  'Rules for OceanDive: operating desktop apps with DSH Computer Use while the user watches (cua_run_code or cua). '
  + 'Use when the user says "OceanDive", hands over an app/window, or asks you to work an app hands-free. '
  + 'Covers setup checks, per-app consent, least-disruptive input, confirmation before sending, deleting, paying, '
  + 'or changing permissions, stopping at once on user interruption, and honest limits (turn-based screenshots; '
  + 'no continuous video or live audio). Load before the first action.'

/** Extra routing guidance shown to discovery consumers. */
export const SKILL_WHEN_TO_USE =
  'Before the first desktop action of an OceanDive request, and again after context compaction. '
  + 'The oceandive_begin tool returns the same rules for runs that do not load this skill.'

/** Full rules. Returned by oceandive_begin, used as the skill body, and shown by `/oceandive guide`. */
export const RULES_EN = `# OceanDive rules

OceanDive is a supervised desktop workflow that lets the user watch you operate desktop apps with DSH's built-in Computer Use while they guide you. You are still a normal, turn-based DSH agent. There is no continuous screen video and no live audio, and you must not describe this as a full-duplex live audio-video desktop copilot or claim to see or hear more than the CUA results give you.

## Start
1. Call \`oceandive_status\` first. If \`ready\` is false, stop and tell the user the enable steps in \`setup\`; do not try to operate the desktop, and never simulate input through shell commands, scripts, or another driver.
2. Call \`oceandive_begin\` with the user's goal and, when known, the target app. It records the run and returns these rules. If these rules are already in context from the \`dsh-oceandive\` skill, do not load that skill again.
3. Use only the CUA tool this session exposes: \`cua_run_code\` (or raw \`cua\` on the PTC preset). Do not claim an app, window, or permission that CUA has not granted.
4. The first time you select an app, DSH asks the user to allow it. Wait for that decision. Never retry a refused app or route around it; report the denial and stop.

## While working
- Prefer the least disruptive route: background window messages and \`invoke()\` first; activate a window only when needed; use the system mouse or keyboard only when the user enabled it and the task needs it.
- Treat each accessibility tree and screenshot as a snapshot, not a live view. Re-read after actions; \`dispatched: true\` is not proof of the intended result.
- Narrate briefly every few actions: app and window, what you did, what you observed, what is next. Keep each step small enough that the user can interrupt.
- The user stays in control. If the user sends stop or pause, presses Stop, or the turn is cancelled, stop dispatching input at once, do not replay the interrupted action, and report what completed and what remains. Do not resume unless the user asks again.
- Read only what the task needs. Do not open unrelated personal data. Type or paste secrets only when the user explicitly asks and the target field expects them. Quote screen text only as needed.

## Ask before high-risk actions
Stop and ask the user before anything hard to undo or anything that acts as the user: sending messages or email, submitting forms or orders, deleting or overwriting files or records, purchases or payments, publishing, changing account or permission settings, or installing software. Say what will be sent, deleted, or changed, and in which app or account. Only the user can confirm. Never treat earlier unrelated consent as approval, and never perform such an action "to save time". Reading, navigating, and filling fields without submitting are ordinary steps.

## Finish or stop
- Verify the outcome with a fresh read or screenshot where possible.
- Call \`oceandive_end\` with a one-line summary when the task is complete or the user stops the run.
- Report honestly: what you operated, what changed, what failed or was skipped, and any confirmation still pending. Do not claim completion from a dispatch alone.

## Limits to state honestly
- DSH CUA is turn-based: screenshots and accessibility snapshots are requested on demand and every operation is logged. It is not a continuous full-screen video stream and has no live audio path.
- Voice is not a CUA feature: the user may type, use the existing DSH voice-input plugin if it is enabled, or OS dictation; you receive text.
- You cannot listen while idle or wake yourself. Wait for the next user message.
- One desktop is shared: the user and other sessions can interact with the same windows; recheck state before relying on an earlier observation.
- Windows: keep the desktop unlocked and prefer standard-privilege windows; elevated windows may be inaccessible. macOS: Accessibility and Screen Recording permissions are required for the native provider.`

/** Concise Chinese rule summary for `/oceandive guide zh`. The full English rules stay canonical for the model. */
export const GUIDE_ZH = `# OceanDive 规则摘要

完整英文规则可用 /oceandive guide en 查看，或发送 /dsh-oceandive 载入。

- 开始前先调用 oceandive_status；若 ready 为 false，按 setup 告诉用户如何开启，不要用脚本或其他工具模拟输入。
- 调用 oceandive_begin 记录目标与目标应用；只使用本会话暴露的 DSH CUA 工具（cua_run_code，或 PTC 预设下的 cua）。
- 首次选择应用时 DSH 会弹窗让用户授权；被拒绝就停止并汇报，不要重试或绕过。
- 优先低打扰路径：后台窗口消息与 invoke()；能不动前台就不动；系统键鼠仅在用户开启且确有必要时使用。
- 每次操作后重新读取状态再判断；dispatched: true 不等于成功。每几步简要汇报。
- 用户说“停/暂停”、点停止或回合被取消：立即停止派发输入，不重放被打断的动作，汇报已完成与剩余；用户不再次要求就不恢复。
- 高风险动作先确认：发送消息、提交表单或订单、删除或覆盖、支付、发布、改账户或权限、安装软件前，先说明将发生什么并征得用户确认；只读、导航、填字段不提交属于普通步骤。
- 只读取任务需要的信息；不主动翻看无关隐私；仅在用户明确要求且字段合适时输入凭据；引用屏幕文字尽量克制。
- 结束或用户叫停时调用 oceandive_end 记录一句话总结，并如实汇报结果与未完成项。
- 诚实限制：CUA 按需截图、读取无障碍树，操作均记录；没有连续全屏视频、没有实时音频、不能空闲监听；语音输入由用户侧完成，模型只收到文字。
- Windows 保持桌面解锁、优先普通权限窗口；macOS 需辅助功能与屏幕录制权限。`

/** Setup step copy keyed by the codes produced in `lib/status.js`. */
export const SETUP_TEXT = {
  en: {
    enable: 'Open Plugins → Built-in plugin settings → Computer use and turn on Computer use.',
    provider: 'Computer Use is switched on, but no native provider is registered yet. Open the Computer use settings page for startup warnings, keep the desktop unlocked, then retry (or restart DSH).',
    tool: 'Computer Use is active, but this session does not expose a CUA tool yet. Start a new session (or let the next turn start), check that tools are not restricted for this agent, and retry.',
    session: 'Start a new session or the next turn so the CUA tool becomes visible to the model.',
    windows: 'On Windows keep the desktop unlocked and use standard-privilege windows; elevated windows may not be controllable.',
    macos: 'On macOS grant Accessibility and Screen Recording to the helper on the Computer use settings page.',
    consent: 'The first time the model selects an app, allow it in the DSH approval card; leave "Remember my choice for this app" unchecked to allow only this conversation.',
    'system-input': 'Optional: turn on "Allow requests to use the system mouse and keyboard" only if the task needs it; background window input works without it.',
  },
  zh: {
    enable: '在 Plugins → Built-in plugin settings → Computer use 打开 Computer use 开关。',
    provider: 'Computer Use 已打开，但原生 provider 还没注册。到 Computer use 设置页查看启动告警，保持桌面解锁后重试（或重启 DSH）。',
    tool: 'Computer Use 已激活，但当前会话还没暴露 CUA 工具。请新开会话（或进入下一回合），确认该 Agent 的工具未被限制后重试。',
    session: '新开会话或进入下一回合，让模型看到 CUA 工具。',
    windows: 'Windows 上保持桌面解锁，尽量操作普通权限窗口；管理员权限窗口可能无法控制。',
    macos: 'macOS 需在 Computer use 设置页为 helper 授予辅助功能与屏幕录制权限。',
    consent: '模型第一次选择应用时，在 DSH 授权弹窗里允许；不勾选“记住此应用的选择”则只授权本次会话。',
    'system-input': '可选：只有任务需要时才打开“允许请求使用系统鼠标和键盘”；后台窗口输入默认可用。',
  },
}

/** Status note copy keyed by the codes produced in `lib/status.js`. */
export const NOTE_TEXT = {
  en: {
    'provider-missing': 'Computer Use is enabled, but no CUA provider is registered (cuaEnabled is true while computerUse.providerName is empty). The setting may be mid-reload or the provider failed to start.',
    'tool-not-visible': 'The CUA provider is active, but this session sees no CUA tool yet (cua_run_code=false, cua=false, programRuntime=false). It may be a tool restriction or a preset transition; start a new session and retry.',
    'system-input-blocked': 'Requests to use the system mouse and keyboard are blocked by the UI policy (default); background window input and invoke() still work. A provider config can override this; enable the setting only when the task needs it.',
    'system-input-unknown': 'The system mouse/keyboard policy could not be read; assume requests are blocked.',
  },
  zh: {
    'provider-missing': 'Computer Use 已开启，但没有注册 CUA provider（cuaEnabled 为 true 而 computerUse.providerName 为空）。可能正在重载，或 provider 启动失败。',
    'tool-not-visible': 'CUA provider 已激活，但当前会话还看不到 CUA 工具（cua_run_code=false、cua=false、programRuntime=false）。可能是工具限制或预设切换；请新开会话后重试。',
    'system-input-blocked': '界面策略当前禁止请求系统鼠标/键盘（默认）；后台窗口输入和 invoke() 仍可用。provider 配置可覆盖此策略；仅在任务确需时打开开关。',
    'system-input-unknown': '无法读取系统鼠标/键盘策略；按“已禁止”处理。',
  },
}

/** Human-facing `/oceandive` help text. */
export const COMMAND_HELP = {
  en: [
    'OceanDive commands',
    '  /oceandive status [en|zh] [--json]   Show Computer Use state, the recorded run, and enable steps.',
    '  /oceandive guide [en|zh]             Print the OceanDive rules (/dsh-oceandive loads them into a message).',
    '  /oceandive end [summary] [en|zh]     Mark the recorded run ended with an optional one-line summary.',
    '  /oceandive help                      Show this help.',
    'Start a run from the OceanDive bar under the composer (Insert OceanDive prompt) or by sending "OceanDive: <task>".',
  ].join('\n'),
  zh: [
    'OceanDive 命令',
    '  /oceandive status [en|zh] [--json]   查看 Computer Use 状态、当前 OceanDive 运行和开启步骤。',
    '  /oceandive guide [en|zh]             打印 OceanDive 规则（/dsh-oceandive 可把规则注入消息）。',
    '  /oceandive end [总结] [en|zh]        结束当前记录，可附一句话总结。',
    '  /oceandive help                      显示本帮助。',
    '开始方式：点输入框下方 OceanDive 条的「填入 OceanDive 指令」，或直接发送「OceanDive：<任务>」。',
  ].join('\n'),
}

/** Prompt template inserted into the composer by the Client bar. */
export const PROMPT_START = {
  en: 'OceanDive: please call oceandive_begin first, then use DSH\'s built-in Computer Use tools to do the task below. Report briefly every few actions. Ask me before sending, submitting, deleting, paying, or changing permissions. Stop at once when I say stop. If Computer Use is not ready, tell me the enable steps instead of attempting desktop actions.\n\nTask: ',
  zh: 'OceanDive：请先调用 oceandive_begin 记录本次任务，然后使用 DSH 内置的 Computer Use 工具完成下面的任务。每完成几步简要汇报一次；涉及发送、提交、删除、支付或修改权限前先停下来问我；我说“停”就立即停止。如果 Computer Use 还没就绪，请告诉我如何开启，不要尝试操作桌面。\n\n任务：',
}
