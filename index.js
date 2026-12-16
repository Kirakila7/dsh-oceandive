/**
 * OceanDive — Host half.
 *
 * Registers, with no hard dependencies so the plugin still activates when a
 * service is absent:
 * - tools: oceandive_status, oceandive_begin, oceandive_end (ctx.tools);
 * - command: /oceandive (ctx.commands);
 * - skill: dsh-oceandive (ctx.skills);
 * - read-only CUA observation: cua/operation-submit and agent/disposed.
 *
 * It does not install or wrap CUA, alter authorization/logging, write the
 * Session log with a custom event type, read or write profile files, or add a
 * Remote namespace. Client behavior lives in client.js.
 */

import { SKILL_DESCRIPTION, SKILL_WHEN_TO_USE, RULES_EN } from './lib/policy.js'
import { buildCommand } from './lib/command.js'
import { RunStore } from './lib/runs.js'
import { COMMAND_NAME, PLUGIN_ID, SKILL_NAME } from './lib/constants.js'
import { buildTools } from './lib/tools.js'

export const name = PLUGIN_ID

/** Skill definition registered at runtime; `source: 'runtime'` is required for dsh-skill loading. */
const SKILL = {
  name: SKILL_NAME,
  description: SKILL_DESCRIPTION,
  whenToUse: SKILL_WHEN_TO_USE,
  content: RULES_EN,
  source: 'runtime',
  resourceBase: { kind: 'opaque', description: 'No bundled resource files; the skill is self-contained rules text.' },
  invocation: { modelInvocable: true, userInvocable: true },
}

/** Report an optional registration failure without taking the plugin down. */
function warn(ctx, label, error) {
  try {
    ctx.logger?.warn?.(`${PLUGIN_ID}: ${label} registration failed: ${error instanceof Error ? error.message : String(error)}`)
  } catch {
    // Logging must never break activation.
  }
}

/**
 * Activate the Host half.
 * @param {object} ctx - Cordis Host plugin context.
 */
export function apply(ctx) {
  const runs = new RunStore()

  // Observe official CUA operation announcements for the active run's counters.
  // This is read-only observation: it never grants consent, replays input, or
  // changes CUA's own authorization and logging.
  ctx.on('cua/operation-submit', (event) => {
    try {
      runs.observeOperation(event)
    } catch {
      // A malformed event must not affect the operation's own settlement.
    }
  })
  ctx.on('agent/disposed', (payload) => {
    try {
      const id = payload?.agent?.id
      if (typeof id === 'string') runs.forget(id)
    } catch {
      // Ignore malformed disposal payloads.
    }
  })

  ctx.inject(['tools'], (scope) => {
    for (const tool of buildTools({ ctx, runs })) {
      try {
        scope.tools.register(tool)
      } catch (error) {
        warn(ctx, `tool ${tool.name}`, error)
      }
    }
  })

  ctx.inject(['commands'], (scope) => {
    try {
      scope.commands.register(buildCommand({ ctx, runs }))
    } catch (error) {
      warn(ctx, `command /${COMMAND_NAME}`, error)
    }
  })

  ctx.inject(['skills'], (scope) => {
    try {
      scope.skills.register(SKILL)
    } catch (error) {
      warn(ctx, `skill ${SKILL_NAME}`, error)
    }
  })
}
