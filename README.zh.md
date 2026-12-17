<p align="center">
  <img src="assets/oceandive-demo.gif" alt="OceanDive Live 实录演示 — Guide 点击穿透标注、1ms 本地快路径、一键复用 Antigravity & DSH 订阅额度（免 API Key）与本地硬安全闸门拦截" width="880">
</p>

<p align="center">
  <sub>macOS 27.2.1 实录（<code>AX:✓ · Screen:✓</code>）：Guide 模式点击穿透画圈标注（0 误触）→ 1ms 本地快路径与 Antigravity / DSH 免 Key 一键订阅复用 → 本地硬安全闸门强制拦截高风险 <code>click @"Send Email"</code>。</sub>
</p>

<h1 align="center">OceanDive (dsh-oceandive)</h1>

<p align="center">
  <strong>支持 macOS 与 Windows 的开源 OpenAI Skydive 替代方案。</strong><br>
  动口或打字，AI 实时看屏标注或接管桌面。支持在 <strong>Antigravity 桌面版</strong> 与 <strong>DeepSeek Harness（DSH）桌面版</strong> 一键启用并<strong>直接复用现有订阅额度（免 API Key）</strong>，也可直连 <strong>Gemini Live</strong> 开启原生全双工语音 + 实时看屏。
</p>

<p align="center">
  <a href="README.md"><strong>English README</strong></a> ·
  <a href="#60-秒快速上手">60 秒上手</a> ·
  <a href="#与-openai-skydive-及开源方案对比">横评对比</a> ·
  <a href="#核心原理">核心原理</a> ·
  <a href="#常见问题-faq">FAQ</a> ·
  <a href="https://github.com/Kirakila7/dsh-oceandive/releases">版本下载</a>
</p>

<p align="center">
  <img alt="双平台支持" src="https://img.shields.io/badge/平台-macOS%2014%2B%20%7C%20Windows%2010%2F11-0B182C?style=flat-square">
  <img alt="双端插件" src="https://img.shields.io/badge/生态-Antigravity%20%7C%20DSH%20%7C%20MCP-4864DC?style=flat-square">
  <img alt="Gemini Live" src="https://img.shields.io/badge/实时多模态-Gemini%20Live%20WebSocket-51CFDB?style=flat-square">
  <img alt="零依赖" src="https://img.shields.io/badge/依赖-0%20npm%20外部依赖-2E9B6B?style=flat-square">
  <img alt="MIT 协议" src="https://img.shields.io/badge/协议-MIT-334F78?style=flat-square">
</p>

---

> **一句话了解 OceanDive**  
> **OceanDive** 是一款面向 C 端与开发者的免费开源桌面 AI 副驾（MIT 协议、零 npm 依赖），原生适配 **macOS 14+** 与 **Windows 10/11**。你可以一键启用到 **Antigravity 桌面版** 或 **DSH 桌面版**，**零 API Key 复用现有订阅额度**；也可以直连 **Gemini Live**（`gemini-2.5-flash-native-audio-latest` / `gemini-4-live`）体验实时语音 + 1 FPS 看屏操作。所有高风险操作由本地硬闸门弹窗拦截，动一下鼠标立即暂停，连按两下 `Esc` 毫秒级急停。

---

## 60 秒快速上手

### 方式一：一行命令安装（macOS & Windows · 自动开启免 Key 订阅复用）

**macOS（Apple Silicon / Intel，macOS 14+）**
```sh
curl -fsSL https://raw.githubusercontent.com/Kirakila7/dsh-oceandive/main/scripts/install.sh | sh
```

**Windows 10 / 11（PowerShell，无需编译环境）**
```powershell
irm https://raw.githubusercontent.com/Kirakila7/dsh-oceandive/main/scripts/install.ps1 | iex
```

脚本会自动完成三件事：
1. 本地部署 OceanDive（0 第三方 npm 依赖）。
2. 一键写入 **Antigravity 桌面版**（`~/.gemini/config/plugins/oceandive`）与 **DSH 桌面版** 配置，直接复用你的现有订阅，**无需额外买 API Key**。
3. macOS 自动用系统自带 `swiftc` 编译原生不入镜悬浮 HUD 与无障碍树助手；Windows 直接启用内置 .NET UI Automation + Win32 悬浮条。

