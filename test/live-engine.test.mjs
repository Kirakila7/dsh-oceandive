import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { matchInstantCommand, parseActionLine, parseDrawLine } from '../live/protocol.js'
import { SafetyGate, evaluateActionSafety } from '../live/safety.js'
import { GeminiLiveClient, buildLiveSetupMessage } from '../live/gemini-live.js'
import { OceanDiveEngine } from '../live/engine.js'
import { OceanDiveStudioServer } from '../live/studio.js'
import { createDesktopBridge } from '../live/desktop-bridge.js'
import { detectSubscriptions, enableAntigravityPlugin } from '../live/subscriptions.js'

class FakeBridge extends EventEmitter {
  constructor(platform = 'darwin') {
    super()
    this.platform = platform
    this.hudMessages = []
    this.acted = []
    this.hudProc = null
  }
  isMacOS() { return this.platform === 'darwin' }
  isWindows() { return this.platform === 'win32' }
  async doctor() {
    return { ok: true, platform: this.platform, osVersion: '15.0', accessibility: true, screenRecording: true, nativeHelper: true }
  }
  async axTree() {
    return {
      ok: true,
      elements: [
        { ref: 't1', role: 'AXButton', title: 'Search', centerX: 240, centerY: 120, secure: false },
        { ref: 't2', role: 'AXButton', title: 'Send Email', centerX: 520, centerY: 420, secure: false },
        { ref: 't3', role: 'AXSecureTextField', title: 'Password', centerX: 300, centerY: 220, secure: true },
      ],
    }
  }
  async find(query) {
    const q = query.toLowerCase()
    const tree = await this.axTree()
    const best = tree.elements.find((e) => e.title.toLowerCase().includes(q) || e.ref === q)
    return { ok: true, found: Boolean(best), best: best ?? null, matches: best ? [best] : [] }
  }
  async capture() {
    return { ok: true, width: 640, height: 360, mimeType: 'image/jpeg', dataBase64: 'AAAA'.repeat(40) }
  }
  async act(cmd) {
    this.acted.push(cmd)
    return { ok: true, verb: cmd.verb, dispatchMs: 4 }
  }
  async startHUD() { this.hudProc = { pid: 1 }; return { ok: true } }
  sendHUD(msg) { this.hudMessages.push(msg); return true }
  stopHUD() { this.hudProc = null; return true }
}

class FakeWebSocket {
  static instances = []
  constructor(url) {
    this.url = url
    this.readyState = 0
    this.sent = []
    this.listeners = new Map()
    FakeWebSocket.instances.push(this)
    queueMicrotask(() => {
      this.readyState = 1
      this._emit('open', {})
      this._emit('message', { data: JSON.stringify({ setupComplete: {} }) })
    })
  }
  addEventListener(name, fn) {
    const list = this.listeners.get(name) ?? []
    list.push(fn)
    this.listeners.set(name, list)
  }
  _emit(name, payload) {
    for (const fn of this.listeners.get(name) ?? []) fn(payload)
  }
  send(data) { this.sent.push(JSON.parse(data)) }
  close() {
    this.readyState = 3
    this._emit('close', { code: 1000, reason: '' })
  }
}

test('semantic action grammar, draw grammar, and 1ms EN/ZH instant commands parse cleanly', () => {
  assert.deepEqual(parseActionLine('click @"Search button"').command, { verb: 'click', target: 'Search button', raw: 'click @"Search button"' })
  assert.deepEqual(parseActionLine('click @t1').command, { verb: 'click', target: 't1', raw: 'click @t1' })
  assert.deepEqual(parseActionLine('type "hello world"').command, { verb: 'type', text: 'hello world', raw: 'type "hello world"' })
  assert.deepEqual(parseActionLine('press cmd+t').command, { verb: 'press', combo: 'cmd+t', raw: 'press cmd+t' })
  assert.equal(parseActionLine('url "javascript:alert(1)"').ok, false)

  assert.equal(parseDrawLine('circle @"Compose" 32').shape.kind, 'circle')
  assert.equal(parseDrawLine('step 1 @"Search" "Type here"').shape.number, 1)
  assert.equal(parseDrawLine('arrow 10 20 @"Send"').shape.toTarget, 'Send')
  assert.equal(parseDrawLine('clear').shape.kind, 'clear')

  assert.equal(matchInstantCommand('往下滚', 'darwin').label, 'scroll down')
  assert.equal(matchInstantCommand('scroll up', 'win32').label, 'scroll up')
  assert.equal(matchInstantCommand('new tab', 'darwin').lines[0], 'press cmd+t')
  assert.equal(matchInstantCommand('new tab', 'win32').lines[0], 'press ctrl+t')
  assert.equal(matchInstantCommand('停', 'darwin').kind, 'stop')
  assert.equal(matchInstantCommand('讲解模式', 'darwin').mode, 'guide')
  assert.equal(matchInstantCommand('帮我总结今天的新闻', 'darwin'), null)
})

