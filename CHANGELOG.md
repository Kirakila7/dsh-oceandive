# Changelog

## 1.0.0 — 2026-12-17

Major dual-host commercial upgrade: full **OceanDive Live** experience for **macOS & Windows**, native **Antigravity Desktop Plugin** + **DSH Desktop Bundle** with **1-click zero-key subscription reuse**, and native **Gemini Live** multimodal voice + screen streaming.

- **Gemini Live Engine (`live/gemini-live.js`, `live/engine.js`)**: Bidirectional WebSocket (`gemini-2.5-flash-native-audio-latest` / `gemini-4-live`), 16 kHz PCM mic audio + 24 kHz native voice playback, barge-in interruption, ≤1 FPS change-gated video streaming, `contextWindowCompression` (past 2-min A/V cap), and `sessionResumption` (past 10-min/120s cap).
- **Native macOS & Windows Companions (`macos/OceanDiveHelper.swift`, `windows/OceanDiveHelper.ps1`)**: Zero external deps; capture-excluded floating HUD (`sharingType = .none` on macOS, `WDA_EXCLUDEFROMCAPTURE` on Windows), click-through Guide annotations, semantic Accessibility / UI Automation lookup with automatic password redaction, physical mouse-move pause, and double-`Esc` emergency stop.
- **Hard Local Safety Gate (`live/safety.js`)**: Blocks dangerous shell strings and pauses destructive/credential actions behind a local `Confirm / Cancel` prompt that neither Gemini Live nor MCP callers can bypass.
- **Zero-Key Subscription Reuse & C-End Installers (`live/subscriptions.js`, `bin/oceandive.js`, `scripts/install.sh`, `scripts/install.ps1`)**: 1-click `oceandive enable antigravity|dsh|all` + bilingual **OceanDive Live Studio** (`live/studio.js`, `live/studio-ui.html`) with Zero-Key Demo mode and 1ms EN/ZH local fast-path commands.
- **Antigravity Native Plugin + Stdio MCP (`plugin.json`, `mcp_config.json`, `mcp/server.js`, `skills/oceandive/SKILL.md`, `rules/AGENTS.md`, `assets/logo.svg`)**: 10 MCP tools over zero-dependency JSON-RPC 2.0 stdio.
- **100% DSH `0.3.0-rc.2` Compatibility**: All original DSH Host tools, `/oceandive` command, skill, and Client composer dock bar remain intact with all 46 original tests passing.

## 0.2.0 — 2026-12-16

Renamed the bundle to `dsh-oceandive` (`OceanDive`) with updated identifiers and original OceanDive wave-and-cursor SVG artwork.

## 0.1.0 — 2026-12-16

Initial public release for DeepSeek Harness `0.3.0-rc.2`.
