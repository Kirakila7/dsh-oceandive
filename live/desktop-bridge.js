/**
 * OceanDive Live — Unified Cross-Platform Desktop Bridge (macOS + Windows).
 *
 * - On macOS (`darwin`): uses `MacOSBridge` (zero-dep Apple Swift helper: AXUIElement,
 *   CGEvent, capture-excluded floating HUD pill + click-through annotation canvas).
 * - On Windows (`win32`): uses `WindowsBridge` (zero-dep PowerShell + .NET UI Automation,
 *   Win32 input, `WDA_EXCLUDEFROMCAPTURE` floating HUD + local safety confirm dialog).
 * - On Linux / headless CI: falls back cleanly to Studio / Dry-run mode.
 */

import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { execFile, spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { MacOSBridge, defaultDataDir } from './macos-bridge.js'

const execFileAsync = promisify(execFile)
const THIS_DIR = dirname(fileURLToPath(import.meta.url))
export const WINDOWS_HELPER_PATH = join(THIS_DIR, '..', 'windows', 'OceanDiveHelper.ps1')

export class WindowsBridge extends EventEmitter {
  constructor({
    platform = 'win32',
    dataDir = defaultDataDir(),
    helperScript = WINDOWS_HELPER_PATH,
    shellBin = 'powershell.exe',
  } = {}) {
    super()
    this.platform = platform
    this.dataDir = dataDir
    this.helperScript = helperScript
    this.shellBin = shellBin
    this.hudProc = null
    this.hudReady = false
  }

  isMacOS() {
    return false
  }

  isWindows() {
    return this.platform === 'win32'
  }

  isNativeSupported() {
    return this.isWindows() && existsSync(this.helperScript)
  }

  async ensureHelper() {
    if (!this.isWindows()) return { ok: false, reason: 'non_windows', platform: this.platform }
    if (!existsSync(this.helperScript)) return { ok: false, reason: 'missing_windows_helper' }
    return { ok: true, cached: true, helperScript: this.helperScript }
  }

  async _execHelper(args, timeout = 15_000) {
    if (!this.isNativeSupported()) return { ok: false, reason: 'non_windows' }
    try {
      const { stdout } = await execFileAsync(
        this.shellBin,
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', this.helperScript, ...args],
        { timeout, maxBuffer: 16 * 1024 * 1024 },
      )
      const lines = stdout.trim().split(/\r?\n/u).filter(Boolean)
      const last = lines[lines.length - 1]
      return last ? JSON.parse(last) : { ok: false, error: 'empty Windows helper output' }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async doctor() {
    if (!this.isWindows()) {
      return { ok: true, platform: this.platform, nativeHelper: false, accessibility: false, screenRecording: false }
    }
    const res = await this._execHelper(['doctor'])
    return { ...res, nativeHelper: res.ok === true, helperScript: this.helperScript }
  }

  async axTree(maxElements = 120) {
    if (!this.isWindows()) return { ok: false, reason: 'non_windows', elements: [] }
    return this._execHelper(['ax-tree', '--max', String(maxElements)])
  }

  async find(query) {
    if (!this.isWindows()) return { ok: false, found: false, reason: 'non_windows', matches: [] }
    return this._execHelper(['find', String(query)])
  }

  async capture({ maxWidth = 1280, quality = 0.65 } = {}) {
    if (!this.isWindows()) return { ok: false, reason: 'non_windows' }
    return this._execHelper(['capture', '--max-width', String(maxWidth), '--quality', String(quality)])
  }

  async act(command) {
    if (!this.isWindows()) return { ok: false, reason: 'non_windows' }
    return this._execHelper(['act', JSON.stringify(command)])
  }

  async startHUD() {
    if (!this.isNativeSupported()) return { ok: false, reason: 'non_windows' }
    if (this.hudProc && !this.hudProc.killed) return { ok: true, alreadyRunning: true }

    const child = spawn(
      this.shellBin,
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', this.helperScript, 'hud'],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    )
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
          // Ignore exited process.
        }
      }, 250).unref?.()
    } catch {
      // Ignore error.
    }
    this.hudReady = false
    this.hudProc = null
    return true
  }
}

/** Factory returning the native desktop bridge for macOS, Windows, or Studio fallback. */
export function createDesktopBridge(options = {}) {
  const platform = options.platform ?? process.platform
  if (platform === 'win32') return new WindowsBridge({ ...options, platform })
  return new MacOSBridge({ ...options, platform })
}

export { MacOSBridge, defaultDataDir }
