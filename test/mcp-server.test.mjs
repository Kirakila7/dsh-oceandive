import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'

import { OceanDiveEngine } from '../live/engine.js'
import { MCP_TOOLS, OceanDiveMCPServer } from '../mcp/server.js'

class StubBridge extends EventEmitter {
  constructor() {
    super()
    this.platform = 'darwin'
    this.hudProc = null
  }
  isMacOS() { return true }
  isWindows() { return false }
  async doctor() { return { ok: true, platform: 'darwin', accessibility: true, screenRecording: true, nativeHelper: true } }
  async axTree() { return { ok: true, elements: [{ ref: 't1', role: 'AXButton', title: 'OK', centerX: 100, centerY: 100, secure: false }] } }
  async find(q) { return { ok: true, found: q.toLowerCase().includes('ok'), best: { ref: 't1', title: 'OK', centerX: 100, centerY: 100, secure: false }, matches: [] } }
  async act(cmd) { return { ok: true, verb: cmd.verb, dispatchMs: 2 } }
  async startHUD() { this.hudProc = { pid: 1 }; return { ok: true } }
  sendHUD() { return true }
  stopHUD() { this.hudProc = null; return true }
}

test('MCP server handles initialize, tools/list, and tools/call over JSON-RPC 2.0', async () => {
  const engine = new OceanDiveEngine({ bridge: new StubBridge(), mode: 'dry-run', apiKey: '' })
  const server = new OceanDiveMCPServer({ engine })

  const init = await server.handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
  assert.equal(init.result.serverInfo.name, 'oceandive-live')
  assert.equal(init.result.protocolVersion, '2025-03-26')

  const list = await server.handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  assert.equal(list.result.tools.length, MCP_TOOLS.length)
  assert.ok(list.result.tools.some((t) => t.name === 'oceandive_doctor'))
  assert.ok(list.result.tools.some((t) => t.name === 'oceandive_act'))
  assert.ok(list.result.tools.some((t) => t.name === 'oceandive_draw'))

  const docCall = await server.handleRequest({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'oceandive_doctor', arguments: {} },
  })
  const docPayload = JSON.parse(docCall.result.content[0].text)
  assert.equal(docPayload.ok, true)
  assert.equal(docPayload.readyForDemo, true)

  // MCP cannot bypass dangerous shell command blocking
  const badAct = await server.handleRequest({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'oceandive_act', arguments: { lines: ['type "rm -rf /"'] } },
  })
  const badPayload = JSON.parse(badAct.result.content[0].text)
  assert.equal(badPayload.ok, false)
  assert.equal(badPayload.results[0].blocked, true)
})

test('MCP stdio transport supports both newline-delimited and Content-Length JSON-RPC frames', async () => {
  const engine = new OceanDiveEngine({ bridge: new StubBridge(), mode: 'guide', apiKey: '' })
  const server = new OceanDiveMCPServer({ engine })
  const input = new PassThrough()
  const output = new PassThrough()
  const received = []
  output.setEncoding('utf8')
  output.on('data', (chunk) => {
    for (const line of chunk.split('\n').filter(Boolean)) received.push(JSON.parse(line))
  })
  server.attachStdio(input, output)

  // Newline-delimited request
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'ping' })}\n`)
  // Content-Length framed request
  const body = JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'oceandive_draw', arguments: { lines: ['circle 200 200 24'] } } })
  input.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`)

  await new Promise((r) => setTimeout(r, 30))
  assert.equal(received.length, 2)
  assert.equal(received[0].id, 10)
  assert.equal(received[1].id, 11)
  assert.equal(JSON.parse(received[1].result.content[0].text).count, 1)
})
