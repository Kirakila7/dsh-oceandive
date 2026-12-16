#!/usr/bin/env node
/**
 * OceanDive Live — Zero-dependency MCP 2025-03-26 Stdio Server.
 *
 * Exposes OceanDive's macOS native HUD, Accessibility Tree semantic resolver,
 * Gemini Live real-time audio+screen companion, on-screen Guide annotations,
 * and hard local Safety Gate to Antigravity, Claude Code, Codex, Cursor, and DSH.
 *
 * Supports both newline-delimited JSON-RPC 2.0 (standard MCP stdio) and
 * Content-Length framed JSON-RPC.
 *
 * Security guarantee: destructive actions (`send`, `delete`, `pay`, `password`,
 * dangerous shell strings) are intercepted locally by `SafetyGate` and require
 * local human confirmation on the macOS HUD or Studio UI. MCP callers cannot
 * approve their own confirmation gates.
 */

import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { OceanDiveEngine } from '../live/engine.js'
import { createDesktopBridge, defaultDataDir } from '../live/desktop-bridge.js'
import { OceanDiveStudioServer } from '../live/studio.js'

const PROTOCOL_VERSION = '2025-03-26'
const SERVER_INFO = { name: 'oceandive-live', version: '1.0.0' }

export const MCP_TOOLS = [
  {
    name: 'oceandive_doctor',
    description:
      'Inspect macOS Accessibility & Screen Recording permissions, Swift helper readiness, GEMINI_API_KEY availability, and current OceanDive Live session state. Read-only; call this first before desktop actions.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'oceandive_live_start',
    description:
      'Start the OceanDive Gemini Live multimodal voice+screen companion, native macOS capture-excluded floating HUD, and optional local Studio UI. Works in zero-key Demo mode when GEMINI_API_KEY is not set.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['dry-run', 'guide', 'drive', 'demo'], description: 'Operating mode (default: dry-run).' },
        model: { type: 'string', description: 'Gemini Live model ID (e.g. gemini-2.5-flash-native-audio-latest or gemini-4-live).' },
        voiceName: { type: 'string', description: 'Gemini Live voice preset (Aoede, Puck, Charon, Kore, Fenrir).' },
        openStudio: { type: 'boolean', description: 'Launch the local OceanDive Live Studio web UI (default: true).' },
        withHUD: { type: 'boolean', description: 'Launch the capture-excluded native macOS floating HUD (default: true).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'oceandive_live_stop',
    description: 'Immediately stop any active Gemini Live session, clear all desktop drawings, and close the HUD.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'oceandive_screen_inspect',
    description:
      'Inspect the frontmost macOS application via native Accessibility Tree (AXUIElement). Returns semantic refs (t1, t2...), roles, labels, and coordinates. Secure password fields (AXSecureTextField) are automatically redacted.',
    inputSchema: {
      type: 'object',
      properties: {
        maxElements: { type: 'integer', description: 'Maximum AX elements to return (default: 100).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'oceandive_find',
    description: 'Locate a visible UI element on macOS by semantic name/description (e.g. "Search button") using the native AX tree.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Visible label or description of the UI element.' },
      },
      required: ['target'],
      additionalProperties: false,
    },
  },
  {
    name: 'oceandive_act',
    description:
      'Execute semantic desktop commands in order (e.g. click @"Search", type "hello", press cmd+t, scroll 0 -5, open "Safari"). Respects active mode (Guide refuses clicks, Dry-run highlights without clicking) and routes all destructive/credential actions through the local human Safety Gate.',
    inputSchema: {
      type: 'object',
      properties: {
        lines: {
          type: 'array',
          items: { type: 'string' },
          description: 'Semantic action lines (max 12 per call).',
        },
      },
      required: ['lines'],
      additionalProperties: false,
    },
  },
  {
    name: 'oceandive_draw',
    description:
      'Draw click-through, capture-excluded visual annotations on the desktop HUD (Guide mode & onboarding): circle @"target" 30 | step 1 @"target" "Hint" | label @"target" "Here" | arrow 100 100 @"target" | answer "Text" | clear.',
    inputSchema: {
      type: 'object',
      properties: {
        lines: {
          type: 'array',
          items: { type: 'string' },
          description: 'Visual draw commands.',
        },
        ttlMs: { type: 'integer', description: 'Fade-out duration in ms (default: 6000).' },
      },
      required: ['lines'],
      additionalProperties: false,
    },
  },
  {
    name: 'oceandive_mode',
    description: 'Switch OceanDive operating mode between dry-run (highlight only), guide (annotate only), drive (live clicks), and demo (zero-key showcase).',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['dry-run', 'guide', 'drive', 'demo'] },
      },
      required: ['mode'],
      additionalProperties: false,
    },
  },
  {
    name: 'oceandive_safety_status',
    description: 'Inspect OceanDive pause state, pending local safety confirmations, 6-clock latency telemetry, and recent audit trail.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'oceandive_speak',
    description: 'Show a concise status caption on the OceanDive HUD and optionally speak it locally via macOS speech.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Short caption/spoken update (max 240 chars).' },
      },
      required: ['text'],
      additionalProperties: false,
    },
  },
]

