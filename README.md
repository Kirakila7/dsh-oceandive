<p align="center">
  <img src="assets/oceandive-demo.gif" alt="OceanDive Live Demo — Guide mode click-through HUD annotations, 1ms local fast-path, 1-click Antigravity & DSH subscription reuse (0 API key), and hard local Safety Gate" width="880">
</p>

<p align="center">
  <sub>Live capture on macOS 27.2.1 (<code>AX:✓ · Screen:✓</code>): Guide mode click-through annotations (0 clicks) → 1ms local fast-path &amp; 1-click Antigravity / DSH zero-key subscription reuse → Hard local Safety Gate blocking <code>click @"Send Email"</code> until local confirmation.</sub>
</p>

<h1 align="center">OceanDive (dsh-oceandive)</h1>

<p align="center">
  <strong>Open-source alternative to OpenAI Skydive for macOS &amp; Windows.</strong><br>
  Talk or type — watch AI annotate or operate your desktop with a capture-excluded floating HUD, hard local safety gate, and <strong>zero-API-key subscription reuse</strong> in <strong>Antigravity Desktop</strong> and <strong>DeepSeek Harness (DSH)</strong> — or stream native full-duplex voice + video with <strong>Gemini Live</strong>.
</p>

<p align="center">
  <a href="README.zh.md"><strong>简体中文文档</strong></a> ·
  <a href="#quick-start-60-seconds">Quick Start</a> ·
  <a href="#oceandive-vs-openai-skydive-and-open-source-alternatives">Compare vs Skydive</a> ·
  <a href="#how-it-works">How It Works</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="https://github.com/Kirakila7/dsh-oceandive/releases">Releases</a>
</p>

<p align="center">
  <img alt="Platforms: macOS & Windows" src="https://img.shields.io/badge/platform-macOS%2014%2B%20%7C%20Windows%2010%2F11-0B182C?style=flat-square">
  <img alt="Antigravity + DSH Plugin" src="https://img.shields.io/badge/hosts-Antigravity%20%7C%20DSH%20%7C%20MCP-4864DC?style=flat-square">
  <img alt="Gemini Live Native Multimodal" src="https://img.shields.io/badge/live-Gemini%20Live%20WebSocket-51CFDB?style=flat-square">
  <img alt="Zero npm Dependencies" src="https://img.shields.io/badge/dependencies-0%20npm%20deps-2E9B6B?style=flat-square">
  <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-334F78?style=flat-square">
</p>

---

> **TL;DR (What is OceanDive?)**  
> **OceanDive** is a free, MIT-licensed desktop AI companion for **macOS and Windows** with **zero npm dependencies**. Unlike macOS-only proprietary desktop agents, OceanDive lets you **reuse your existing Antigravity Desktop or DSH Desktop subscription with no separate API key**, or connect directly to **Gemini Live** (`gemini-2.5-flash-native-audio-latest` / `gemini-4-live`) for real-time speech-to-speech + 1 FPS screen streaming. Every risky action is paused locally by a hard desktop confirmation gate, moving your mouse immediately pauses the AI, and pressing `Esc` twice stops everything.

---

## Quick Start (60 Seconds)

### Option 1 — One-Line C-End Install (macOS & Windows · Auto-Enables Zero-Key Subscription Reuse)

**macOS (Apple Silicon & Intel, macOS 14+)**
```sh
curl -fsSL https://raw.githubusercontent.com/Kirakila7/dsh-oceandive/main/scripts/install.sh | sh
```

**Windows 10 / 11 (PowerShell — zero compilation required)**
```powershell
irm https://raw.githubusercontent.com/Kirakila7/dsh-oceandive/main/scripts/install.ps1 | iex
```

What the 1-line installer automatically does for you:
1. Installs OceanDive locally (zero `npm install` dependencies).
2. Auto-enables **Antigravity Desktop** (`~/.gemini/config/plugins/oceandive`) and **DSH Desktop** so you reuse your existing subscription with **no API key**.
3. On macOS, precompiles the zero-dependency native Swift HUD & Accessibility helper (`swiftc`); on Windows, uses built-in .NET UI Automation + Win32 HUD immediately.

### Option 2 — Try Zero-Key Interactive Demo Right Now (No Account, No API Key)

```sh
npx -y github:Kirakila7/dsh-oceandive demo
```

Opens **OceanDive Live Studio** (`http://127.0.0.1:4920`) + the native capture-excluded floating HUD so you can test on-screen Guide annotations, Dry-run highlights, 1ms local commands, and the hard local Safety Gate without touching a real app or entering any key.

### Option 3 — Install Directly Inside Antigravity Desktop or DSH Desktop

- **Antigravity Desktop (Reuse Antigravity Gemini Subscription — 0 API Key)**:
  1. Run `oceandive enable antigravity` (or clone into `~/.gemini/config/plugins/oceandive/`).
  2. Open **Customizations → Plugins → OceanDive Live** — auto-discovered immediately with no restart.
  3. Ask Antigravity: *"Check OceanDive doctor and guide me through my current screen without clicking."*
