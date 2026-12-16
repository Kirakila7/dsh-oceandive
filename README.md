# dsh-oceandive

**A supervised desktop-companion workflow for DeepSeek Harness Computer Use.** OceanDive adds a status bar under the composer, three agent tools, an `/oceandive` command, and a `dsh-oceandive` skill so you can hand DSH a desktop task, watch it work through DSH's built-in Computer Use, and stop it at any time.

This is a **turn-based** workflow inside DSH. It is not a continuous screen-video / live full-duplex audio agent: DSH Computer Use reads screenshots and accessibility trees on demand, and every operation goes through DSH's own per-app consent and logging.

[中文](README.zh.md)

## What it adds

| Surface | What it does |
| --- | --- |
| Composer dock bar | Shows whether Computer Use is on, inserts a ready-to-edit OceanDive prompt into the composer, and stops the running turn. |
| `oceandive_status` | Reports whether Computer Use is ready, which provider is active, and the current run summary. |
| `oceandive_begin` | Records a run goal and returns the OceanDive operating rules to the model. |
| `oceandive_end` | Ends the run with a one-line summary. |
| `/oceandive` | `status`, `guide`, `end`, `help`; optional `en`/`zh` and `--json`. |
| `dsh-oceandive` skill | The same rules, loadable by the model or via `/dsh-oceandive`. |

The rules point the model at DSH's built-in Computer Use: it must work only through the CUA tool exposed in the session, respect per-app consent, ask before sending, deleting, paying or changing permissions, and stop immediately when you stop or interrupt it. The rules are guidance for the model, not a hard security boundary; DSH's CUA permissions and your supervision remain the boundary.

## Requirements

- DeepSeek Harness **0.3.0-rc.2** (the `engines.dsh` range is `^0.3.0-rc.2`). The plugin uses the 0.3.0-rc.2 Host/Client APIs and was tested against that build.
- **Computer Use enabled** in DSH: **Plugins → Built-in plugin settings → Computer use**.
- A platform supported by DSH Computer Use (Windows 11 x64 or macOS 14+). This release was tested on **Windows 11 x64**; macOS was not tested. On Windows, simulated keyboard/mouse input does not support UWP apps; standard Win32 apps work best. Keep the desktop unlocked and prefer standard-privilege windows.
- Optional voice: enable DSH's **Voice input** plugin (or use OS dictation / typing). This plugin does not capture audio itself.

## Install

The package is a DSH bundle: it declares `dsh.bundle` and `dsh.client`, ships prebuilt JavaScript (no build step), and installs from GitHub (or from a release tarball).

### From DSH

1. Open **Plugins → Add plugin**.
2. Enter the GitHub installation spec: `github:Kirakila7/dsh-oceandive` (append `#v0.2.0` to pin the release tag, or a commit SHA for a fixed copy).
3. Enable **OceanDive** if it is not enabled automatically.
4. Open **Plugins → Built-in plugin settings → Computer use** and turn Computer Use on.
5. Start a new session (or the next turn) so the CUA tool becomes visible to the model.

### With the DSH CLI

```sh
dsh plugin --profile desktop add github:Kirakila7/dsh-oceandive
```

Then enable Computer Use and start a new session. If you install from a checkout, `dsh plugin --profile <name> add ./dsh-oceandive` also works.

### Release tarball