### 方式二：零账号、零 API Key 立即体验（10 秒演练）

```sh
npx -y github:Kirakila7/dsh-oceandive demo
```

自动打开中英双语 **OceanDive Live Studio**（`http://127.0.0.1:4920`）并弹出不入镜原生悬浮 HUD，零风险体验屏幕画圈/箭头标注、演练高亮、1ms 本地快捷指令与安全确认弹窗。

### 方式三：在桌面端直接一键启用

- **Antigravity 桌面版（复用 Antigravity 订阅 · 免 API Key）**：
  1. 运行 `oceandive enable antigravity`（或在 Studio 面板点「一键启用 Antigravity 桌面版」）。
  2. 在 Antigravity 打开 **Customizations → Plugins → OceanDive Live**（自动发现，无需重启）。
  3. 直接对它说：「用 OceanDive 检查权限，然后用讲解模式在屏幕上一步步标出来，先别点。」
- **DeepSeek Harness / DSH 桌面版（复用 DSH 订阅 + 内置 Computer Use · 免 API Key）**：
  1. 在 **Plugins → Add plugin** 输入 `github:Kirakila7/dsh-oceandive`（或运行 `dsh plugin --profile desktop add github:Kirakila7/dsh-oceandive`）。
  2. 打开 **Plugins → Built-in plugin settings → Computer use**。
  3. 点击聊天框下方的 **填入 OceanDive 指令**，或发 `/oceandive status`。
- **Claude Code / Codex / Cursor（标准 stdio MCP）**：
  ```json
  {
    "mcpServers": {
      "oceandive": {
        "command": "npx",
        "args": ["-y", "github:Kirakila7/dsh-oceandive", "mcp"]
      }
    }
  }
  ```

---

## 与 OpenAI Skydive 及开源方案对比

| 维度 | **OceanDive v1.0** | **OpenAI Skydive** | **Freefall** | **Opensky** |
| --- | --- | --- | --- | --- |
| **系统支持** | **macOS 14+ & Windows 10/11 原生适配** + Linux Studio | 仅 macOS 26+ | macOS 14+（Win/Linux 预览） | macOS / Windows / Linux |
| **免 API Key 复用订阅** | **支持** — Antigravity 桌面版 & DSH 桌面版一键启用 | 仅 ChatGPT Pro / Business | Codex CLI / API Key | Codex / API Key / Ollama |
| **Gemini Live 全双工音视频** | **支持** — 原生 WebSocket（含长会话压缩 + 断线续传 + 实时打断） | 闭源 GPT-6.1 Terra | 支持（预览） | 支持 |
| **安装体积与依赖** | **0 npm 依赖**（Node 22+ + 系统自带 Swift / PowerShell） | ChatGPT 桌面端 | Python 环境 + Swift App | Electron 桌面端 |
| **讲解模式（只标注不点击）** | **支持** — 不入镜、点击穿透画圈/箭头/步骤编号 | 支持 | 支持 | 标签 |
| **语义精准定位** | **macOS AXUIElement + Windows UI Automation**（密码框自动脱敏） | 视觉流 | AX 树 + 视觉定位 | 视觉/指令 |
| **本地硬安全闸门** | **支持** — 本地确认弹窗 + 物理动鼠标暂停 + 双击 `Esc` 急停 | 倒计时 + 鼠标优先 | 本地拦截 + 双击 `Esc` | 审批确认 |
| **原生 Agent 插件生态** | **Antigravity 插件 + DSH 组合包 + stdio MCP** | 无 | MCP | 独立 App |
| **开源协议** | **MIT** | 闭源商业 | MIT | MIT |

---

## 四种面向 C 端的安心模式

1. **Dry-run 演练模式（默认）**：只在屏幕上高亮「它准备点哪里」，绝不发出真实鼠标/键盘点击。
2. **Guide 讲解模式**：语音 + 文字说明，并用点击穿透的画圈、箭头和步骤卡指给你看，永不点击。
3. **Drive 控制模式**：通过 macOS 无障碍树 / Windows UIA 精准执行语义操作，高风险动作仍由本地硬安全闸门拦截。
4. **Demo 零密钥模式**：无需账号、无需 Key，10 秒完整体验悬浮 HUD、标注与安全确认流。

