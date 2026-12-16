# Changelog

## 0.2.0 — 2026-12-16

Renamed the bundle to `dsh-oceandive` (`OceanDive`) so its name clearly reflects its supervised, turn-based DSH Computer Use workflow.

- Package, repository, and Client module ID: `dsh-oceandive`.
- Plugin ID, mode discriminator, locale namespace, and composer-dock entry ID: `oceandive`.
- Host tools: `oceandive_status`, `oceandive_begin`, `oceandive_end`.
- Command & runtime skill: `/oceandive` and `dsh-oceandive`.
- Updated original OceanDive wave-and-cursor SVG icon and feature preview.

## 0.1.0 — 2026-12-16

Initial public release.

- Composer dock bar: Computer Use state, insert start prompt, Stop.
- Host status, begin, and end tools, slash command, and runtime skill.
- Read-only CUA operation counting via `cua/operation-submit`.
- English and Chinese UI and plugin-manager metadata.
- Fixed: read the real `ui-cua.enabled` setting through `settings.describe()` rather than `ctx.get('cuaEnabled')` (the latter is a `reflect.provide` value and stays `true` while the row is loaded).
- Tests: 46 passing; real DSH 0.3.0-rc.2 / Windows 11 install and CUA smoke documented in `VERIFICATION.md`.
