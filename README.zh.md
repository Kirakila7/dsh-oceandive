# dsh-oceandive

**给 DeepSeek Harness（DSH）Computer Use 打造的可监督桌面副驾工作流。** OceanDive 在输入框下方加一条状态栏、三个模型工具、`/oceandive` 命令和一个 `dsh-oceandive` skill：把桌面任务交给 DSH，你在旁边看着它通过 DSH 内置 Computer Use 操作，随时可以叫停。

这是一个 **回合制** 的 DSH 工作流，不是连续屏幕视频/实时音频的全双工桌面副驾：DSH Computer Use 按需读取截图与无障碍树，每个操作都走 DSH 自己的按 App 同意与日志。

[English](README.md)

## 它增加了什么

| 表面 | 作用 |
| --- | --- |
| 输入框下方状态栏 | 显示 Computer Use 是否开启；把可编辑的 OceanDive 指令填入输入框；停止当前回合。 |
| `oceandive_status` | 报告 Computer Use 是否就绪、当前 provider、本次运行摘要。 |
| `oceandive_begin` | 记录运行目标，并把 OceanDive 操作规则返回给模型。 |
| `oceandive_end` | 用一句话结束本次运行。 |
| `/oceandive` | `status`、`guide`、`end`、`help`；可选 `en`/`zh` 与 `--json`。 |
| `dsh-oceandive` skill | 同一份规则，模型可加载，也可用 `/dsh-oceandive` 注入。 |

规则要求模型：只通过当前会话暴露的 CUA 工具操作、尊重按 App 同意、发送/删除/支付/改权限前先询问、用户打断或停止时立刻停手。这些是给模型的规则，不是硬安全边界；边界仍是 DSH CUA 权限与你自己的监督。

## 要求

- DeepSeek Harness **0.3.0-rc.2**（`engines.dsh` 为 `^0.3.0-rc.2`）。本插件使用 0.3.0-rc.2 的 Host/Client API，并在该版本上测试。
- 已开启 **Computer Use**：**Plugins → Built-in plugin settings → Computer use**。
- 平台由 DSH Computer Use 支持（Windows 11 x64 或 macOS 14+）。本版本只在 **Windows 11 x64** 上实测；macOS 未测试。Windows 上模拟键鼠不支持 UWP 应用；标准 Win32 应用最稳。保持桌面解锁，优先标准权限窗口。
- 可选语音：开启 DSH 的 **Voice input** 插件（或用系统听写/打字）。本插件自身不采集音频。

## 安装

这是一个 DSH 组合包（bundle）：声明了 `dsh.bundle` 与 `dsh.client`，直接分发预构建 JavaScript（无构建步骤），可从 GitHub 或 Release tarball 安装。

### 在 DSH 里安装

1. 打开 **Plugins → Add plugin**。
2. 输入 GitHub 安装规格：`github:Kirakila7/dsh-oceandive`（追加 `#v0.2.0` 可钉住 release tag，或写 commit SHA 固定版本）。
3. 若未自动启用，启用 **OceanDive**。
4. 打开 **Plugins → Built-in plugin settings → Computer use** 并开启。
5. 新开一个会话（或等下一回合），让 CUA 工具进入模型可见工具集。

### 使用 DSH CLI

```sh
dsh plugin --profile desktop add github:Kirakila7/dsh-oceandive
```

然后开启 Computer Use 并新开会话。本地 checkout 也可以用 `dsh plugin --profile <name> add ./dsh-oceandive`。

### Release tarball