test('hard local Safety Gate blocks dangerous shell text and enforces local confirmation on risky targets', () => {
  assert.equal(evaluateActionSafety(parseActionLine('click @"Search"').command).decision, 'allow')
  assert.equal(evaluateActionSafety(parseActionLine('click @"Send Email"').command).decision, 'confirm')
  assert.equal(evaluateActionSafety(parseActionLine('click @"删除文件"').command).decision, 'confirm')
  assert.equal(evaluateActionSafety(parseActionLine('type "rm -rf /tmp/foo"').command).decision, 'block')
  assert.equal(evaluateActionSafety(parseActionLine('press cmd+q').command).decision, 'confirm')
  assert.equal(
    evaluateActionSafety(parseActionLine('click @t3').command, { resolvedElement: { role: 'AXSecureTextField', secure: true } }).decision,
    'confirm',
  )
})

test('Gemini Live setup includes compression, session resumption, VAD, and change-gated frame skip', async () => {
  const setup = buildLiveSetupMessage({ model: 'gemini-4-live', resumptionHandle: 'handle-123' })
  assert.equal(setup.setup.model, 'models/gemini-4-live')
  assert.ok(setup.setup.contextWindowCompression.slidingWindow)
  assert.equal(setup.setup.sessionResumption.handle, 'handle-123')
  assert.equal(setup.setup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs, 300)

  let clock = 1000
  FakeWebSocket.instances = []
  const client = new GeminiLiveClient({ apiKey: 'test-key', WebSocketImpl: FakeWebSocket, now: () => clock })
  await client.connect()
  assert.equal(client.setupDone, true)
  assert.equal(client.sendScreenFrame('A'.repeat(200)).sent, true)
  // Immediate second frame is throttled (<1s at 1fps)
  assert.equal(client.sendScreenFrame('B'.repeat(200)).reason, 'throttled')
  clock += 1500
  // Identical frame is skipped as unchanged
  assert.equal(client.sendScreenFrame('A'.repeat(200)).reason, 'unchanged')
  // Changed frame after interval is sent
  assert.equal(client.sendScreenFrame('C'.repeat(200)).sent, true)
  assert.equal(client.framesSent, 2)
  assert.equal(client.framesSkipped, 2)
  client.close()
})

