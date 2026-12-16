/**
 * OceanDive Live — Native Multimodal Gemini Live API WebSocket client.
 *
 * Implements the real BidiGenerateContent WebSocket protocol with zero npm dependencies
 * (using Node.js 22+ built-in global `WebSocket`):
 * - Native bidirectional audio: 16kHz PCM16LE mic input -> 24kHz PCM16LE voice output
 * - <=1 FPS change-gated screen video streaming (MEDIA_RESOLUTION_LOW)
 * - Context window compression (`slidingWindow`) to surpass the 2-minute A/V cap
 * - Session resumption (`sessionResumption`) to survive the 10-minute / 120s disconnect cap
 * - Server-side VAD with low-latency barge-in (`interrupted: true`)
 * - Semantic tool calling (`act`, `find`, `draw`, `say`, `check`, `mode`) — never raw pixels
 */

import { EventEmitter } from 'node:events'

export const DEFAULT_LIVE_ENDPOINT =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.BidiGenerateContent'

export const DEFAULT_LIVE_MODEL = 'gemini-2.5-flash-native-audio-latest'
export const LIVE_MODEL_PRESETS = [
  { id: 'gemini-2.5-flash-native-audio-latest', label: 'Gemini 2.5 Flash Native Audio (Stable Live)' },
  { id: 'gemini-4-live', label: 'Gemini 4 Live (Preview)' },
  { id: 'gemini-3.1-flash-live-preview', label: 'Gemini 3.1 Flash Live (Preview)' },
]

export const LIVE_SYSTEM_PROMPT = `You are OceanDive, a calm, ultra-responsive voice-and-screen desktop companion on macOS.
You hear the user in real time and see their screen as a live frame stream (~1 fps; the newest frame is the current desktop).

Operating rules:
1. Keep spoken replies concise (1-2 short sentences), natural, and in the user's language (Chinese or English). Never read pixel coordinates aloud.
2. Act as soon as intent is clear — harmless navigation needs no permission.
3. NEVER invent raw pixel coordinates when an element has a visible name. Use semantic targets like click @"Search" or draw circle @"Compose" 30; OceanDive resolves them via the macOS Accessibility tree.
4. Respect the active mode:
   - In "guide" mode: ONLY explain with voice and use draw(lines) (circle, arrow, step, label, answer). Never call act().
   - In "dry-run" mode: call act() to preview where OceanDive would click without touching the real UI.
   - In "drive" mode: use act() for harmless steps, and let OceanDive's local safety gate handle confirmation before sending, deleting, paying, submitting, or entering credentials.
5. If the user interrupts ("stop", "停", "wait", or moves the mouse), stop immediately and yield control.`

export const LIVE_TOOLS = [
  {
    name: 'act',
    description:
      'Execute semantic desktop command lines in order (max 12 per call): click @"target", double @"target", right @"target", move @"target", scroll [@"target"] dx dy, type "text", press KEY (e.g. cmd+t, enter), open "App", url "https://...", wait 300. Use @"description" or @t1 from find instead of pixel coordinates.',
    parameters: {
      type: 'OBJECT',
      properties: {
        lines: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'Semantic action command lines.',
        },
      },
      required: ['lines'],
    },
  },
  {
    name: 'find',
    description: 'Locate a visible UI element on macOS by semantic label via Accessibility tree. Returns ref (t1, t2...) and bounds.',
    parameters: {
      type: 'OBJECT',
      properties: {
        target: { type: 'STRING', description: 'Short visible name or role of the UI element.' },
      },
      required: ['target'],
    },
  },
  {
    name: 'draw',
    description:
      'Draw click-through, capture-excluded visual annotations on the user desktop (never clicks). Lines: circle @"target" 30 | step 1 @"target" "Hint" | label @"target" "Here" | arrow 100 100 @"target" | answer "Short explanation" | clear.',
    parameters: {
      type: 'OBJECT',
      properties: {
        lines: {
          type: 'ARRAY',
          items: { type: 'STRING' },
          description: 'Visual annotation commands.',
        },
      },
      required: ['lines'],
    },
  },
  {
    name: 'say',
    description: 'Show a concise on-screen HUD caption card for information the user should read.',
    parameters: {
      type: 'OBJECT',
      properties: {
        text: { type: 'STRING' },
      },
      required: ['text'],
    },
  },
  {
    name: 'mode',
    description: 'Switch OceanDive mode between drive (act), guide (annotate only), and dry-run (preview only).',
    parameters: {
      type: 'OBJECT',
      properties: {
        mode: { type: 'STRING', enum: ['drive', 'guide', 'dry-run'] },
      },
      required: ['mode'],
    },
  },
]

