# Changelog

## 0.1.0 — 2026-12-16

Initial public release.

- Composer dock bar: Computer Use state, insert Skydive prompt, Stop.
- Host tools: `skydive_status`, `skydive_begin`, `skydive_end`.
- `/skydive` command and `skydive-lite` skill.
- Read-only CUA operation counting via `cua/operation-submit`.
- English and Chinese UI and plugin-manager metadata.
- Fixed: read the real `ui-cua.enabled` setting through `settings.describe()` rather than `ctx.get('cuaEnabled')` (the latter is a `reflect.provide` value and stays `true` while the row is loaded).
- Tests: 46 passing; real DSH 0.3.0-rc.2 / Windows 11 install and CUA smoke documented in `VERIFICATION.md`.
