/**
 * Shared identities for the Skydive-lite bundle.
 *
 * Kept dependency-free: the bundle must not import DSH packages (only Node
 * built-ins or its own files).
 */

/** Package name; must match `package.json` `name` and the Client module id. */
export const PACKAGE_NAME = 'dsh-skydive-lite'

/** Plugin row id inserted by `cordis.patch.yml`. */
export const PLUGIN_ID = 'skydive-lite'

/** Version reported in tool output; keep in sync with package.json. */
export const VERSION = '0.1.0'

/** Status payload discriminator shared with external integrations. */
export const MODE = 'skydive-lite'

/** Client locale dictionary namespace. */
export const LOCALE_NS = 'skydive'

/** Client slot the Skydive-lite bar registers into. */
export const COMPOSER_DOCK_SLOT = 'conversation.composer.dock'

/** Client registration id inside the slot. */
export const CLIENT_ENTRY_ID = 'skydive-lite'

/** Runtime skill name; deliberately differs from the `/skydive` command name. */
export const SKILL_NAME = 'skydive-lite'

/** Host command name (without slash). */
export const COMMAND_NAME = 'skydive'

/** Tool names registered on `ctx.tools`. */
export const TOOL_STATUS = 'skydive_status'
export const TOOL_BEGIN = 'skydive_begin'
export const TOOL_END = 'skydive_end'

/** DSH package names inspected for Computer Use state. */
export const CUA_CORE_PACKAGE = '@deepseek-ai/dsh-cua'
export const CUA_PROVIDER_PACKAGES = ['@deepseek-ai/dsh-cua-windows', '@deepseek-ai/dsh-cua-macos']
