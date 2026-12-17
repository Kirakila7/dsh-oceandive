/**
 * OceanDive Live — macOS Native Helper Compiler & Bridge.
 *
 * Compiles `macos/OceanDiveHelper.swift` on demand using Apple's built-in `swiftc`
 * (zero Xcode, zero Homebrew, zero npm packages) and caches the native binary in
 * `<dataDir>/bin/oceandive-helper` (invalidated automatically when source hash changes).
 *
 * On non-macOS hosts or environments without `swiftc`, degrades cleanly to a
 * cross-platform dry-run/stub driver so unit tests and MCP introspection still work.
 */

import { EventEmitter } from 'node:events'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFile, spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const THIS_DIR = dirname(fileURLToPath(import.meta.url))
export const SWIFT_SOURCE_PATH = join(THIS_DIR, '..', 'macos', 'OceanDiveHelper.swift')

export function defaultDataDir() {
  return process.env.OCEANDIVE_DATA_DIR || join(homedir(), '.oceandive')
}

export class MacOSBridge extends EventEmitter {
  constructor({
    platform = process.platform,
    dataDir = defaultDataDir(),
    swiftSource = SWIFT_SOURCE_PATH,
  } = {}) {
    super()
    this.platform = platform
    this.dataDir = dataDir
    this.swiftSource = swiftSource
    this.binDir = join(this.dataDir, 'bin')
    this.binPath = join(this.binDir, 'oceandive-helper')
    this.hashPath = join(this.binDir, 'oceandive-helper.sha256')
    this.hudProc = null
    this.hudReady = false
  }

  isMacOS() {
    return this.platform === 'darwin'
  }

  sourceHash() {
    if (!existsSync(this.swiftSource)) return null
    return createHash('sha256').update(readFileSync(this.swiftSource)).digest('hex')
  }

  isHelperCompiled() {
    if (!existsSync(this.binPath) || !existsSync(this.hashPath)) return false
    const current = this.sourceHash()
    if (!current) return false
    try {
      return readFileSync(this.hashPath, 'utf8').trim() === current
    } catch {
      return false
    }
  }

  async ensureHelper({ forceRebuild = false } = {}) {
    if (!this.isMacOS()) {
      return { ok: false, reason: 'non_macos', platform: this.platform }
    }
    if (!forceRebuild && this.isHelperCompiled()) {
      return { ok: true, cached: true, binPath: this.binPath }
    }
    if (!existsSync(this.swiftSource)) {
      return { ok: false, reason: 'missing_swift_source', swiftSource: this.swiftSource }
    }
    mkdirSync(this.binDir, { recursive: true })
    const modCacheDir = join(this.dataDir, 'swift-module-cache')
    mkdirSync(modCacheDir, { recursive: true })
    const started = Date.now()
    try {
      await execFileAsync(
        'swiftc',
        [
          '-Onone',
          '-module-cache-path', modCacheDir,
          '-framework', 'AppKit',
          '-framework', 'ApplicationServices',
          '-framework', 'CoreGraphics',
          '-framework', 'Carbon',
          this.swiftSource,
          '-o', this.binPath,
        ],
        { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 },
      )
      const hash = this.sourceHash()
      if (hash) writeFileSync(this.hashPath, `${hash}\n`, 'utf8')
      return { ok: true, cached: false, binPath: this.binPath, buildMs: Date.now() - started }
    } catch (error) {
      return {
        ok: false,
        reason: 'swiftc_failed',
        error: error instanceof Error ? error.message : String(error),
        stderr: error?.stderr ? String(error.stderr).slice(0, 800) : '',
      }
    }
  }

  async _execHelper(args, timeout = 15_000) {
    const built = await this.ensureHelper()
    if (!built.ok) return built
    try {
      const { stdout } = await execFileAsync(this.binPath, args, {
        timeout,
        maxBuffer: 16 * 1024 * 1024,
      })
      const lines = stdout.trim().split(/\r?\n/u).filter(Boolean)
      const last = lines[lines.length - 1]
      return last ? JSON.parse(last) : { ok: false, error: 'empty helper output' }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async doctor() {
    if (!this.isMacOS()) {
      return {
        ok: true,
        platform: this.platform,
        nativeHelper: false,
        accessibility: false,
        screenRecording: false,
        note: 'Native Swift HUD & AX helper runs on macOS 14+; non-macOS platforms run in Studio/Dry-run mode.',
      }
    }
    const res = await this._execHelper(['doctor'])
    return { ...res, nativeHelper: res.ok === true, binPath: this.binPath }
  }

  async axTree(maxElements = 120) {
    if (!this.isMacOS()) return { ok: false, reason: 'non_macos', elements: [] }
    return this._execHelper(['ax-tree', '--max', String(maxElements)])
  }

  async find(query) {
    if (!this.isMacOS()) return { ok: false, found: false, reason: 'non_macos', matches: [] }
    return this._execHelper(['find', String(query)])
  }

  async capture({ maxWidth = 1280, quality = 0.65 } = {}) {
    if (!this.isMacOS()) return { ok: false, reason: 'non_macos' }
    return this._execHelper(['capture', '--max-width', String(maxWidth), '--quality', String(quality)])
  }

  async act(command) {
    if (!this.isMacOS()) return { ok: false, reason: 'non_macos' }
    return this._execHelper(['act', JSON.stringify(command)])
  }

  /** Start the capture-excluded native floating HUD + global input monitor daemon. */
  async startHUD({ recordVisible = false } = {}) {
    if (!this.isMacOS()) return { ok: false, reason: 'non_macos' }
    if (this.hudProc && !this.hudProc.killed) return { ok: true, alreadyRunning: true }
    const built = await this.ensureHelper()
    if (!built.ok) return built

    const env = recordVisible || process.env.OCEANDIVE_HUD_RECORDABLE === '1'
      ? { ...process.env, OCEANDIVE_HUD_RECORDABLE: '1' }
      : process.env
    const child = spawn(this.binPath, ['hud'], { stdio: ['pipe', 'pipe', 'pipe'], env })
    this.hudProc = child
    let buf = ''

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      buf += chunk
      let nl
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim()
        buf = buf.slice(nl + 1)
        if (!line) continue
        try {
          const msg = JSON.parse(line)
          if (msg.event === 'hud_ready') this.hudReady = true
          this.emit('hud_event', msg)
        } catch {
          // Ignore malformed stdout lines.
        }
      }
    })

    child.on('exit', (code) => {
      this.hudReady = false
      this.hudProc = null
      this.emit('hud_exit', { code })
    })

    return { ok: true, started: true, pid: child.pid }
  }

  sendHUD(payload) {
    if (!this.hudProc || this.hudProc.killed || !this.hudProc.stdin.writable) return false
    try {
      this.hudProc.stdin.write(`${JSON.stringify(payload)}\n`)
      return true
    } catch {
      return false
    }
  }

  stopHUD() {
    if (!this.hudProc) return false
    try {
      this.sendHUD({ op: 'quit' })
      setTimeout(() => {
        try {
          this.hudProc?.kill?.('SIGTERM')
        } catch {
          // Ignore already exited process.
        }
      }, 250).unref?.()
    } catch {
      // Ignore shutdown error.
    }
    this.hudReady = false
    this.hudProc = null
    return true
  }
}