Each release attaches `dsh-oceandive-<version>.tgz` for storefronts and offline installs. See the [releases](https://github.com/Kirakila7/dsh-oceandive/releases).

## Use it

1. Turn Computer Use on (see above).
2. Click **Insert OceanDive prompt** under the composer, replace the task placeholder with what you want done, and press **Enter** (or type `OceanDive: <task>` yourself, or use Voice input). The prompt is inserted, never auto-sent.
3. The model calls `oceandive_status`, then `oceandive_begin`, then operates apps only through DSH's CUA tool. The first time it selects an app, DSH asks you to allow it.
4. Watch the run. Use **Stop** (in the bar or the composer), `Esc` twice, or send a message to interrupt. Use `/oceandive status` to see the recorded run; `/oceandive end [summary]` ends it manually.
5. When the task is complete, the model calls `oceandive_end` with a summary.

The bar's Computer Use state comes from DSH's plugin inventory (the `ui-cua` and platform provider rows). It is a display of the switch, not a separate permission system. `oceandive_status` reads the live setting and provider directly.

## What it is not

- **Not a live full-duplex audio-video copilot**: there is no continuous desktop video stream, no live audio-token input, no full-duplex "listen while acting" loop, and no always-on listening. Voice, if enabled, is DSH dictation → text.
- **Not a CUA replacement**: it does not implement its own clicks, screenshots, app consent, or logs. It calls DSH's CUA tools and reads the official `cua/operation-submit` event to count operations.
- **Not a model loop**: it does not call an LLM itself or change the agent loop. DSH's normal turn/tool loop drives everything.
- **Not a background daemon**: there is no capture process, overlay window, or always-on recorder.

## Safety and privacy

- No network requests, telemetry, or data collection. No separate credentials, config, or storage.
- It does not read or write your DSH profile files, session log, or CUA consent records. It registers tools, a command, a skill, and a Client slot; it listens read-only to `cua/operation-submit` and `agent/disposed`.
- DSH's Computer Use remains in charge of app consent, background vs. foreground operation, system input policy, and operation logging. This plugin never enables system input or bypasses a denial.
- The model is instructed to ask before high-risk actions and to stop when you interrupt. Those are prompt/skill rules; only DSH's permission system and your review are enforcement.

## Limitations

- Tested with DSH **0.3.0-rc.2** on Windows 11 x64. macOS DSH CUA exists but was not tested with this plugin; APIs may change in later DSH releases (the bundle declares `engines.dsh`).
- The CUA tool is visible to the model only after Computer Use is on and, depending on the preset, in a new session or the next turn.
- Windows: simulated keyboard/mouse input does not support UWP apps. Elevated windows may be inaccessible. Keep the desktop unlocked.
- System mouse/keyboard input is blocked by the DSH UI policy unless you allow it in Computer Use settings; background window input and `invoke`/`setValue` work without it.
- Run state is in-memory on the Host: `oceandive_begin`/`oceandive_end` counts survive only until the Agent or Host restarts (the tool calls themselves remain in the session log). `/oceandive end` can close a run manually.
- `oceandive_end` does not stop a running turn; use Stop, `Esc` twice, or send a message. The panel Stop calls the session's cancel; it does not rewind CUA's own consent records.
- `/oceandive` is a normal DSH command, so it appends the command lifecycle events DSH records for commands.
- The bar infers the Computer Use switch from plugin-inventory row phases; during reloads it can briefly show "starting"/"off"; `oceandive_status` and the Computer Use settings page are authoritative.
- The rules are not a hard guard: the model may still misjudge a task. Keep high-risk actions under your review.
- No `Config` form: language, copy, and timeouts are constants. There is no `/oceandive` customization yet.

## Verification

- `node --test` → **46/46 tests** pass: Host status/run/command/tools, Client module registration and component logic, manifest/locale/icon/detail checks, and regressions for reading the real `ui-cua.enabled` setting.
- Real smoke on DSH 0.3.0-rc.2 / Windows 11 (verified prior to the `dsh-oceandive` rename): installed link bundle; Host tools/skill and composer-dock entry registered; status tool → READY after enabling Computer Use; begin → real CUA on a classic Win32 app (accessibility tree read, `setValue` write, fresh-read verification, clear, minimize) → end; 23 CUA operations counted; no files changed. Notepad was skipped because it is a UWP app on this Windows build.
- Not yet exercised: the `/oceandive` command in the composer, clicking the panel's Stop button, the high-risk confirmation flow, voice-input integration, Plugin Manager detail/icon rendering, and a restart. See [VERIFICATION.md](VERIFICATION.md).

## Development

```sh
node --test test/*.test.mjs
node --check index.js client.js
```

No build step and no runtime dependencies. `index.js` is the Host plugin, `client.js` is the Client lazy module, `lib/` holds the shared Host logic, and `docs/` holds the plugin-manager detail document and its one feature image.

## License

[MIT](LICENSE)
