# Verification

Date: 2026-12-17 (Asia/Shanghai). Environments verified:
- **macOS 27.2.1 (Apple Silicon arm64)**: Apple Swift 6.3.3 (`swiftc`), Node.js v26.7.0.
- **Windows 11 x64 (DSH `0.3.0-rc.2`)**: real DSH Computer Use smoke (verified prior to the `v1.0.0` Antigravity + Live extension).

## Automated Tests

```sh
npm test
node --check index.js client.js bin/oceandive.js mcp/server.js live/engine.js live/studio.js live/gemini-live.js live/desktop-bridge.js live/subscriptions.js
```

8 test suites cover:

| File | Coverage |
| --- | --- |
| `test/host-core.test.mjs` | DSH `RunStore`, `computeStatus`, `readCuaEnabled` (`settings.describe()` regression), `/oceandive` command, JSON Schema subset. |
| `test/host-plugin.test.mjs` | DSH `apply` registration (3 tools, `/oceandive`, `dsh-oceandive` skill), CUA operation counting, validation. |
| `test/client.test.mjs` | DSH Web Client module registration, EN/ZH dictionary completeness, theme-token & DOM isolation checks. |
| `test/client-render.test.mjs` | DSH `OceanDiveBar` component state, prompt insert, Stop cancel, subagent guard, Chinese locale. |
| `test/manifest.test.mjs` | `package.json`, `cordis.patch.yml`, locale/detail/SVG checks, `files` completeness, zero personal path/secret leaks. |
| `test/live-engine.test.mjs` | Semantic action/draw grammar, 1ms EN/ZH fast-path, hard local Safety Gate, Gemini Live setup (`contextWindowCompression` + `sessionResumption` + frame throttling), 4 modes, mouse-move pause, Studio HTTP server, 1-click Antigravity enablement. |
| `test/mcp-server.test.mjs` | Zero-dependency stdio MCP 2025-03-26 JSON-RPC 2.0 server (`initialize`, `tools/list`, `tools/call`, newline & `Content-Length` framing, non-bypassable Safety Gate). |
| `test/antigravity-plugin.test.mjs` | Antigravity `plugin.json` strict field schema, `${PLUGIN_ROOT}` / `${PLUGIN_DATA}` in `mcp_config.json`, `skills/oceandive/SKILL.md`, `rules/AGENTS.md`, macOS Swift & Windows PowerShell helpers, installers. |

## Native macOS Swift Verification

Compiled `macos/OceanDiveHelper.swift` cleanly with Apple Swift 6.3.3 (`swiftc -O`) and executed `oceandive-helper doctor` live on Apple Silicon macOS:
- Reported `platform: "darwin"`, real `osVersion`, Retina display bounds & scale factor, live `frontmostApp`, and live `AXIsProcessTrusted()` / `CGPreflightScreenCaptureAccess()` status.

## Not Yet Live-Exercised in CI

- Live end-to-end Windows PowerShell HUD & UIA clicks on a physical Windows desktop (syntax and bridge routing are unit-tested; DSH CUA on Windows 11 was live-verified).
- Live Gemini Live WebSocket audio round-trip with a paid `GEMINI_API_KEY` (WebSocket protocol, setup payload, compression, resumption, and frame throttling are unit-tested with a fake WebSocket).
