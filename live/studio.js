/**
 * OceanDive Live Studio — Zero-dependency localhost HTTP + SSE companion server.
 *
 * Binds exclusively to 127.0.0.1 (never 0.0.0.0). Bridges:
 * - Browser 16kHz PCM microphone audio -> Gemini Live WebSocket
 * - Browser or macOS 1fps screen frames -> Gemini Live WebSocket
 * - Gemini Live 24kHz audio + transcripts + tool calls + drawings -> Browser via SSE
 * - Local Hard Safety Gate confirmation cards -> Browser & macOS native HUD
 */

import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { enableAntigravityPlugin, enableDshPlugin } from './subscriptions.js'

const THIS_DIR = dirname(fileURLToPath(import.meta.url))
const UI_HTML_PATH = join(THIS_DIR, 'studio-ui.html')

function readBodyJson(req, limitBytes = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limitBytes) {
        reject(new Error('request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

function sendJson(res, status, obj) {
  const payload = JSON.stringify(obj)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

export class OceanDiveStudioServer {
  constructor(engine, { host = '127.0.0.1', port = 0 } = {}) {
    this.engine = engine
    this.host = host
    this.port = port
    this.server = null
    this.clients = new Set()
    this._boundListeners = []
  }

  _broadcast(event, data) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
    for (const res of this.clients) {
      try {
        res.write(frame)
      } catch {
        this.clients.delete(res)
      }
    }
  }

  _attachEngine() {
    const wire = (name, mapper = (x) => x) => {
      const fn = (payload) => this._broadcast(name, mapper(payload))
      this.engine.on(name, fn)
      this._boundListeners.push([name, fn])
    }
    wire('state')
    wire('audio')
    wire('text', (text) => ({ text }))
    wire('input_transcript', (text) => ({ text }))
    wire('output_transcript', (text) => ({ text }))
    wire('interrupted', () => ({ interrupted: true }))
    wire('tool_call')
    wire('draw')
    wire('caption')
    wire('confirm_request')
    wire('confirm_resolved')
    wire('event')
    wire('usage')
    wire('error', (err) => ({ message: err instanceof Error ? err.message : String(err) }))
  }

  _detachEngine() {
    for (const [name, fn] of this._boundListeners) {
      this.engine.off(name, fn)
    }
    this._boundListeners = []
  }

  async handleHttp(req, res) {
    const url = new URL(req.url || '/', `http://${this.host}`)
    const method = req.method || 'GET'

    try {
      if (method === 'GET' && url.pathname === '/') {
        const html = readFileSync(UI_HTML_PATH, 'utf8')
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(html)
        return
      }

      if (method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        })
        res.write(`event: state\ndata: ${JSON.stringify(this.engine.status())}\n\n`)
        this.clients.add(res)
        req.on('close', () => this.clients.delete(res))
        return
      }

      if (method === 'GET' && url.pathname === '/api/doctor') {
        return sendJson(res, 200, await this.engine.doctor())
      }

      if (method === 'GET' && url.pathname === '/api/status') {
        return sendJson(res, 200, this.engine.status())
      }

      if (method === 'POST' && url.pathname === '/api/start') {
        const body = await readBodyJson(req)
        const result = await this.engine.startLive({
          apiKey: body.apiKey || undefined,
          model: body.model || undefined,
          mode: body.mode || undefined,
          voiceName: body.voiceName || undefined,
          withHUD: body.withHUD !== false,
          autoCaptureFps: typeof body.autoCaptureFps === 'number' ? body.autoCaptureFps : 1,
        })
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (method === 'POST' && url.pathname === '/api/stop') {
        return sendJson(res, 200, this.engine.stopLive())
      }

      if (method === 'POST' && url.pathname === '/api/emergency-stop') {
        return sendJson(res, 200, this.engine.emergencyStop('studio_button'))
      }

      if (method === 'POST' && url.pathname === '/api/mode') {
        const body = await readBodyJson(req)
        const result = this.engine.setMode(body.mode)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (method === 'POST' && url.pathname === '/api/utterance') {
        const body = await readBodyJson(req)
        const result = await this.engine.handleUtterance(body.text || '', { source: 'studio' })
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (method === 'POST' && url.pathname === '/api/audio') {
        const body = await readBodyJson(req)
        const ok = this.engine.pushAudioBase64(body.data || '', body.sampleRate || 16000)
        return sendJson(res, 200, { ok })
      }

      if (method === 'POST' && url.pathname === '/api/frame') {
        const body = await readBodyJson(req)
        const result = this.engine.pushScreenFrame(body.data || '', { force: Boolean(body.force) })
        return sendJson(res, 200, result)
      }

      if (method === 'POST' && url.pathname === '/api/confirm') {
        const body = await readBodyJson(req)
        const result = this.engine.resolveConfirmation(body.id, Boolean(body.approved), 'studio_ui')
        return sendJson(res, result.ok ? 200 : 404, result)
      }

      if (method === 'POST' && url.pathname === '/api/demo') {
        const body = await readBodyJson(req)
        const result = await this.engine.runDemoScript(body.prompt || 'OceanDive live demo')
        return sendJson(res, 200, result)
      }

      if (method === 'POST' && url.pathname === '/api/showcase') {
        void this.engine.runShowcaseSequence()
        return sendJson(res, 200, { ok: true, started: true })
      }

      if (method === 'POST' && url.pathname === '/api/enable-host') {
        const body = await readBodyJson(req)
        if (body.host === 'antigravity') {
          return sendJson(res, 200, enableAntigravityPlugin())
        }
        if (body.host === 'dsh') {
          const resDsh = await enableDshPlugin({ profile: body.profile || 'desktop' })
          return sendJson(res, resDsh.ok ? 200 : 400, resDsh)
        }
        return sendJson(res, 400, { ok: false, error: 'host must be "antigravity" or "dsh"' })
      }

      sendJson(res, 404, { ok: false, error: 'not_found' })
    } catch (error) {
      sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  async start() {
    if (this.server) return { ok: true, url: this.url() }
    this._attachEngine()

    this.server = createServer((req, res) => {
      void this.handleHttp(req, res)
    })

    await new Promise((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(this.port, this.host, () => {
        const addr = this.server.address()
        this.port = typeof addr === 'object' && addr ? addr.port : this.port
        resolve()
      })
    })
    return { ok: true, url: this.url(), port: this.port }
  }

  url() {
    return `http://${this.host}:${this.port}`
  }

  async close() {
    this._detachEngine()
    for (const res of this.clients) {
      try {
        res.end()
      } catch {
        // Ignore already closed stream.
      }
    }
    this.clients.clear()
    if (!this.server) return
    const srv = this.server
    this.server = null
    await new Promise((resolve) => srv.close(() => resolve()))
  }
}
