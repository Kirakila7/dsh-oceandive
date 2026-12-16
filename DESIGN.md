# Design

`dsh-oceandive` is a DSH bundle that adds a supervised desktop *workflow* on top of DSH's existing Computer Use. It deliberately does not implement another computer-use engine. The design goal is to make a watched, interruptible desktop run feel like a first-class DSH mode while keeping DSH's own CUA consent, logging, and session model as the boundary.

## Architecture

```
┌──────────────────────────── DSH Web Client ────────────────────────────┐
│ conversation.composer.dock (session scope)                              │
│   └─ OceanDiveBar (client.js, lazy module dsh-oceandive)                │
│        ├─ read: plugin inventory rows (Computer Use switch/provider)     │
│        ├─ insert prompt: inputActions.setDraft / captureInsertion+insertText │
│        ├─ stop: session cancel (useAccess('session/cancel'))            │
│        └─ copy: ctx.locale (en/zh); styles: --dsw-alias-* tokens        │
└────────────────────────────────┬────────────────────────────────────────┘
                                 │ standard Client services/Remotes only
┌────────────────────────────────▼────────────────────────────────────────┐
│ DSH Host                                                                │
│  dsh-oceandive (index.js + lib/)                                        │
│   ├─ tools: oceandive_status / oceandive_begin / oceandive_end          │
│   ├─ command: /oceandive [status|guide|end|help] [en|zh] [--json]       │
│   ├─ skill: dsh-oceandive                                               │
│   ├─ read-only listeners: cua/operation-submit, agent/disposed          │
│   └─ RunStore: Map<sessionId, run> (in-memory only)                     │
│                                                                         │
│  DSH built-in (not this plugin):                                        │
│   ├─ @deepseek-ai/dsh-cua / dsh-computer-use / platform CUA provider   │
│   ├─ per-app consent, approvals, system-input policy, operation logs    │
│   └─ Session log / CUA tool calls and results                           │
└─────────────────────────────────────────────────────────────────────────┘
```

One run flows like this:

