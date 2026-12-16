# Verification

Date: 2026-12-15 (Asia/Shanghai; renamed to `dsh-oceandive` on 2026-12-16). Environment: Windows 11 x64; DeepSeek Harness `0.3.0-rc.2`; model route `deepseek-flash` (DeepSeek-V4.1-Flash-1214); bundled Node v24.22.3.

This record covers the bundle published as `dsh-oceandive`. The package was developed and tested against DSH 0.3.0-rc.2; later DSH releases may change the Host/Client APIs it uses.

## Tests

```sh
node --test test/*.test.mjs
node --check index.js client.js
```

- **46/46 tests pass** (in sandboxed test environments, `node --test --test-isolation=none` can be used if a pipe/spawn restriction applies; CI runs `node --test test/*.test.mjs`).
- 17 JavaScript files pass `node --check`; JSON (3) and SVG (2) checks pass; the manifest test checks every shipped file is covered by `files`, the icon/feature SVG constraints, the locale/detail documents, and that no template or unrelated content leaked into the bundle.

Coverage:

| File | What it covers |
| --- | --- |
| `test/host-core.test.mjs` | `RunStore`; `computeStatus`; `readCuaEnabled` (settings/config/legacy paths); tool renderers; `/oceandive` parsing and rendering; policy copy; enforced JSON Schema subset. |
| `test/host-plugin.test.mjs` | `apply` registration of 3 tools, `/oceandive`, and the skill; readiness behavior; begin/end and CUA operation counting; bad arguments; missing-service tolerance. |
| `test/client.test.mjs` | Client module registration, locale dictionary completeness, Computer Use state mapping, theme-token/slot/DOM side-channel checks. |
| `test/client-render.test.mjs` | Component logic with a minimal hooks runtime: states, prompt insertion, Stop, subagent skip, Chinese locale. This is a logic smoke test, not a browser render. |
| `test/manifest.test.mjs` | Package exports and metadata, bundle patch, locale/detail/artwork constraints, `files` coverage, no leaked template/personal content. |

## Real install and smoke

Run on DSH 0.3.0-rc.2 (Windows 11 x64, prior to the `0.2.0` package rename to `dsh-oceandive`; runtime behavior and DSH API integration are unchanged):

- The bundle was installed into a desktop profile from the local directory with the DSH plugin manager; `application: applied`, no warnings. The profile listed the package in its bundle list.
- The Host tools (`*_status`, `*_begin`, `*_end`) and runtime skill appeared in the session. The Client registered its entry in `conversation.composer.dock` (slot occupant active, order 20).
- Computer Use was switched on in DSH settings; the CUA provider registered (`dsh-cua`) and the status tool reported READY with `cua_run_code` reachable.
- **Real CUA smoke** (classic Win32 app, not a UWP app):
  - `cua.getCapabilities()` reported `windows`, accessibility + screen recording available, `systemInput:false`, `keyboard:['window']`, `sessionLocked:false`.
  - Selected a running classic Win32 app and restored its hidden window in the background (`foregroundChanged:false`).
  - Read its accessibility tree; wrote a harmless test marker into an editable text field with `setValue`; verified the value and window title with a fresh tree read; cleared it; verified again; minimized the window to its original hidden state.
  - `begin` → `end` recorded **23** `cua/operation-submit` operations across the two runs (including discovery calls). No files were modified, no Enter was pressed, and system mouse/keyboard input was not used.
  - Notepad was skipped: on this Windows build it is a UWP app, and Windows simulated keyboard/mouse input does not support UWP apps.
- **Defect found and fixed during the real install**: an earlier build read the Computer Use switch through `ctx.get('cuaEnabled')`. With Computer Use off, that value is still `true` while the row is loaded; the real switch is in `settings.describe()`'s `ui-cua.value.enabled`. The plugin now reads settings first and keeps the old path as a fallback. Two regression tests were added. Re-verified: off → "Computer Use: off"; on → READY.

## Not verified

- `/oceandive` in the composer's `/` menu (the command parser/renderers are unit-tested; the live menu was not exercised).
- Clicking the bar's **Stop** button and the resulting turn cancellation; high-risk confirmation flow; voice-input integration.
- Plugin Manager rendered detail page/icon and locale switching in the real UI.
- Restart behavior after a DSH restart.
- macOS: the plugin was not tested on macOS (DSH CUA has a macOS provider, but it was not available in the test environment).
- Long runs, multiple apps, failure recovery, and prompt-injection/safety evaluation.

No paid model API was called for this verification. The plugin itself makes no network requests.
