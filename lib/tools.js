/**
 * Model-facing OceanDive tools: `oceandive_status`, `oceandive_begin`, `oceandive_end`.
 *
 * Registered as plain `ToolDefinition` objects (no imports from `@deepseek-ai/dsh-tools`,
 * whose `defineTool` helper is unavailable to a zero-dependency local bundle):
 * `parameters` is a model-facing JSON Schema, `output.schema` uses the enforced
 * subset, and `execute(args, exec)` returns the declared JSON value. Arguments
 * are validated here because raw definitions do not run `defineTool`'s parser.
 */

import {
  TOOL_BEGIN,
  TOOL_END,
  TOOL_STATUS,
} from './constants.js'
import { RULES_EN } from './policy.js'
import { BEGIN_PARAMETERS, END_PARAMETERS, STATUS_PARAMETERS, beginSchema, endSchema, statusSchema } from './schemas.js'
import { computeStatus } from './status.js'
import { renderBeginForModel, renderEndForModel, renderStatusForModel } from './text.js'

/** Plain-object check shared by the raw argument validators. */
function asRecord(args, toolName) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error(`${toolName}: arguments must be an object`)
  }
  return args
}

/** Reject undeclared keys so a model typo does not silently lose intent. */
function rejectUnknownKeys(args, allowed, toolName) {
  const allowedSet = new Set(allowed)
  const unknown = Object.keys(args).filter((key) => !allowedSet.has(key))
  if (unknown.length > 0) {
    throw new Error(`${toolName}: unknown argument${unknown.length === 1 ? '' : 's'} ${unknown.map((key) => JSON.stringify(key)).join(', ')}; allowed: ${allowed.length === 0 ? 'none' : allowed.join(', ')}`)
  }
}

/** Trim and bound a string argument; returns null when empty/absent. */
function optionalText(value, name, maxLength) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new Error(`${name} must be a string`)
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (trimmed.length > maxLength) throw new Error(`${name} must be at most ${maxLength} characters`)
  return trimmed
}

/** Require a non-empty, bounded goal string. */
function requiredGoal(value) {
  if (typeof value !== 'string') throw new Error('goal is required and must be a string')
  const trimmed = value.trim()
  if (trimmed.length === 0) throw new Error('goal must not be empty')
  if (trimmed.length > 2000) throw new Error('goal must be at most 2000 characters')
  return trimmed
}

/**
 * Build the three tool definitions bound to one plugin instance.
 * @param {{ ctx: object, runs: import('./runs.js').RunStore }} deps
 * @returns {object[]} ToolDefinition objects for `ctx.tools.register`.
 */
export function buildTools({ ctx, runs }) {
  const statusTool = {
    name: TOOL_STATUS,
    description:
      'Check whether OceanDive can drive the desktop in this session: whether DSH Computer Use is switched on, which native provider is registered, whether a CUA tool is visible to this agent, the current OceanDive run (goal, counted CUA operations, last app), and the exact enable steps when it is not ready. Read-only. Call it before starting an OceanDive run or when the user asks whether Computer Use or OceanDive is ready.',
    parameters: structuredClone(STATUS_PARAMETERS),
    output: {
      schema: statusSchema(),
      render: (_args, value) => [{ type: 'text', text: renderStatusForModel(value) }],
    },
    host: 'independent',
    isConcurrencySafe: () => true,
    presentCall: () => ({ card: 'generic', title: 'OceanDive status', kind: 'read' }),
    async execute(args, exec) {
      const record = asRecord(args, TOOL_STATUS)
      rejectUnknownKeys(record, [], TOOL_STATUS)
      return computeStatus(ctx, exec?.agent, runs)
    },
  }

  const beginTool = {
    name: TOOL_BEGIN,
    description:
      'Start an OceanDive run for this session and return the OceanDive operating rules. Records the user\'s goal and optional target app; later DSH CUA operations are counted until oceandive_end. Call this before the first CUA action in an OceanDive request (the user says "OceanDive", clicks Insert OceanDive prompt, or asks you to operate an app while they watch). It does not touch the mouse, keyboard, or apps. If Computer Use is not ready, the result says so and gives the enable steps; do not operate the desktop until ready.',
    parameters: structuredClone(BEGIN_PARAMETERS),
    output: {
      schema: beginSchema(),
      render: (_args, value) => [{ type: 'text', text: renderBeginForModel(value) }],
    },
    host: 'independent',
    isConcurrencySafe: () => false,
    presentCall: () => ({ card: 'generic', title: 'Begin OceanDive run', kind: 'other' }),
    async execute(args, exec) {
      const record = asRecord(args, TOOL_BEGIN)
      rejectUnknownKeys(record, ['goal', 'target'], TOOL_BEGIN)
      const goal = requiredGoal(record.goal)
      const target = optionalText(record.target, 'target', 200)
      const agent = exec?.agent
      if (!agent || typeof agent.id !== 'string') throw new Error(`${TOOL_BEGIN}: requires an agent-owned session`)
      const run = runs.begin(agent.id, { goal, target })
      const status = computeStatus(ctx, agent, runs)
      return { accepted: true, run, status, rules: RULES_EN }
    },
  }

  const endTool = {
    name: TOOL_END,
    description:
      'End the recorded OceanDive run for this session with an optional one-line summary of what was done or what remains. Call it when the OceanDive task is complete or the user stops it, after your final verification. It does not stop a running turn; the user stops turns (Stop button, Esc, or a stop message).',
    parameters: structuredClone(END_PARAMETERS),
    output: {
      schema: endSchema(),
      render: (_args, value) => [{ type: 'text', text: renderEndForModel(value) }],
    },
    host: 'independent',
    isConcurrencySafe: () => false,
    presentCall: () => ({ card: 'generic', title: 'End OceanDive run', kind: 'other' }),
    async execute(args, exec) {
      const record = asRecord(args, TOOL_END)
      rejectUnknownKeys(record, ['summary'], TOOL_END)
      const summary = optionalText(record.summary, 'summary', 500)
      const agent = exec?.agent
      if (!agent || typeof agent.id !== 'string') throw new Error(`${TOOL_END}: requires an agent-owned session`)
      const outcome = runs.end(agent.id, summary)
      return {
        ended: outcome.ended,
        run: outcome.run,
        message: outcome.ended ? 'OceanDive run ended.' : 'No OceanDive run was recorded for this session.',
      }
    },
  }

  return [statusTool, beginTool, endTool]
}
