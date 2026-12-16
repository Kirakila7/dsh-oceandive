/**
 * OceanDive Live — semantic action grammar, draw grammar, and 1ms local instant commands.
 *
 * Inspired by Freefall / OpenSky / DeskDive:
 * - The realtime voice model NEVER guesses raw pixel coordinates; it emits
 *   semantic targets like `click @"Search button"` or `@t1` from `find`.
 * - Simple navigation phrases ("scroll down", "往下滚", "next tab", "stop")
 *   bypass the LLM completely and execute in ~1ms through the exact same safety gate.
 */

export const VALID_MODES = ['drive', 'guide', 'dry-run', 'demo']

export const POINTER_VERBS = new Set(['click', 'double', 'right', 'move', 'drag', 'scroll'])
export const ACTION_VERBS = new Set([
  'click',
  'double',
  'right',
  'move',
  'drag',
  'scroll',
  'type',
  'press',
  'wait',
  'open',
  'url',
  'focus',
  'say',
  'done',
])
export const DRAW_VERBS = new Set(['circle', 'arrow', 'step', 'label', 'answer', 'clear'])

/** Parse a quoted or unquoted token list while preserving `@"..."` semantic refs. */
function tokenize(line) {
  const tokens = []
  const re = /@"([^"\\]*(?:\\.[^"\\]*)*)"|@'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)'|(\S+)/gu
  let match
  while ((match = re.exec(line)) !== null) {
    if (match[1] !== undefined) tokens.push({ kind: 'ref', value: match[1].replace(/\\"/gu, '"') })
    else if (match[2] !== undefined) tokens.push({ kind: 'ref', value: match[2].replace(/\\'/gu, "'") })
    else if (match[3] !== undefined) tokens.push({ kind: 'string', value: match[3].replace(/\\"/gu, '"') })
    else if (match[4] !== undefined) tokens.push({ kind: 'string', value: match[4].replace(/\\'/gu, "'") })
    else if (match[5].startsWith('@') && match[5].length > 1) {
      tokens.push({ kind: 'ref', value: match[5].slice(1) })
    } else {
      tokens.push({ kind: 'word', value: match[5] })
    }
  }
  return tokens
}

function asNumber(token) {
  if (!token) return null
  const num = Number(token.value)
  return Number.isFinite(num) ? num : null
}

/**
 * Parse one semantic action line into a normalized command object.
 * Examples:
 *   click @"Search button"
 *   click @t1
 *   click 420 310
 *   double @"README.md"
 *   type "hello world"
 *   press cmd+t
 *   scroll @"Feed" 0 -5
 *   scroll 0 -5
 *   open "Safari"
 *   url "https://example.com"
 *   wait 300
 */
export function parseActionLine(rawLine) {
  const cleaned = String(rawLine ?? '').trim().replace(/^(?:[-*•>]+|\d+[.)])\s+/u, '')
  if (!cleaned) return { ok: false, error: 'empty command line' }
  const tokens = tokenize(cleaned)
  if (tokens.length === 0) return { ok: false, error: 'empty command line' }

  const verb = tokens[0].value.toLowerCase()
  if (!ACTION_VERBS.has(verb)) {
    return { ok: false, error: `unsupported action verb "${verb}"` }
  }
  const rest = tokens.slice(1)

  if (verb === 'click' || verb === 'double' || verb === 'right' || verb === 'move') {
    if (rest.length === 1 && (rest[0].kind === 'ref' || rest[0].kind === 'string')) {
      return { ok: true, command: { verb, target: rest[0].value, raw: cleaned } }
    }
    if (rest.length === 2) {
      const x = asNumber(rest[0])
      const y = asNumber(rest[1])
      if (x !== null && y !== null) return { ok: true, command: { verb, x, y, raw: cleaned } }
    }
    if (rest.length === 0 && verb === 'click') {
      return { ok: true, command: { verb: 'click', atCurrent: true, raw: cleaned } }
    }
    return { ok: false, error: `${verb} expects @"target" or x y coordinates` }
  }

  if (verb === 'drag') {
    if (rest.length === 2 && rest[0].kind === 'ref' && rest[1].kind === 'ref') {
      return { ok: true, command: { verb, fromTarget: rest[0].value, toTarget: rest[1].value, raw: cleaned } }
    }
    if (rest.length === 4) {
      const nums = rest.map(asNumber)
      if (nums.every((n) => n !== null)) {
        return { ok: true, command: { verb, x1: nums[0], y1: nums[1], x2: nums[2], y2: nums[3], raw: cleaned } }
      }
    }
    return { ok: false, error: 'drag expects @"from" @"to" or x1 y1 x2 y2' }
  }

  if (verb === 'scroll') {
    if (rest.length === 3 && (rest[0].kind === 'ref' || rest[0].kind === 'string')) {
      const dx = asNumber(rest[1])
      const dy = asNumber(rest[2])
      if (dx !== null && dy !== null) {
        return { ok: true, command: { verb, target: rest[0].value, dx, dy, raw: cleaned } }
      }
    }
    if (rest.length === 2) {
      const dx = asNumber(rest[0])
      const dy = asNumber(rest[1])
      if (dx !== null && dy !== null) {
        return { ok: true, command: { verb, dx, dy, raw: cleaned } }
      }
    }
    return { ok: false, error: 'scroll expects [@"target"] dx dy' }
  }

  if (verb === 'type') {
    if (rest.length === 0) return { ok: false, error: 'type expects text' }
    const text = rest.map((t) => t.value).join(' ')
    return { ok: true, command: { verb, text, raw: cleaned } }
  }

  if (verb === 'press') {
    if (rest.length !== 1) return { ok: false, error: 'press expects a key or combo such as enter or cmd+t' }
    return { ok: true, command: { verb, combo: rest[0].value.toLowerCase(), raw: cleaned } }
  }

  if (verb === 'wait') {
    const ms = asNumber(rest[0]) ?? 300
    return { ok: true, command: { verb, ms: Math.max(0, Math.min(ms, 10_000)), raw: cleaned } }
  }

  if (verb === 'open' || verb === 'focus') {
    if (rest.length === 0) return { ok: false, error: `${verb} expects an application name` }
    return { ok: true, command: { verb, app: rest.map((t) => t.value).join(' '), raw: cleaned } }
  }

  if (verb === 'url') {
    if (rest.length !== 1) return { ok: false, error: 'url expects a single http(s) URL' }
    const value = rest[0].value
    if (!/^https?:\/\//iu.test(value)) return { ok: false, error: 'url only allows http:// or https://' }
    return { ok: true, command: { verb, url: value, raw: cleaned } }
  }

  if (verb === 'say' || verb === 'done') {
    return { ok: true, command: { verb, text: rest.map((t) => t.value).join(' '), raw: cleaned } }
  }

  return { ok: false, error: `unhandled action "${verb}"` }
}

/**
 * Parse one on-screen annotation command for Guide / Dry-run HUD.
 * Examples:
 *   circle @"Search button" 32
 *   circle 500 300 28
 *   step 1 @"Compose" "Click here to draft"
 *   label @"Sidebar" "Choose inbox"
 *   arrow 120 120 @"Send"
 *   answer "Found 3 matching invoices."
 *   clear
 */
export function parseDrawLine(rawLine) {
  const cleaned = String(rawLine ?? '').trim().replace(/^(?:[-*•>]+|\d+[.)])\s+/u, '')
  if (!cleaned) return { ok: false, error: 'empty draw line' }
  const tokens = tokenize(cleaned)
  if (tokens.length === 0) return { ok: false, error: 'empty draw line' }

  const verb = tokens[0].value.toLowerCase()
  if (!DRAW_VERBS.has(verb)) return { ok: false, error: `unsupported draw verb "${verb}"` }
  const rest = tokens.slice(1)

  if (verb === 'clear') return { ok: true, shape: { kind: 'clear', raw: cleaned } }

  if (verb === 'answer') {
    const text = rest.map((t) => t.value).join(' ').trim()
    if (!text) return { ok: false, error: 'answer expects text' }
    return { ok: true, shape: { kind: 'answer', text, raw: cleaned } }
  }

  if (verb === 'circle') {
    if (rest.length >= 1 && rest[0].kind === 'ref') {
      const radius = asNumber(rest[1]) ?? 28
      return { ok: true, shape: { kind: 'circle', target: rest[0].value, radius, raw: cleaned } }
    }
    if (rest.length >= 2) {
      const x = asNumber(rest[0])
      const y = asNumber(rest[1])
      const radius = asNumber(rest[2]) ?? 28
      if (x !== null && y !== null) return { ok: true, shape: { kind: 'circle', x, y, radius, raw: cleaned } }
    }
    return { ok: false, error: 'circle expects @"target" [radius] or x y [radius]' }
  }

  if (verb === 'label') {
    if (rest.length >= 2 && rest[0].kind === 'ref') {
      return { ok: true, shape: { kind: 'label', target: rest[0].value, text: rest.slice(1).map((t) => t.value).join(' '), raw: cleaned } }
    }
    if (rest.length >= 3) {
      const x = asNumber(rest[0])
      const y = asNumber(rest[1])
      if (x !== null && y !== null) {
        return { ok: true, shape: { kind: 'label', x, y, text: rest.slice(2).map((t) => t.value).join(' '), raw: cleaned } }
      }
    }
    return { ok: false, error: 'label expects @"target" "text" or x y "text"' }
  }

  if (verb === 'step') {
    const number = asNumber(rest[0])
    if (number === null || rest.length < 2) return { ok: false, error: 'step expects <n> @"target" ["text"]' }
    if (rest[1].kind === 'ref') {
      return {
        ok: true,
        shape: {
          kind: 'step',
          number: Math.max(1, Math.round(number)),
          target: rest[1].value,
          text: rest.slice(2).map((t) => t.value).join(' '),
          raw: cleaned,
        },
      }
    }
    if (rest.length >= 3) {
      const x = asNumber(rest[1])
      const y = asNumber(rest[2])
      if (x !== null && y !== null) {
        return {
          ok: true,
          shape: {
            kind: 'step',
            number: Math.max(1, Math.round(number)),
            x,
            y,
            text: rest.slice(3).map((t) => t.value).join(' '),
            raw: cleaned,
          },
        }
      }
    }
    return { ok: false, error: 'step expects <n> @"target" ["text"] or <n> x y ["text"]' }
  }

  if (verb === 'arrow') {
    if (rest.length === 2 && rest[0].kind === 'ref' && rest[1].kind === 'ref') {
      return { ok: true, shape: { kind: 'arrow', fromTarget: rest[0].value, toTarget: rest[1].value, raw: cleaned } }
    }
    if (rest.length === 3) {
      const x1 = asNumber(rest[0])
      const y1 = asNumber(rest[1])
      if (x1 !== null && y1 !== null && rest[2].kind === 'ref') {
        return { ok: true, shape: { kind: 'arrow', x1, y1, toTarget: rest[2].value, raw: cleaned } }
      }
    }
    if (rest.length === 4) {
      const nums = rest.map(asNumber)
      if (nums.every((n) => n !== null)) {
        return { ok: true, shape: { kind: 'arrow', x1: nums[0], y1: nums[1], x2: nums[2], y2: nums[3], raw: cleaned } }
      }
    }
    return { ok: false, error: 'arrow expects x1 y1 @"target" or x1 y1 x2 y2' }
  }

  return { ok: false, error: `unhandled draw "${verb}"` }
}

/**
 * 1ms instant local command matcher (EN + ZH).
 * Matches unambiguous desktop commands without burning a single LLM round-trip.
 * Returns null if the utterance should go to Gemini Live / planner.
 */
export function matchInstantCommand(utterance, platform = process.platform) {
  const raw = String(utterance ?? '').trim()
  if (!raw || raw.length > 80) return null
  const lower = raw.toLowerCase().replace(/[.!?。！？]+$/gu, '').trim()
  const mod = platform === 'darwin' ? 'cmd' : 'ctrl'

  // Emergency / pause commands
  if (/^(?:stop|halt|pause|freeze|cancel|停|停止|暂停|别动|停下)$/u.test(lower)) {
    return { kind: 'stop', raw }
  }

  // Scroll commands
  if (/^(?:scroll down|往下滚|向下滚|往下滑|向下滑动|向下滚动)$/u.test(lower)) {
    return { kind: 'actions', lines: ['scroll 0 -6'], label: 'scroll down' }
  }
  if (/^(?:scroll up|往上滚|向上滚|往上滑|向上滑动|向上滚动)$/u.test(lower)) {
    return { kind: 'actions', lines: ['scroll 0 6'], label: 'scroll up' }
  }

  // Tab & browser navigation
  if (/^(?:next tab|下一个标签|下个标签页|切换下一个标签)$/u.test(lower)) {
    return { kind: 'actions', lines: ['press ctrl+tab'], label: 'next tab' }
  }
  if (/^(?:prev(?:ious)? tab|上一个标签|上个标签页)$/u.test(lower)) {
    return { kind: 'actions', lines: ['press ctrl+shift+tab'], label: 'previous tab' }
  }
  if (/^(?:new tab|新建标签|新标签页)$/u.test(lower)) {
    return { kind: 'actions', lines: [`press ${mod}+t`], label: 'new tab' }
  }
  if (/^(?:zoom in|放大)$/u.test(lower)) {
    return { kind: 'actions', lines: [`press ${mod}+=`], label: 'zoom in' }
  }
  if (/^(?:zoom out|缩小)$/u.test(lower)) {
    return { kind: 'actions', lines: [`press ${mod}+-`], label: 'zoom out' }
  }
  if (/^(?:go back|back|后退|返回上一页)$/u.test(lower)) {
    return { kind: 'actions', lines: [platform === 'darwin' ? 'press cmd+[' : 'press alt+left'], label: 'go back' }
  }

  // Explicit `press <combo>`
  const pressMatch = /^(?:press|按)\s+([a-z0-9+_.-]+)$/u.exec(lower)
  if (pressMatch) {
    return { kind: 'actions', lines: [`press ${pressMatch[1]}`], label: `press ${pressMatch[1]}` }
  }

  // Open an application: "open Safari" / "打开 备忘录"
  const openMatch = /^(?:open|打开)\s+([^\s,，。；;]{1,32})$/u.exec(raw.replace(/[.!?。！？]+$/gu, '').trim())
  if (openMatch && !/^https?:\/\//iu.test(openMatch[1])) {
    const app = openMatch[1]
    if (!/^(?:it|this|that|the|a|an|它|这个|那个)$/iu.test(app)) {
      return { kind: 'actions', lines: [`open "${app.replace(/"/gu, '')}"`], label: `open ${app}` }
    }
  }

  // Mode switches
  if (/^(?:guide mode|讲解模式|引导模式|只标注不点击)$/u.test(lower)) {
    return { kind: 'mode', mode: 'guide' }
  }
  if (/^(?:dry[- ]?run mode|演练模式|预览模式)$/u.test(lower)) {
    return { kind: 'mode', mode: 'dry-run' }
  }
  if (/^(?:drive mode|控制模式|操作模式)$/u.test(lower)) {
    return { kind: 'mode', mode: 'drive' }
  }

  return null
}
