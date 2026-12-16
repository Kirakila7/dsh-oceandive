---
name: oceandive
description: >-
  Open-source Skydive alternative for macOS and Windows with real-time Gemini
  Live voice-and-screen control, zero-key subscription reuse inside Antigravity
  Desktop and DSH Desktop, capture-excluded floating HUD, Guide annotations,
  and a hard local safety gate. Use when the user asks to watch their screen,
  control desktop apps by voice or semantic commands, draw on-screen Guide
  annotations, run a dry-run desktop walkthrough, or diagnose macOS/Windows
  desktop automation readiness through OceanDive.
---

# OceanDive Live — Open-Source Skydive Alternative for macOS & Windows

OceanDive delivers a supervised, real-time voice-and-screen desktop companion on **macOS** and **Windows**, built to work **out of the box with zero API keys** by reusing your existing **Antigravity Desktop** or **DeepSeek Harness (DSH) Desktop** subscription—and optionally connecting directly to **Gemini Live** (`gemini-2.5-flash-native-audio-latest` / `gemini-4-live`) for full-duplex speech-to-speech + 1 FPS screen streaming.

## Key Capabilities

- **Zero-Key Subscription Reuse**:
  - Inside **Antigravity Desktop**: OceanDive runs as a native Antigravity plugin (`plugin.json` + stdio MCP), so your signed-in Antigravity Gemini model drives desktop inspection, Guide annotations, and semantic actions directly—no separate `GEMINI_API_KEY` required.
  - Inside **DSH Desktop**: OceanDive runs as a native DSH bundle using DSH's own model subscription and built-in Computer Use.
- **Native macOS & Windows Companions (Zero npm dependencies)**:
  - **macOS (`macos/OceanDiveHelper.swift`)**: Auto-compiles with Apple's built-in `swiftc`; provides `AXUIElement` semantic resolution, `CGEvent` control, `sharingType = .none` capture-excluded floating HUD + click-through Guide drawings, physical mouse-move pause, and double-`Esc` emergency stop.
  - **Windows (`windows/OceanDiveHelper.ps1`)**: Zero-compile PowerShell + .NET UI Automation (`System.Windows.Automation`), Win32 input, `WDA_EXCLUDEFROMCAPTURE` floating HUD, mouse-move pause, and double-`Esc` stop.
- **Full-Duplex Gemini Live Mode**: Bidirectional WebSocket (`BidiGenerateContent`) with 16 kHz PCM mic audio, 24 kHz native voice playback, instant barge-in, ≤1 FPS change-gated screen streaming, `contextWindowCompression` (past 2-min A/V cap), and `sessionResumption` (past 10-min/120s socket cap).
- **1ms Instant Local Commands (EN & ZH)**: `scroll down` / `往下滚`, `next tab` / `下一个标签`, `open Safari` / `打开 Safari`, `stop` / `停` execute locally without a model round-trip.
- **Hard Local Safety Gate**: Destructive UI targets (`send`, `delete`, `pay`, `submit`, `publish`, passwords, dangerous shell strings) pause locally behind a desktop `Confirm / Cancel` prompt that neither the LLM nor MCP callers can bypass.
- **4 Modes**: `dry-run` (highlight without clicking), `guide` (on-screen circles/arrows/steps only), `drive` (real actions + safety gate), and `demo` (zero-key showcase).

## Standard Agent Workflow

### 1. Check Host & Subscription Readiness First

Call `oceandive_doctor` (or run `npx -y github:Kirakila7/dsh-oceandive doctor --json` if MCP is not wired yet):

- Confirm OS (`darwin` or `win32`), Accessibility / UI Automation, Screen Capture, and detected zero-key hosts (`antigravity`, `dsh`).
- On macOS, if permissions are missing, guide the user to:
  - **System Settings → Privacy & Security → Accessibility**
  - **System Settings → Privacy & Security → Screen Recording**
- If no `GEMINI_API_KEY` is set, remind the user they can continue using **Antigravity / DSH subscription reuse** via MCP tools or try **Demo mode** (`mode: "demo"`) immediately.

### 2. Start Live Companion or Guide Session

Call `oceandive_live_start`:
- Default to `mode: "dry-run"` or `mode: "guide"` until the user explicitly requests live clicks (`mode: "drive"`).
- Pass `openStudio: true` to open the local bilingual **OceanDive Live Studio** (`127.0.0.1`) with 1-click Antigravity/DSH enablement, voice orb, screen preview, and safety gate card.

### 3. Inspect, Annotate, or Act Semantically

- Inspect active app: `oceandive_screen_inspect` or `oceandive_find` (`target: "Search"`). Password fields (`AXSecureTextField` / UIA `IsPassword`) are automatically redacted.
- Point without clicking (**Guide mode**): `oceandive_draw`
  - `step 1 @"Compose" "Click here to draft"`
  - `circle @"Search" 30`
  - `arrow 140 120 @"Send"`
  - `answer "Here is where the setting lives."`
- Act semantically (**Dry-run / Drive mode**): `oceandive_act`
  - `open "Safari"` (or `open "notepad"`)
  - `click @"Address and Search"`
  - `type "github.com"`
  - `press enter`

### 4. Stop Cleanly

- Call `oceandive_live_stop` when done.
- The user can physically **move the mouse** to pause or press **`Esc` twice** at any moment for instant stop.

## One-Click C-End Setup

```sh
# macOS (one-line install + auto-enable Antigravity / DSH subscription reuse)
curl -fsSL https://raw.githubusercontent.com/Kirakila7/dsh-oceandive/main/scripts/install.sh | sh
```

```powershell
# Windows PowerShell (one-line install + auto-enable Antigravity / DSH subscription reuse)
irm https://raw.githubusercontent.com/Kirakila7/dsh-oceandive/main/scripts/install.ps1 | iex
```