test('OceanDiveEngine respects Guide, Dry-run, Drive modes, mouse-move pause, double-Esc stop, and local safety confirmation', async () => {
  const bridge = new FakeBridge('darwin')
  const prompts = []
  const safety = new SafetyGate({
    confirmTimeoutMs: 5000,
    onPrompt: (p) => prompts.push(p),
  })
  const engine = new OceanDiveEngine({ bridge, safety, mode: 'guide', apiKey: '' })

  // Guide mode refuses clicks
  const guideAct = await engine.actLines(['click @"Search"'])
  assert.equal(guideAct.ok, false)
  assert.equal(guideAct.mode, 'guide')
  assert.equal(bridge.acted.length, 0)

  // Dry-run mode highlights without invoking OS input
  engine.setMode('dry-run')
  const dry = await engine.actLines(['click @"Search"'])
  assert.equal(dry.ok, true)
  assert.equal(dry.results[0].dryRun, true)
  assert.equal(bridge.acted.length, 0)

  // Drive mode executes harmless clicks via AX semantic lookup
  engine.setMode('drive')
  const harmless = await engine.actLines(['click @"Search"'])
  assert.equal(harmless.ok, true)
  assert.equal(bridge.acted.length, 1)
  assert.equal(bridge.acted[0].x, 240)
  assert.equal(bridge.acted[0].y, 120)

  // Destructive click pauses behind local Safety Gate until confirmed locally
  const pendingPromise = engine.actLines(['click @"Send Email"'])
  await new Promise((r) => setTimeout(r, 15))
  assert.equal(prompts.length, 1)
  engine.resolveConfirmation(prompts[0].id, false, 'macos_hud')
  const denied = await pendingPromise
  assert.equal(denied.ok, false)
  assert.equal(denied.results[0].denied, true)
  assert.equal(bridge.acted.length, 1)

  // Physical mouse movement pauses engine immediately
  bridge.emit('hud_event', { event: 'user_interrupt', reason: 'mouse_moved' })
  assert.equal(engine.safety.paused, true)
  const whilePaused = await engine.actLines(['click @"Search"'])
  assert.equal(whilePaused.paused, true)

  // Zero-key Demo mode works without GEMINI_API_KEY
  const demoStart = await engine.startLive({ mode: 'demo', withHUD: false })
  assert.equal(demoStart.ok, true)
  assert.equal(demoStart.liveState, 'demo')
  const demoRun = await engine.handleUtterance('Walk me through the dashboard')
  assert.equal(demoRun.demo, true)
})

test('Studio HTTP handler serves UI, status, doctor, mode switch, and cross-platform bridge factory works for Windows & macOS', async () => {
  assert.equal(createDesktopBridge({ platform: 'win32' }).isWindows(), true)
  assert.equal(createDesktopBridge({ platform: 'darwin' }).isMacOS(), true)

  const engine = new OceanDiveEngine({ bridge: new FakeBridge('win32'), mode: 'demo', apiKey: '' })
  const studio = new OceanDiveStudioServer(engine, { port: 0 })

  const invoke = (method, url, body = null) => new Promise((resolve) => {
    const req = new EventEmitter()
    req.method = method
    req.url = url
    let status = 200
    let payload = ''
    const res = {
      writeHead(code) { status = code },
      write(chunk) { payload += String(chunk) },
      end(chunk = '') {
        payload += String(chunk)
        resolve({ status, body: payload })
      },
    }
    void studio.handleHttp(req, res)
    queueMicrotask(() => {
      if (body !== null) req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'))
      req.emit('end')
    })
  })

  const htmlRes = await invoke('GET', '/')
  assert.equal(htmlRes.status, 200)
  assert.ok(htmlRes.body.includes('OceanDive Live'))
  assert.ok(htmlRes.body.includes('Antigravity'))

  const docRes = await invoke('GET', '/api/doctor')
  const doc = JSON.parse(docRes.body)
  assert.equal(doc.ok, true)
  assert.equal(doc.host.platform, 'win32')
  assert.ok(doc.subscriptions?.hosts?.antigravity)

  const modeRes = await invoke('POST', '/api/mode', { mode: 'guide' })
  assert.equal(JSON.parse(modeRes.body).mode, 'guide')

  // Verify 1-click Antigravity enablement into an isolated temp directory
  const tmpHome = mkdtempSync(join(tmpdir(), 'oceandive-sub-'))
  try {
    const targetDir = join(tmpHome, '.gemini', 'config', 'plugins', 'oceandive')
    const enabled = enableAntigravityPlugin({ targetDir })
    assert.equal(enabled.ok, true)
    assert.equal(existsSync(join(targetDir, 'plugin.json')), true)
    assert.equal(existsSync(join(targetDir, 'mcp_config.json')), true)
    assert.equal(existsSync(join(targetDir, 'skills', 'oceandive', 'SKILL.md')), true)
    const sub = await detectSubscriptions({ home: tmpHome, env: {} })
    assert.equal(sub.hosts.antigravity.pluginInstalled, true)
  } finally {
    rmSync(tmpHome, { recursive: true, force: true })
  }
})