每个 release 附带 `dsh-oceandive-<version>.tgz`，供商店展示和离线安装。见 [releases](https://github.com/Kirakila7/dsh-oceandive/releases)。

## 使用

1. 开启 Computer Use（见上）。
2. 点输入框下方的 **填入 OceanDive 指令**，把占位任务换成你要做的事，按 **Enter**（也可以自己输入 `OceanDive：<任务>`，或用 Voice input）。指令只会插入输入框，不会自动发送。
3. 模型先调 `oceandive_status`，再调 `oceandive_begin`，之后只通过 DSH 的 CUA 工具操作。第一次选择应用时，DSH 会请你授权。
4. 看着它做。用状态栏/输入框的 **停止**、双 `Esc` 或发消息打断；`/oceandive status` 查看当前运行，`/oceandive end [总结]` 手动结束。
5. 完成时模型调 `oceandive_end` 记录总结。

状态栏里的 Computer Use 状态来自 DSH 的插件清单（`ui-cua` 与平台 provider 行），只是开关展示，不是另一套权限系统。`oceandive_status` 则直接读取实时设置与 provider。

## 它不是什么

- **不是实时全双工音视频副驾**：没有连续桌面视频、没有实时音频 token 输入、没有「边听边做」的全双工循环、没有空闲监听。即使开启语音，也是 DSH 听写 → 文本。
- **不替代 CUA**：不实现自己的点击、截图、按 App 同意或日志；只调用 DSH 的 CUA 工具，并只读监听官方 `cua/operation-submit` 事件来计数。
- **不是模型循环**：不自己调 LLM、不改 agent loop；由 DSH 正常回合/工具循环驱动。
- **不是后台常驻程序**：没有采集进程、overlay 窗口或始终运行的录制器。

## 安全与隐私

- 不发起网络请求、不做遥测、不采集数据；没有独立凭据、配置或存储。
- 不读写你的 DSH profile 文件、session log 或 CUA 同意记录。它注册工具、命令、skill 与 Client slot；只读监听 `cua/operation-submit` 与 `agent/disposed`。
- 按 App 同意、后台/前台、系统键鼠策略、操作日志仍由 DSH Computer Use 负责；本插件不会开启系统键鼠，也不会绕过拒绝。
- 模型被要求在高风险动作前询问、在用户打断时停手。这些是 prompt/skill 规则；真正的执行边界仍是 DSH 权限系统与你的检查。

## 限制

- 只在 DSH **0.3.0-rc.2** + Windows 11 x64 上测试。macOS 的 DSH CUA 存在但本插件未在 macOS 上测试；后续 DSH 版本可能改变 API（bundle 已声明 `engines.dsh`）。
- Computer Use 开启后，CUA 工具才可能进入模型工具集；部分 preset 需要新会话或下一回合才出现。
- Windows：模拟键鼠不支持 UWP 应用；提权窗口可能无法操作；保持桌面解锁。
- 系统鼠标/键盘默认被 DSH UI 策略阻止；后台窗口输入与 `invoke`/`setValue` 不需要系统键鼠。
- 运行记录保存在 Host 内存：`oceandive_begin`/`oceandive_end` 的计数只持续到 Agent 或 Host 重启（工具调用本身仍在 session log 中）。可用 `/oceandive end` 手动收尾。
- `oceandive_end` 不会停止正在跑的回合；请用停止/双 Esc/发消息。状态栏的停止按钮调用会话取消，不会回滚 CUA 自己的同意记录。
- `/oceandive` 是普通 DSH 命令，因此会写入 DSH 命令机制固有的命令生命周期事件。
- 状态栏用插件清单行阶段推断 Computer Use 开关；重载期间可能短暂显示「启动中/未开启」；以 `oceandive_status` 与 Computer Use 设置页为准。
- 规则不是硬性护栏：模型仍可能误判任务；高风险动作请保持人工确认。
- 没有 `Config` 表单：语言、文案、超时目前是常量，`/oceandive` 暂不可配置。

## 验证

- `node --test` → **46/46 测试通过**：Host 状态/运行/命令/工具、Client 注册与组件逻辑、manifest/locale/icon/detail 检查，以及读取真实 `ui-cua.enabled` 设置的回归。
- 在 DSH 0.3.0-rc.2 / Windows 11 上实机验证（在重命名为 `dsh-oceandive` 之前完成）：安装 link bundle；Host 工具/skill 与 composer dock 状态条注册；开启 Computer Use 后状态工具 → READY；begin → 在经典 Win32 应用上真实 CUA（读无障碍树、`setValue` 写入、重新读取验证、清空、最小化）→ end；计数 23 次 CUA 操作；未改文件。Notepad 因本机 Windows 上是 UWP 应用而跳过。
- 尚未实际验证：输入框里的 `/oceandive` 命令、点面板「停止」取消回合、高风险确认流程、语音输入联动、Plugin Manager 详情/图标渲染、重启恢复。详见 [VERIFICATION.md](VERIFICATION.md)。

## 开发

```sh
node --test test/*.test.mjs
node --check index.js client.js
```

无构建步骤、无运行时依赖。`index.js` 是 Host 插件，`client.js` 是 Client 懒加载模块，`lib/` 是 Host 纯逻辑，`docs/` 是插件管理器详情文档与一张特性图。

## 许可证

[MIT](LICENSE)
