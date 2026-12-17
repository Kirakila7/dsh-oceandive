/**
 * Shared identities for the OceanDive bundle.
 *
 * Kept dependency-free: the bundle must not import DSH packages (only Node
 * built-ins or its own files).
 */

/** Package name; must match `package.json` `name` and the Client module id. */
export const PACKAGE_NAME = 'dsh-oceandive'

/** Plugin row id inserted by `cordis.patch.yml`. */
export const PLUGIN_ID = 'oceandive'

/** Version reported in tool output; keep in sync with package.json. */
export const VERSION = '1.0.1'

/** Status payload discriminator shared with external integrations. */
export const MODE = 'oceandive'

/** Client locale dictionary namespace. */
export const LOCALE_NS = 'oceandive'

/** Client slot the OceanDive bar registers into. */
export const COMPOSER_DOCK_SLOT = 'conversation.composer.dock'

/** Client registration id inside the slot. */
export const CLIENT_ENTRY_ID = 'oceandive'

/** Runtime skill name; deliberately differs from the `/oceandive` command name. */
export const SKILL_NAME = 'dsh-oceandive'

/** Host command name (without slash). */
export const COMMAND_NAME = 'oceandive'

/** Tool names registered on `ctx.tools`. */
export const TOOL_STATUS = 'oceandive_status'
export const TOOL_BEGIN = 'oceandive_begin'
export const TOOL_END = 'oceandive_end'

/** DSH package names inspected for Computer Use state. */
export const CUA_CORE_PACKAGE = '@deepseek-ai/dsh-cua'
export const CUA_PROVIDER_PACKAGES = ['@deepseek-ai/dsh-cua-windows', '@deepseek-ai/dsh-cua-macos']
