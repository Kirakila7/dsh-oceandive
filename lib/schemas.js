/**
 * Wire schemas for the OceanDive tools.
 *
 * These follow the enforced JSON Schema subset of the running DSH 0.3.0-rc.2
 * `dsh-tools` package: a single `type` (or `oneOf`), `properties`, a `required`
 * array, boolean `additionalProperties`, `items`, and scalar `enum`/`const`;
 * annotations are allowed. Unsupported keywords (minLength, pattern, ...) must
 * not appear in tool `parameters` or `output.schema`.
 *
 * `parameters` are model-facing JSON Schemas; `output.schema` uses the same
 * subset because the pipeline validates the returned value against it.
 */

const NULLABLE_STRING = { oneOf: [{ type: 'string' }, { type: 'null' }] }
const NULLABLE_NUMBER = { oneOf: [{ type: 'number' }, { type: 'null' }] }
const NULLABLE_BOOLEAN = { oneOf: [{ type: 'boolean' }, { type: 'null' }] }

const STRING_ARRAY = { type: 'array', items: { type: 'string' } }

/** A fresh run schema object (factories avoid sharing schema nodes between tools). */
export function runSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['active', 'goal', 'target', 'startedAt', 'endedAt', 'summary', 'operations', 'lastApp', 'lastMethod', 'lastOperationAt'],
    properties: {
      active: { type: 'boolean', description: 'True between begin and end.' },
      goal: { type: 'string' },
      target: { ...NULLABLE_STRING, description: 'Target app named at begin, or null.' },
      startedAt: { type: 'number', description: 'Epoch milliseconds.' },
      endedAt: { ...NULLABLE_NUMBER, description: 'Epoch milliseconds, or null while active.' },
      summary: { ...NULLABLE_STRING, description: 'One-line summary passed to oceandive_end.' },
      operations: { type: 'integer', description: 'CUA operations announced between begin and end.' },
      lastApp: { ...NULLABLE_STRING, description: 'App name of the latest counted CUA operation.' },
      lastMethod: { ...NULLABLE_STRING, description: 'CUA method of the latest counted operation.' },
      lastOperationAt: { ...NULLABLE_NUMBER, description: 'Epoch milliseconds of the latest counted operation.' },
    },
  }
}

/** Status payload schema shared by oceandive_status, oceandive_begin.status, and `/oceandive --json`. */
export function statusSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['mode', 'version', 'platform', 'ready', 'cua', 'session', 'setup', 'notes'],
    properties: {
      mode: { type: 'string', const: 'oceandive' },
      version: { type: 'string' },
      platform: { type: 'string', enum: ['win32', 'darwin', 'linux', 'other'] },
      ready: { type: 'boolean', description: 'Computer Use is enabled, its provider is registered, and this session can reach CUA.' },
      cua: {
        type: 'object',
        additionalProperties: false,
        required: ['enabled', 'provider', 'systemInputBlocked', 'tools'],
        properties: {
          enabled: { type: 'boolean', description: 'Profile switch ui-cua.enabled.' },
          provider: { ...NULLABLE_STRING, description: 'computerUse.providerName, e.g. "dsh-cua", or null.' },
          systemInputBlocked: { ...NULLABLE_BOOLEAN, description: 'UI policy for system mouse/keyboard requests; null when unreadable.' },
          tools: {
            type: 'object',
            additionalProperties: false,
            required: ['cuaRunCode', 'rawCua', 'programRuntime', 'reachable'],
            properties: {
              cuaRunCode: { type: 'boolean' },
              rawCua: { type: 'boolean' },
              programRuntime: { type: 'boolean' },
              reachable: { type: 'boolean' },
            },
          },
        },
      },
      session: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'run'],
        properties: {
          id: { ...NULLABLE_STRING, description: 'Calling session id, or null without an Agent.' },
          run: { oneOf: [{ type: 'null' }, runSchema()] },
        },
      },
      setup: { ...STRING_ARRAY, description: 'Ordered enable steps; empty when ready.' },
      notes: { ...STRING_ARRAY, description: 'Caveats and policy facts.' },
    },
  }
}

/** Value of oceandive_begin. */
export function beginSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['accepted', 'run', 'status', 'rules'],
    properties: {
      accepted: { type: 'boolean', const: true },
      run: runSchema(),
      status: statusSchema(),
      rules: { type: 'string', description: 'The OceanDive rules; also the dsh-oceandive skill body.' },
    },
  }
}

/** Value of oceandive_end. */
export function endSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['ended', 'run', 'message'],
    properties: {
      ended: { type: 'boolean' },
      run: { oneOf: [{ type: 'null' }, runSchema()] },
      message: { type: 'string' },
    },
  }
}

export const STATUS_PARAMETERS = {
  type: 'object',
  properties: {},
  additionalProperties: false,
}

export const BEGIN_PARAMETERS = {
  type: 'object',
  properties: {
    goal: {
      type: 'string',
      description: 'What the user wants done in this OceanDive run, in their words (one or two sentences).',
    },
    target: {
      type: 'string',
      description: 'Target application the user named, when known, e.g. "Notepad" or "Chrome".',
    },
  },
  required: ['goal'],
  additionalProperties: false,
}

export const END_PARAMETERS = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'One-line outcome: what was done and what remains, including anything the user still needs to confirm.',
    },
  },
  additionalProperties: false,
}
