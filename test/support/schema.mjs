/**
 * Local test mirror of the JSON Schema subset enforced by the running DSH
 * 0.3.0-rc.2 `dsh-tools` package (src/json-schema.ts). It exists only so the
 * bundle's unit tests can prove that its wire schemas and values stay inside
 * the supported subset without importing DSH packages (the installation lives
 * inside app.asar, which plain Node cannot read).
 *
 * Supported: one scalar `type` (or `oneOf`), `properties`, a `required` array,
 * boolean `additionalProperties`, `items`, scalar `enum`/`const`, and the
 * annotations `description`/`title`/`default`/`examples`.
 */

const SCHEMA_TYPES = ['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']
const CONSTRAINT_KEYS = ['type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const']
const ANNOTATION_KEYS = ['description', 'title', 'default', 'examples']
const ALLOWED_KEYS = new Set([...CONSTRAINT_KEYS, ...ANNOTATION_KEYS])
const ONE_OF_SIBLINGS = ['properties', 'required', 'additionalProperties', 'items', 'enum', 'const']

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Walk a schema and collect subset violations the same way the Host does. */
export function schemaViolations(schema, path = 'schema') {
  const violations = []
  const visit = (node, at) => {
    if (!isRecord(node)) {
      violations.push(`${at} must be a schema object`)
      return
    }
    for (const key of Object.keys(node)) {
      if (!ALLOWED_KEYS.has(key)) {
        violations.push(`${at}.${key} is not a supported keyword (subset: type/oneOf/properties/required/additionalProperties/items/enum/const + annotations)`)
      }
    }
    const hasType = Object.hasOwn(node, 'type')
    const hasOneOf = Object.hasOwn(node, 'oneOf')
    if (hasType && hasOneOf) {
      violations.push(`${at} cannot declare both type and oneOf`)
      return
    }
    if (!hasType && !hasOneOf) {
      for (const key of ONE_OF_SIBLINGS) {
        if (Object.hasOwn(node, key)) violations.push(`${at}.${key} requires type or oneOf`)
      }
      return
    }
    if (hasOneOf) {
      for (const key of ONE_OF_SIBLINGS) {
        if (Object.hasOwn(node, key)) violations.push(`${at}.${key} is not supported beside oneOf`)
      }
      if (!Array.isArray(node.oneOf) || node.oneOf.length < 2) {
        violations.push(`${at}.oneOf must be an array of at least two schemas`)
      } else {
        node.oneOf.forEach((branch, index) => visit(branch, `${at}.oneOf[${index}]`))
      }
      return
    }
    if (!SCHEMA_TYPES.includes(node.type)) {
      violations.push(`${at}.type must be one of ${SCHEMA_TYPES.join('/')}`)
      return
    }
    if (node.type === 'object') {
      if (Object.hasOwn(node, 'properties')) {
        if (!isRecord(node.properties)) {
          violations.push(`${at}.properties must be an object of schemas`)
        } else {
          for (const [key, child] of Object.entries(node.properties)) visit(child, `${at}.properties.${key}`)
        }
      }
      if (Object.hasOwn(node, 'required')) {
        const required = node.required
        if (!Array.isArray(required) || required.some((key) => typeof key !== 'string')) {
          violations.push(`${at}.required must be an array of strings (not per-property booleans)`)
        } else {
          const declared = isRecord(node.properties) ? node.properties : {}
          for (const key of required) {
            if (!Object.hasOwn(declared, key)) violations.push(`${at}.required names "${key}" which is not in properties`)
          }
        }
      }
      if (Object.hasOwn(node, 'additionalProperties') && typeof node.additionalProperties !== 'boolean') {
        violations.push(`${at}.additionalProperties must be a boolean`)
      }
    } else if (Object.hasOwn(node, 'required') || Object.hasOwn(node, 'properties') || Object.hasOwn(node, 'additionalProperties')) {
      violations.push(`${at} uses object keywords on type "${node.type}"`)
    }
    if (node.type === 'array') {
      if (Object.hasOwn(node, 'items')) visit(node.items, `${at}.items`)
    } else if (Object.hasOwn(node, 'items')) {
      violations.push(`${at}.items is only supported on type "array"`)
    }
    if (Object.hasOwn(node, 'enum')) {
      if (!Array.isArray(node.enum) || node.enum.length === 0 || node.enum.some((entry) => !matchesType(node.type, entry))) {
        violations.push(`${at}.enum must be a non-empty array of ${node.type} values`)
      }
    }
    if (Object.hasOwn(node, 'const') && !matchesType(node.type, node.const)) {
      violations.push(`${at}.const must be a ${node.type} value`)
    }
  }
  visit(schema, path)
  return violations
}

function matchesType(type, value) {
  switch (type) {
    case 'string': return typeof value === 'string'
    case 'number': return typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0)
    case 'integer': return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && !Object.is(value, -0)
    case 'boolean': return typeof value === 'boolean'
    case 'null': return value === null
    default: return false
  }
}

/** Validate a JSON value against a schema; returns path-qualified violations. */
export function valueViolations(schema, value, path = 'value') {
  if (Object.hasOwn(schema, 'oneOf')) {
    const matches = schema.oneOf.filter((branch) => valueViolations(branch, value, path).length === 0).length
    return matches === 1 ? [] : [`"${path}" must match exactly one oneOf branch (matched ${matches})`]
  }
  if (Object.hasOwn(schema, 'enum') && !schema.enum.includes(value)) {
    return [`"${path}" must be one of ${JSON.stringify(schema.enum)}`]
  }
  if (Object.hasOwn(schema, 'const') && value !== schema.const) {
    return [`"${path}" must be ${JSON.stringify(schema.const)}`]
  }
  switch (schema.type) {
    case 'object': {
      if (!isRecord(value)) return [`"${path}" must be an object`]
      const violations = []
      for (const key of schema.required ?? []) {
        if (!Object.hasOwn(value, key) || value[key] === undefined) violations.push(`missing required property "${path}.${key}"`)
      }
      for (const [key, child] of Object.entries(schema.properties ?? {})) {
        if (!Object.hasOwn(value, key) || value[key] === undefined) continue
        violations.push(...valueViolations(child, value[key], `${path}.${key}`))
      }
      if (schema.additionalProperties === false) {
        for (const key of Object.keys(value)) {
          if (!Object.hasOwn(schema.properties ?? {}, key)) violations.push(`"${path}.${key}" is not a declared property (additionalProperties: false)`)
        }
      }
      return violations
    }
    case 'array': {
      if (!Array.isArray(value)) return [`"${path}" must be an array`]
      const violations = []
      value.forEach((entry, index) => {
        if (schema.items !== undefined) violations.push(...valueViolations(schema.items, entry, `${path}[${index}]`))
      })
      return violations
    }
    case 'string':
      return typeof value === 'string' ? [] : [`"${path}" must be a string`]
    case 'number':
      return matchesType('number', value) ? [] : [`"${path}" must be a finite JSON number`]
    case 'integer':
      return matchesType('integer', value) ? [] : [`"${path}" must be an integer`]
    case 'boolean':
      return typeof value === 'boolean' ? [] : [`"${path}" must be a boolean`]
    case 'null':
      return value === null ? [] : [`"${path}" must be null`]
    default:
      return [`"${path}" uses an unsupported schema type`]
  }
}