1. The user clicks **Insert OceanDive prompt**, adds a task, and presses Enter. Nothing is sent automatically.
2. The model calls `oceandive_status`. If Computer Use is not ready, the tool returns setup steps and tells the model not to operate the desktop.
3. `oceandive_begin` stores the goal/target in Host memory and returns the operating rules. The tool result is durable in the session log.
4. The model uses only the CUA tool exposed in the session (`cua_run_code`, or raw `cua` when the model's preset exposes it). DSH's CUA provider handles app selection, per-app consent, input routing, and logging.
5. The plugin counts operations by listening to `cua/operation-submit`. It never submits, approves, or replays a CUA operation.
6. The user can stop via the bar, the composer, Esc twice, or a message. Cancelling the turn is DSH's job; the plugin's Stop button calls the session cancel after a permission check.
7. `oceandive_end` records a one-line summary.

## Modules

| File | Responsibility | Constraints |
| --- | --- | --- |
| `index.js` | Host entry; optional `ctx.inject` registration for tools, `/oceandive`, and the skill; read-only `ctx.on` listeners; creates `RunStore`. | No hard service dependencies; a missing service does not prevent other registrations. No custom event types, no session-log writes. |
| `lib/constants.js` | Package/plugin/slot/skill/command/tool names and version. | Mirrors `package.json`, `cordis.patch.yml`, and `client.js`; tests enforce them. |
| `lib/policy.js` | Rule text, localized copy, prompt templates, setup/notes text. | Shared by the skill, tools, and command; tests check key rules and copy completeness. |
| `lib/status.js` | `computeStatus` and `readCuaEnabled`. | Reads live DSH 0.3.0-rc.2 services; never mutates them. See below for the switch read. |
| `lib/runs.js` | Per-session in-memory run record and CUA operation counters. | Cleared on `agent/disposed`; not persisted; not a security boundary. |
| `lib/schemas.js` | Tool parameter and output schemas. | Stays within the JSON Schema subset enforced by DSH tool outputs. |
| `lib/tools.js` | `oceandive_status`, `oceandive_begin`, `oceandive_end`. | Hand-written validation and explicit status results; no hidden desktop action. |
| `lib/command.js` | `/oceandive` parsing and localized rendering. | Shares `computeStatus` and `RunStore` with the tools. |
| `client.js` | Lazy Client module: composer-dock bar and panel. | Registers through real slots; only theme tokens; no DOM outside the component; no DSH Client package imports. |

The plugin is **zero-dependency**: it imports no `@deepseek-ai/*` packages at runtime and has no build step. That keeps local and GitHub installs free of build-approval prompts. The cost is that raw tool definitions need their own argument validation and output-schema care instead of using `defineTool`.

## Key decisions

### Turn-based by design

DSH's agent loop is turn/tool based. A continuous audio-visual loop would need a different runtime, a continuous capture client, and a streaming model input path. This plugin does not try to fake that. It makes the **turn-based** Computer Use workflow legible and supervised:

- a visible run lifecycle (`begin`/`end`), and
- a shared set of rules that tells the model to narrate, stay within CUA, ask before high-risk actions, and stop on interruption.

The rules are prompt text and tool descriptions, not enforcement. DSH CUA still enforces per-app consent and its own operation policy.

### CUA stays the only hand

The Host registers no computer-control implementation. It does not inject input, take screenshots, or manage app consent. It reads the `cua/operation-submit` event to count what the official CUA path already submitted. That event reports submission to the native helper, not successful completion; the plugin labels its count accordingly.

### Reading the Computer Use switch correctly

The switch lives in the `ui-cua` row's Config. Reading it from a Host plugin in DSH 0.3.0-rc.2 has a subtlety:

- `@deepseek-ai/dsh-cua` calls `ctx.reflect.provide('cuaEnabled', true, () => config.enabled.get())`. Cordis' third argument is an availability predicate for dependents. `ctx.get('cuaEnabled')` returns the provided value `true` whenever the row is loaded, not the switch value.
- In the tested Host composition, `ctx.get('config')` was not visible to this plugin; declaring `inject: ['config']` did not make it appear.
- `ctx.get('settings').describe()` returns the active plugin descriptors and their live values. The `ui-cua` entry's `value.enabled` is the real switch.

`readCuaEnabled()` therefore reads `settings.describe()` first, then tries `config.resolveConfigByPackage('@deepseek-ai/dsh-cua')`, then falls back to `cuaEnabled` only when neither service exists (minimal test contexts). The real-install regression is covered by tests. If a future DSH build moves the switch or changes `settings.describe()`'s shape, this is the first thing to re-check.

### Client state is read-only

The bar reads `pluginInventory/list` through an official Client Remote and maps `ui-cua` + platform provider row phases to on/off/starting/error/unknown. It does not poll and does not write a session event. The prompt insertion uses the composer's standard draft/insertion actions and never submits. The Stop button checks `useAccess('session/cancel')` and calls the session cancel facade, falling back to the remote cancel where needed.

`oceandive_status` reads the live setting/provider and the current run. The bar and the Host tool can differ briefly during reloads; the tool is authoritative.

### Fail-open registrations, fail-honest status

Tool, command, and skill registrations are optional: each uses `ctx.inject` and a registration failure only logs a warning. Activation does not fail because a profile lacks one registry. In exchange, status must be honest: when Computer Use is off, `oceandive_status` says so, gives the exact settings path, and tells the model not to operate the desktop.

### No Config

The bundle has no `Config` schema. Language, copy, timeouts, and paths are constants. This keeps installation and upgrades simple; a settings surface can be added later through the documented configuration path if there is demand.

## Session and lifecycle constraints

- The session log is the source of truth for the agent. This plugin does not append custom event types and does not derive state by scanning the log.
- Run records are an in-memory cache keyed by session id. They are cleared when the agent is disposed or the Host reloads. `/oceandive end` can close a run manually.
- Stop is a user-only operation: the bar requires the session-cancel access; there is no model tool that cancels a turn. `oceandive_end` does not stop the turn.
- CUA consent, approvals, and operation logs are owned by DSH CUA; the plugin never approves or bypasses them.
- Uninstalling the bundle removes the bar, tools, command, and skill on the next profile recomposition. CUA consent records remain DSH's.

## Limitations

- Tested with DSH 0.3.0-rc.2 on Windows 11 x64 only; macOS CUA is untested with this plugin.
- No continuous screen video, live audio tokens, full-duplex overlap, or idle listening.
- The status/run model is turn-scoped; while a tool call or model step is running, the plugin only observes and counts.
- The rules are soft guidance; the model can still misjudge a task or act too fast. High-risk actions need user review.
- Windows UWP apps are not supported by simulated keyboard/mouse input; elevated windows may be inaccessible.
- `/oceandive` and `/dsh-oceandive` are DSH commands/skills and follow DSH's command logging and skill-injection rules.
- No icon raster or screenshots are declared for storefronts; the plugin-manager detail uses a single self-contained SVG feature image.

## Future work

- Optional prebuilt signed macOS `.dmg` and Windows `.exe` tray launchers wrapping `oceandive studio` and `oceandive enable`.
- Additional end-to-end verification across macOS Accessibility grants, Windows UIA real apps, and multi-display setups.
- Optional pluggable local grounding workers for canvas-only apps with sparse Accessibility trees.

## v1.0.0 Dual-Host & Gemini Live Extension

In `v1.0.0`, `dsh-oceandive` expanded from a DSH-only turn-based companion into a dual-host bundle while keeping 100% backward compatibility with the DSH `0.3.0-rc.2` Host/Client contract:

- **Gemini Live Engine (`live/gemini-live.js`, `live/engine.js`, `live/protocol.js`, `live/safety.js`)**: Native Node.js WebSocket client implementing `BidiGenerateContent` (16 kHz PCM audio, ≤1 FPS change-gated screen stream, `contextWindowCompression`, `sessionResumption`, barge-in, 1ms EN/ZH local fast-path, and a non-bypassable local `SafetyGate`).
- **Native macOS & Windows Helpers (`macos/OceanDiveHelper.swift`, `windows/OceanDiveHelper.ps1`, `live/desktop-bridge.js`)**: Zero external dependencies; capture-excluded floating HUD (`sharingType = .none` / `WDA_EXCLUDEFROMCAPTURE`), semantic Accessibility/UIA resolution with automatic password redaction, physical mouse-move pause, and double-`Esc` emergency stop.
- **Zero-Key Subscription Reuse & Antigravity Native Plugin (`live/subscriptions.js`, `plugin.json`, `mcp_config.json`, `mcp/server.js`, `skills/oceandive/SKILL.md`, `rules/AGENTS.md`)**: Auto-discovered by Antigravity Desktop (`~/.gemini/config/plugins/oceandive`) and installable in DSH Desktop so users reuse their existing desktop subscriptions without separate API keys.

## Verification

See [VERIFICATION.md](VERIFICATION.md) for the test inventory, the real DSH 0.3.0-rc.2 install/smoke evidence, and the list of what remains unverified.