---

## 核心原理

1. **Gemini Live 原生双向 WebSocket（`live/gemini-live.js`）**：16 kHz PCM 实时语音输入 + ≤1 FPS 帧差过滤截屏（`MEDIA_RESOLUTION_LOW`，静止画面不发省额度）+ 24 kHz 语音实时播报与插嘴打断（barge-in）；开启 `contextWindowCompression` 突破 2 分钟音视频上限、开启 `sessionResumption` 自动无感续传突破 10 分钟断连。
2. **绝不让语音模型瞎猜像素坐标**：模型只发语义指令（如 `click @"发送"`、`draw circle @"搜索框" 30`），由本地 **macOS Swift AXUIElement** 或 **Windows UI Automation** 毫秒级解析精准坐标，并自动脱敏 `AXSecureTextField` / `IsPassword` 密码框。
3. **中英 1ms 本地快路径**：`往下滚`、`下一个标签`、`放大`、`打开 Safari`、`停` 等高频指令本地 1ms 零延迟直出，不耗 Token。
4. **不入镜悬浮 HUD + 本地硬安全闸门**：macOS 使用 `sharingType = .none`、Windows 使用 `WDA_EXCLUDEFROMCAPTURE`，悬浮条与画框绝不进入截屏；发送/删除/支付/密码/危险命令（如 `rm -rf`、`sudo`）强制本地弹窗确认，LLM 与 MCP 均无法绕过。

---

## 常见问题 (FAQ)

### Windows 用户可以用吗？
可以！OpenAI Skydive 目前仅限 macOS 26+，而 **OceanDive** 同时提供 **macOS 原生 Swift 助手** 与 **Windows 10/11 免编译原生 UI Automation + Win32 HUD 助手**。

### 不买 API Key 能直接用吗？
可以！在 **Antigravity 桌面版** 或 **DSH 桌面版** 中一键启用 OceanDive，即可直接复用你的桌面端订阅额度，无需单独申请 `GEMINI_API_KEY`；不登录任何账号也可以跑 `oceandive demo` 和 1ms 本地快捷指令。只有需要独立 Studio 里的全双工语音对话时才可选填 `GEMINI_API_KEY`。

### 安全吗？会不会乱发消息、乱删文件或偷看密码？
三重本地物理防线：① 默认演练/讲解模式不点击；② 本地代码硬拦截高风险按钮、密码框与危险命令，必须你亲手点「确认」才会执行；③ 动一下物理鼠标立即暂停，连按两下 `Esc` 立即急停。密码框内容在系统层自动脱敏，绝不上传。

---

## 限制与隐私

- **零遥测**：不收集使用数据、无第三方中转服务器，本地 Studio 仅监听 `127.0.0.1`。
- **macOS 权限**：真实读屏与点击需要在「系统设置 → 隐私与安全性」授予 **辅助功能** 和 **屏幕录制** 权限（运行 `oceandive doctor` 一键查看）。
- **Windows 权限**：管理员提权窗口需要同权限运行；DSH 内置 Computer Use 模式下不支持 Windows UWP 应用模拟键鼠。
- **DSH 面板与 Live 引擎分工**：在 DSH 输入框下方的状态条仍遵循 DSH `0.3.0-rc.2` 回合制 Computer Use 协议；全双工连续语音与实时看屏流通过 **OceanDive Live Studio + 原生 HUD** 或 Antigravity MCP 工具启动。

---

## 验证

- 运行 `npm test` 自动执行 **8 套测试**，覆盖 DSH 组合包（46 项原有测试全通过）、Gemini Live 长会话/压缩/续传/打断/工具循环、1ms 中英快路径、本地硬安全闸门、stdio MCP 2025-03-26 协议、Antigravity 插件清单规范，以及 macOS Swift 实机编译与 `doctor` 验证。详见 [VERIFICATION.md](VERIFICATION.md) 与 [DESIGN.md](DESIGN.md)。

## 许可证

[MIT](LICENSE)