function parseArgs(argv) {
  const opts = { dataDir: defaultDataDir() }
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--data-dir' && argv[i + 1]) {
      opts.dataDir = argv[i + 1]
      i += 1
    } else if (argv[i].startsWith('--data-dir=')) {
      opts.dataDir = argv[i].slice('--data-dir='.length)
    }
  }
  return opts
}

export class OceanDiveMCPServer {
  constructor({ engine, studioFactory = (eng) => new OceanDiveStudioServer(eng) } = {}) {
    this.engine = engine
    this.studioFactory = studioFactory
    this.studio = null
  }

  async handleRequest(msg) {
    if (!msg || typeof msg !== 'object') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
    }
    const { id, method, params } = msg

    // Notifications have no id and expect no response.
    if (id === undefined || id === null) {
      return null
    }

    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
          },
        }
      }

      if (method === 'ping') {
        return { jsonrpc: '2.0', id, result: {} }
      }

      if (method === 'tools/list') {
        return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } }
      }

      if (method === 'tools/call') {
        const name = params?.name
        const args = params?.arguments ?? {}
        const outcome = await this._callTool(name, args)
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(outcome, null, 2) }],
            isError: outcome?.ok === false && !outcome?.paused && !outcome?.denied,
          },
        }
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      }
    } catch (error) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: error instanceof Error ? error.message : String(error) },
      }
    }
  }

  async _callTool(name, args) {
    switch (name) {
      case 'oceandive_doctor':
        return this.engine.doctor()

      case 'oceandive_live_start': {
        const res = await this.engine.startLive({
          mode: args.mode,
          model: args.model,
          voiceName: args.voiceName,
          withHUD: args.withHUD !== false,
        })
        let studioUrl = null
        if (args.openStudio !== false) {
          if (!this.studio) this.studio = this.studioFactory(this.engine)
          const started = await this.studio.start()
          studioUrl = started.url
          if (process.platform === 'darwin' && process.env.OCEANDIVE_NO_BROWSER !== '1') {
            execFile('/usr/bin/open', [studioUrl], () => {})
          }
        }
        return { ...res, studioUrl }
      }

      case 'oceandive_live_stop': {
        const res = this.engine.stopLive()
        if (this.studio) {
          await this.studio.close()
          this.studio = null
        }
        return res
      }

      case 'oceandive_screen_inspect':
        return this.engine.inspectScreen({ maxElements: args.maxElements ?? 100 })

      case 'oceandive_find':
        return this.engine.findElement(args.target)

      case 'oceandive_act':
        return this.engine.actLines(args.lines, { source: 'mcp' })

      case 'oceandive_draw':
        return this.engine.drawLines(args.lines, { ttlMs: args.ttlMs ?? 6000 })

      case 'oceandive_mode':
        return this.engine.setMode(args.mode)

      case 'oceandive_safety_status':
        return { ok: true, ...this.engine.status() }

      case 'oceandive_speak':
        return this.engine.speakLocal(args.text)

      default:
        return { ok: false, error: `Unknown tool: ${name}` }
    }
  }

  attachStdio(input = process.stdin, output = process.stdout) {
    let buffer = Buffer.alloc(0)
    const writeMessage = (obj) => {
      output.write(`${JSON.stringify(obj)}\n`)
    }

    const processMessage = async (rawJson) => {
      try {
        const parsed = JSON.parse(rawJson)
        const response = await this.handleRequest(parsed)
        if (response) writeMessage(response)
      } catch {
        writeMessage({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
      }
    }

    input.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)])
      while (buffer.length > 0) {
        const head = buffer.toString('utf8', 0, Math.min(buffer.length, 32))
        if (head.startsWith('Content-Length:')) {
          const sep = buffer.indexOf('\r\n\r\n')
          if (sep === -1) break
          const headerText = buffer.toString('utf8', 0, sep)
          const match = /Content-Length:\s*(\d+)/iu.exec(headerText)
          if (!match) {
            buffer = buffer.subarray(sep + 4)
            continue
          }
          const len = Number(match[1])
          const bodyStart = sep + 4
          if (buffer.length < bodyStart + len) break
          const body = buffer.toString('utf8', bodyStart, bodyStart + len)
          buffer = buffer.subarray(bodyStart + len)
          void processMessage(body)
        } else {
          const nl = buffer.indexOf('\n')
          if (nl === -1) break
          const line = buffer.toString('utf8', 0, nl).trim()
          buffer = buffer.subarray(nl + 1)
          if (line) void processMessage(line)
        }
      }
    })
  }
}

/** Run directly as a stdio MCP server when invoked from CLI or `mcp_config.json`. */
const isDirect = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isDirect) {
  const opts = parseArgs(process.argv.slice(2))
  const bridge = createDesktopBridge({ dataDir: opts.dataDir })
  const engine = new OceanDiveEngine({ bridge })
  const server = new OceanDiveMCPServer({ engine })
  server.attachStdio()
}