- **DeepSeek Harness / DSH Desktop (Reuse DSH Subscription + Built-in Computer Use — 0 API Key)**:
  1. Open **Plugins → Add plugin** and enter `github:Kirakila7/dsh-oceandive` (or run `dsh plugin --profile desktop add github:Kirakila7/dsh-oceandive`).
  2. Turn on **Plugins → Built-in plugin settings → Computer use**.
  3. Click **Insert OceanDive prompt** in the composer dock bar (or use `/oceandive status`).
- **Claude Code / Codex / Cursor (Stdio MCP)**:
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

## OceanDive vs. OpenAI Skydive and Open-Source Alternatives

| Feature | **OceanDive v1.0** | **OpenAI Skydive** | **Freefall** | **Opensky** |
| --- | --- | --- | --- | --- |
| **Operating Systems** | **macOS 14+ & Windows 10/11** (native helpers) + Linux Studio | macOS 26+ only | macOS 14+ (Win/Linux preview) | macOS, Windows, Linux |
| **Reuse Existing Subscriptions (0 API Key)** | **Yes** — Antigravity Desktop & DSH Desktop 1-click plugin + MCP | ChatGPT Pro / Business Premium only | Codex CLI / API keys | Codex / API keys / Ollama |
| **Full-Duplex Gemini Live (Voice + Screen)** | **Yes** — Native WebSocket (`gemini-2.5-flash-native-audio-latest` / `gemini-4-live`, compression + resumption) | Proprietary GPT-6.1 Terra | Yes (preview) | Yes |
| **Install Footprint** | **0 npm deps** (Node 22+ + built-in Swift / PowerShell) | ChatGPT Desktop app | Python venv + Swift app | Electron desktop app |
| **On-Screen Guide Mode (Annotate Without Clicking)** | **Yes** — click-through, capture-excluded circles, arrows, steps, labels | Yes | Yes | Labels |
| **Semantic Element Targeting** | **macOS AXUIElement + Windows UI Automation** (passwords auto-redacted) | Vision stream | AX tree + grounding | Vision / commands |
| **Hard Local Safety Gate** | **Yes** — local Confirm/Cancel HUD + mouse-move pause + double-`Esc` stop | Countdown pause + mouse priority | Hard local gate + double-`Esc` | Approval gate |
| **Built-in Agent Host Plugins** | **Native Antigravity Plugin + Native DSH Bundle + Stdio MCP** | None | MCP server | Standalone app |
| **License** | **MIT** | Proprietary | MIT | MIT |

---

## Four Modes Designed for Real Everyday Use

1. **Dry-run (Default Safe Mode)**: Highlights exactly where OceanDive *would* click on your screen with glowing circles and labels — never injects mouse or keyboard input.
2. **Guide Mode**: Explains by voice/caption and draws click-through circles, arrows, and numbered step badges directly over your desktop. Never clicks.
3. **Drive Mode**: Executes semantic actions (`click @"Search"`, `type "hello"`, `press cmd+t`, `open "Safari"`) through macOS Accessibility / Windows UI Automation while keeping the hard local Safety Gate active.
4. **Demo Mode**: Zero-key, zero-account interactive walkthrough for trying the HUD, Studio, and safety controls in 10 seconds.

---

## How It Works

OceanDive combines five engineering patterns proven by top open-source desktop agents with native dual-host packaging:

1. **Native Multimodal Gemini Live WebSocket (`live/gemini-live.js`)**:
   - Streams 16 kHz PCM microphone audio and ≤1 FPS change-gated JPEG screen frames (`MEDIA_RESOLUTION_LOW`) over `BidiGenerateContent`.
   - Enables **`contextWindowCompression` (`slidingWindow`)** to move past the 2-minute combined audio+video cap and **`sessionResumption`** to survive the 10-minute WebSocket / 120-second idle close seamlessly.
   - Plays 24 kHz native voice replies with instant barge-in cancellation when you interrupt.
2. **Never Guesses Raw Pixel Coordinates**:
   - The realtime model emits semantic targets (`click @"Compose"`, `draw circle @"Search" 30`).
   - Native OS resolvers (**macOS `AXUIElement`** in Swift and **Windows UI Automation** in PowerShell/.NET) map labels to exact bounds in milliseconds while automatically redacting password fields (`AXSecureTextField` / `IsPassword`).
3. **1ms Local Fast-Path (English & Chinese)**:
   - Routine commands (`scroll down` / `往下滚`, `next tab` / `下一个标签`, `zoom in` / `放大`, `open Safari` / `打开 备忘录`, `stop` / `停`) execute locally in ~1 ms without a cloud round-trip.