/** Build the initial Gemini Live BidiGenerateContent `setup` payload. */
export function buildLiveSetupMessage({
  model = DEFAULT_LIVE_MODEL,
  systemInstruction = LIVE_SYSTEM_PROMPT,
  tools = LIVE_TOOLS,
  voiceName = 'Aoede',
  responseModalities = ['AUDIO'],
  mediaResolution = 'MEDIA_RESOLUTION_LOW',
  silenceDurationMs = 300,
  resumptionHandle = null,
  enableCompression = true,
} = {}) {
  const fullModel = model.startsWith('models/') ? model : `models/${model}`
  const setup = {
    model: fullModel,
    generationConfig: {
      responseModalities,
      mediaResolution,
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    tools: [{ functionDeclarations: tools }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    realtimeInputConfig: {
      automaticActivityDetection: {
        disabled: false,
        silenceDurationMs,
      },
    },
  }

  // Prevents hitting the 2-minute combined audio+video context limit.
  if (enableCompression) {
    setup.contextWindowCompression = {
      slidingWindow: {},
    }
  }

  // Enables seamless reconnection past the 10-minute WebSocket / 120s idle cap.
  setup.sessionResumption = resumptionHandle ? { handle: resumptionHandle } : {}

  return { setup }
}

/**
 * Bidirectional Gemini Live WebSocket session manager.
 * Emits: 'ready', 'audio', 'text', 'input_transcript', 'output_transcript',
 *        'interrupted', 'turn_complete', 'tool_call', 'resumption_handle',
 *        'go_away', 'usage', 'error', 'close'
 */
export class GeminiLiveClient extends EventEmitter {
  constructor({
    apiKey,
    model = DEFAULT_LIVE_MODEL,
    endpoint = DEFAULT_LIVE_ENDPOINT,
    voiceName = 'Aoede',
    mediaResolution = 'MEDIA_RESOLUTION_LOW',
    silenceDurationMs = 300,
    maxFps = 1,
    WebSocketImpl = globalThis.WebSocket,
    now = () => Date.now(),
  } = {}) {
    super()
    this.apiKey = apiKey
    this.model = model
    this.endpoint = endpoint
    this.voiceName = voiceName
    this.mediaResolution = mediaResolution
    this.silenceDurationMs = silenceDurationMs
    this.maxFps = maxFps
    this.WebSocketImpl = WebSocketImpl
    this.now = now

    this.ws = null
    this.connected = false
    this.setupDone = false
    this.closing = false
    this.resumptionHandle = null
    this.reconnectCount = 0
    this.lastFrameAt = 0
    this.lastFrameDigest = null
    this.framesSent = 0
    this.framesSkipped = 0
  }

  buildUrl() {
    const sep = this.endpoint.includes('?') ? '&' : '?'
    return `${this.endpoint}${sep}key=${encodeURIComponent(this.apiKey)}`
  }

  async connect() {
    if (!this.apiKey) throw new Error('GEMINI_API_KEY is required to start a Gemini Live session')
    if (typeof this.WebSocketImpl !== 'function') {
      throw new Error('WebSocket implementation unavailable (Node.js 22+ required)')
    }
    this.closing = false
    this.setupDone = false

    return new Promise((resolve, reject) => {
      const ws = new this.WebSocketImpl(this.buildUrl())
      this.ws = ws
      let settled = false

      const finishReject = (err) => {
        if (!settled) {
          settled = true
          reject(err)
        }
      }

      ws.addEventListener('open', () => {
        this.connected = true
        const setupMsg = buildLiveSetupMessage({
          model: this.model,
          voiceName: this.voiceName,
          mediaResolution: this.mediaResolution,
          silenceDurationMs: this.silenceDurationMs,
          resumptionHandle: this.resumptionHandle,
        })
        this._sendJson(setupMsg)
      })

      ws.addEventListener('message', async (event) => {
        try {
          const text = typeof event.data === 'string'
            ? event.data
            : event.data instanceof Blob
              ? await event.data.text()
              : Buffer.from(event.data).toString('utf8')
          const msg = JSON.parse(text)
          this._handleServerMessage(msg)
          if (msg.setupComplete && !settled) {
            settled = true
            resolve()
          }
        } catch (err) {
          this.emit('error', err)
        }
      })

      ws.addEventListener('error', (event) => {
        const err = new Error(event?.message || 'Gemini Live WebSocket error')
        this.emit('error', err)
        finishReject(err)
      })

      ws.addEventListener('close', (event) => {
        this.connected = false
        this.setupDone = false
        const code = event?.code ?? 1000
        const reason = event?.reason ?? ''
        this.emit('close', { code, reason, resumable: Boolean(this.resumptionHandle) && !this.closing })
        finishReject(new Error(`Gemini Live socket closed before setup (${code}${reason ? `: ${reason}` : ''})`))
      })
    })
  }

  _sendJson(obj) {
    if (!this.ws || this.ws.readyState !== 1) return false
    this.ws.send(JSON.stringify(obj))
    return true
  }

  /** Stream base64 PCM16LE audio chunk (16kHz mono). */
  sendAudioBase64(base64Pcm, sampleRate = 16000) {
    if (!this.setupDone) return false
    return this._sendJson({
      realtimeInput: {
        audio: {
          mimeType: `audio/pcm;rate=${sampleRate}`,
          data: base64Pcm,
        },
      },
    })
  }

  /**
   * Stream a JPEG screen frame with <=1 FPS throttling and lightweight diff skip
   * so static screens never waste multimodal video tokens.
   */
  sendScreenFrame(base64Jpeg, { force = false, mimeType = 'image/jpeg' } = {}) {
    if (!this.setupDone || !base64Jpeg) return { sent: false, reason: 'not_ready' }
    const ts = this.now()
    const minInterval = 1000 / Math.max(0.2, this.maxFps)
    if (!force && ts - this.lastFrameAt < minInterval) {
      this.framesSkipped += 1
      return { sent: false, reason: 'throttled' }
    }
    // Cheap constant-time digest: length + head/mid/tail slices
    const len = base64Jpeg.length
    const digest = `${len}:${base64Jpeg.slice(0, 64)}:${base64Jpeg.slice(len >> 1, (len >> 1) + 64)}:${base64Jpeg.slice(-64)}`
    if (!force && digest === this.lastFrameDigest) {
      this.framesSkipped += 1
      return { sent: false, reason: 'unchanged' }
    }
    this.lastFrameAt = ts
    this.lastFrameDigest = digest
    const ok = this._sendJson({
      realtimeInput: {
        video: {
          mimeType,
          data: base64Jpeg,
        },
      },
    })
    if (ok) this.framesSent += 1
    return { sent: ok, reason: ok ? 'sent' : 'socket_closed' }
  }

  /** Send a discrete user text turn. */
  sendText(text) {
    if (!this.setupDone) return false
    return this._sendJson({
      clientContent: {
        turns: [{ role: 'user', parts: [{ text: String(text) }] }],
        turnComplete: true,
      },
    })
  }

  /** Answer one or more Gemini Live `toolCall` requests. */
  sendToolResponses(responses) {
    if (!this.setupDone) return false
    return this._sendJson({
      toolResponse: {
        functionResponses: responses.map((r) => ({
          id: r.id,
          name: r.name,
          response: r.response,
        })),
      },
    })
  }

  async reconnect() {
    this.reconnectCount += 1
    try {
      this.ws?.close?.()
    } catch {
      // Ignore close error on broken socket.
    }
    await this.connect()
  }

  close() {
    this.closing = true
    this.connected = false
    this.setupDone = false
    try {
      this.ws?.close?.()
    } catch {
      // Ignore already-closed socket.
    }
    this.ws = null
  }

  _handleServerMessage(msg) {
    if (msg.setupComplete) {
      this.setupDone = true
      this.emit('ready')
      return
    }

    if (msg.sessionResumptionUpdate?.newHandle) {
      this.resumptionHandle = msg.sessionResumptionUpdate.newHandle
      this.emit('resumption_handle', this.resumptionHandle)
    }

    if (msg.goAway) {
      this.emit('go_away', msg.goAway)
    }

    if (msg.usageMetadata) {
      this.emit('usage', msg.usageMetadata)
    }

    if (msg.toolCall?.functionCalls) {
      for (const call of msg.toolCall.functionCalls) {
        this.emit('tool_call', {
          id: String(call.id ?? ''),
          name: String(call.name ?? ''),
          args: call.args ?? {},
        })
      }
    }

    const sc = msg.serverContent
    if (sc) {
      if (sc.interrupted) {
        this.emit('interrupted')
      }
      if (sc.inputTranscription?.text) {
        this.emit('input_transcript', sc.inputTranscription.text)
      }
      if (sc.outputTranscription?.text) {
        this.emit('output_transcript', sc.outputTranscription.text)
      }
      if (sc.modelTurn?.parts) {
        for (const part of sc.modelTurn.parts) {
          if (part.inlineData?.data && String(part.inlineData.mimeType || '').startsWith('audio/')) {
            this.emit('audio', {
              mimeType: part.inlineData.mimeType,
              data: part.inlineData.data,
            })
          }
          if (typeof part.text === 'string' && part.text.length > 0 && !part.thought) {
            this.emit('text', part.text)
          }
        }
      }
      if (sc.turnComplete) {
        this.emit('turn_complete')
      }
    }
  }
}
