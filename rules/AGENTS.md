# OceanDive Desktop Safety Guardrails

- Always call `oceandive_doctor` before attempting desktop inspection or control so OS permissions (macOS Accessibility / Screen Recording, or Windows UI Automation) and the active mode are verified first.
- Never guess raw pixel coordinates when a UI element has a visible label. Prefer semantic targets (`click @"Search button"`) or `oceandive_find` refs (`@t1`) resolved through macOS Accessibility or Windows UI Automation.
- Start new desktop sessions in `dry-run` or `guide` mode unless the user explicitly asks to switch to `drive` mode for live clicks and typing.
- Respect OceanDive's hard local Safety Gate. Never attempt to circumvent a local confirmation prompt, retry a denied action, or inject shell workarounds for actions blocked by the gate.
- Never read, print, or store passwords or credentials from secure fields (`AXSecureTextField` / UIA `IsPassword` are redacted automatically).
- Stop immediately when OceanDive reports `paused`, `user_interrupt` (the user moved the mouse), or `emergency_stop` (double-`Esc` or Stop button). Report what completed and wait for the user to resume.