4. **Capture-Excluded Floating HUD + Hard Local Safety Gate**:
   - Floating HUD pill and annotation canvas use `sharingType = .none` (macOS) and `WDA_EXCLUDEFROMCAPTURE` (Windows 10/11), so OceanDive's own overlays never appear in screenshots.
   - Destructive UI targets (`send`, `submit`, `delete`, `pay`, `publish`, `password`, dangerous shell strings like `rm -rf` / `sudo`) are blocked or paused locally behind a desktop `Confirm / Cancel` prompt that neither Gemini Live nor MCP callers can bypass.
   - Physically moving your mouse pauses execution; pressing **`Esc` twice** halts everything immediately.
5. **Dual-Host Native Bundles (DSH + Antigravity + Stdio MCP)**:
   - **Antigravity Plugin**: `plugin.json` + `mcp_config.json` (`${PLUGIN_ROOT}` / `${PLUGIN_DATA}`) + `skills/oceandive/SKILL.md` + `rules/AGENTS.md` + `assets/logo.svg`.
   - **DSH Bundle (`^0.3.0-rc.2`)**: `cordis.patch.yml`, `index.js` (`oceandive_status`, `oceandive_begin`, `oceandive_end`, `/oceandive`, `dsh-oceandive` skill), and `client.js` (composer dock bar).

---

## FAQ

### Can I use an OpenAI Skydive alternative on Windows?
Yes. While OpenAI Skydive launched as macOS-only, **OceanDive** supports both **macOS 14+** (native Swift helper) and **Windows 10/11** (zero-compile native PowerShell + .NET UI Automation + `WDA_EXCLUDEFROMCAPTURE` HUD).

### Can I use OceanDive without paying for a separate API key?
Yes. Install OceanDive into **Antigravity Desktop** (`oceandive enable antigravity`) or **DSH Desktop** (`oceandive enable dsh`) to reuse your existing desktop subscription with zero API key. You can also run **Demo mode** (`oceandive demo`) or 1ms local commands with no account at all. Adding `GEMINI_API_KEY` is only needed if you want direct full-duplex Gemini Live speech-to-speech + 1 FPS video streaming in Studio.

### How does OceanDive protect me from accidental clicks, messages, or deletions?
OceanDive enforces three independent local layers:
1. Default `dry-run` / `guide` modes never click.
2. A **hard local Safety Gate** intercepts destructive actions (`send`, `delete`, `pay`, `submit`, password fields, dangerous shell strings) and pauses until you click **Confirm** locally on the HUD or Studio.
3. Moving your physical mouse immediately pauses the AI, and pressing `Esc` twice stops all activity.

### Does OceanDive send telemetry or route through a third-party proxy?
No. Zero telemetry, zero analytics, localhost server binds strictly to `127.0.0.1`, and Gemini Live connects directly from your machine to Google's official WebSocket endpoint (or stays inside your local Antigravity / DSH host).

---

## Safety, Privacy & Limitations

- **Zero telemetry**: No tracking, no cloud relay, no hidden background daemon when closed.
- **macOS permissions**: Real desktop inspection and clicking on macOS require granting **Accessibility** and **Screen Recording** in System Settings (`oceandive doctor` tells you the exact status).
- **Windows UWP / elevated windows**: On Windows, elevated Administrator windows require matching privilege; DSH's built-in Computer Use also skips UWP apps for simulated input.
- **DSH mode vs. Live Studio mode**: Inside DSH's composer dock (`index.js` + `client.js`), OceanDive operates as a supervised turn-based Computer Use workflow (`^0.3.0-rc.2`). Full-duplex continuous audio + 1 FPS video streaming runs through **OceanDive Live Studio + native HUD** (`oceandive studio` or Antigravity MCP `oceandive_live_start`).

---

## Verification

- Automated test suite: `npm test` runs **8 test suites** covering:
  - DSH Host tools, `/oceandive` command, `ui-cua.enabled` regression, Client dock bar logic, and DSH bundle manifest rules (46 tests).
  - Gemini Live setup/compression/resumption/barge-in/tool-calling, 1ms EN/ZH fast-path, hard local Safety Gate, 4 operating modes, mouse-move interrupt, and double-`Esc` kill switch.
  - Zero-dependency stdio MCP 2025-03-26 JSON-RPC server (`initialize`, `tools/list`, `tools/call`, non-bypassable Safety Gate).
  - Antigravity plugin manifest (`plugin.json`, `mcp_config.json`, `skills/oceandive/SKILL.md`, `rules/AGENTS.md`, `assets/logo.svg`), Windows helper syntax checks, and live macOS Apple Swift (`swiftc`) compilation + `doctor` execution.
- See [VERIFICATION.md](VERIFICATION.md) and [DESIGN.md](DESIGN.md) for complete evidence.

## Development

```sh
npm test
node --check index.js client.js bin/oceandive.js mcp/server.js live/engine.js live/studio.js
```

## License

[MIT](LICENSE)
