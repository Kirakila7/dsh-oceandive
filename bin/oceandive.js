#!/usr/bin/env node
/**
 * OceanDive CLI — Unified C-end entry for macOS & Windows:
 * - 1-click enablement reusing Antigravity Desktop & DSH Desktop subscriptions (zero API key!)
 * - OceanDive Live Studio + capture-excluded native HUD (macOS Swift / Windows UIA)
 * - Zero-dependency stdio MCP server for Antigravity, Claude Code, Codex, and Cursor
 */

import { execFile } from 'node:child_process'
import { OceanDiveEngine } from '../live/engine.js'
import { createDesktopBridge, defaultDataDir } from '../live/desktop-bridge.js'
import { OceanDiveStudioServer } from '../live/studio.js'
import { enableAntigravityPlugin, enableDshPlugin } from '../live/subscriptions.js'
import { OceanDiveMCPServer } from '../mcp/server.js'

const HELP = `OceanDive v1.0.0 — Open-source Skydive Alternative for macOS & Windows
Reuses your Antigravity Desktop / DSH Desktop subscription (zero API key) or streams native Gemini Live audio+video.

Usage:
  oceandive enable [antigravity|dsh|all]  1-click enable in Antigravity Desktop and/or DSH Desktop (reuses subscription!)
  oceandive studio [--port N] [--mode M]  Launch OceanDive Live Studio + capture-excluded native HUD (macOS & Windows)
  oceandive demo                          Zero-API-key interactive showcase (annotations + dry-run + safety gate)
  oceandive doctor [--json]               Check OS permissions, native helper, subscriptions & Gemini Live readiness
  oceandive mcp [--data-dir PATH]         Run zero-dependency stdio MCP server (Antigravity / Codex / Claude / Cursor)
  oceandive build-helper                  Precompile the native macOS Swift helper (macOS only; Windows needs no compile)
  oceandive help                          Show this help

Modes: dry-run (default) | guide | drive | demo
`

function flagValue(args, flag, fallback = null) {
  const idx = args.indexOf(flag)
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith('--')) return args[idx + 1]
  const pref = args.find((a) => a.startsWith(`${flag}=`))
  return pref ? pref.slice(flag.length + 1) : fallback
}

function openBrowser(url) {
  if (process.platform === 'darwin') {
    execFile('/usr/bin/open', [url], () => {})
  } else if (process.platform === 'win32') {
    execFile('cmd.exe', ['/c', 'start', '', url], () => {})
  }
}

async function main() {
  const args = process.argv.slice(2)
  const cmd = args[0] || 'help'
  const dataDir = flagValue(args, '--data-dir', defaultDataDir())
  const bridge = createDesktopBridge({ dataDir })
  const engine = new OceanDiveEngine({
    bridge,
    mode: flagValue(args, '--mode', 'dry-run'),
    model: flagValue(args, '--model', undefined),
  })

  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    process.stdout.write(HELP)
    return
  }

  if (cmd === 'enable') {
    const target = (args[1] || 'all').toLowerCase()
    const results = {}
    if (target === 'antigravity' || target === 'all') {
      results.antigravity = enableAntigravityPlugin()
    }
    if (target === 'dsh' || target === 'all') {
      results.dsh = await enableDshPlugin({ profile: flagValue(args, '--profile', 'desktop') })
    }
    if (Object.keys(results).length === 0) {
      process.stderr.write('Usage: oceandive enable [antigravity|dsh|all]\n')
      process.exitCode = 1
      return
    }
    if (args.includes('--json')) {
      process.stdout.write(`${JSON.stringify(results, null, 2)}\n`)
      return
    }
    for (const [host, res] of Object.entries(results)) {
      if (res.ok) {
        process.stdout.write(`✓ Enabled OceanDive for ${host} (reuses your existing subscription — no API key needed).\n  ${res.nextStep}\n`)
      } else {
        process.stdout.write(`! ${host}: ${res.error}\n`)
      }
    }
    return
  }

  if (cmd === 'doctor') {
    const report = await engine.doctor({ probeOllama: args.includes('--probe-ollama') })
    if (args.includes('--json')) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
    } else {
      const sub = report.subscriptions?.hosts || {}
      process.stdout.write(`OceanDive ${report.version} — ${report.readyForLive ? 'READY FOR GEMINI LIVE' : report.readyForSubscriptionReuse ? 'READY (ZERO-KEY SUBSCRIPTION REUSE)' : 'READY FOR DEMO / DRY-RUN'}\n`)
      process.stdout.write(`Platform: ${report.host.platform}${report.host.osVersion ? ` ${report.host.osVersion}` : ''}\n`)
      process.stdout.write(`Accessibility/UIA: ${report.host.accessibility ? 'ready' : 'not granted'} | Screen Capture: ${report.host.screenRecording ? 'ready' : 'not granted'}\n`)
      process.stdout.write(`Subscriptions detected: Antigravity=${sub.antigravity?.available ? (sub.antigravity.pluginInstalled ? 'enabled' : 'available') : 'no'}, DSH=${sub.dsh?.available ? 'available' : 'no'}, Gemini API Key=${report.hasGeminiKey ? 'yes' : 'no'}\n`)
      if (report.missing.length > 0) {
        process.stdout.write('Next steps:\n')
        for (const item of report.missing) process.stdout.write(`- ${item}\n`)
      }
    }
    return
  }

  if (cmd === 'build-helper') {
    const res = await bridge.ensureHelper({ forceRebuild: true })
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`)
    if (!res.ok) process.exitCode = 1
    return
  }

  if (cmd === 'mcp') {
    const server = new OceanDiveMCPServer({ engine })
    server.attachStdio()
    return
  }

  if (cmd === 'studio' || cmd === 'live' || cmd === 'demo') {
    const port = Number(flagValue(args, '--port', '4920')) || 0
    const mode = cmd === 'demo' ? 'demo' : flagValue(args, '--mode', 'dry-run')
    const recordVisible = args.includes('--record-visible')
    const studio = new OceanDiveStudioServer(engine, { port })
    const started = await studio.start()
    process.stdout.write(`OceanDive Live Studio running at ${started.url}${recordVisible ? ' (HUD record-visible ON)' : ''}\n`)
    if (cmd === 'demo' || recordVisible) {
      await engine.startLive({ mode, withHUD: !args.includes('--no-hud'), recordVisible })
      if (cmd === 'demo') await engine.runDemoScript('OceanDive interactive demo')
    }
    if (!args.includes('--no-open')) {
      openBrowser(started.url)
    }
    const shutdown = async () => {
      engine.stopLive()
      await studio.close()
      process.exit(0)
    }
    process.on('SIGINT', shutdown)
    process.on('SIGTERM', shutdown)
    return
  }

  process.stderr.write(`Unknown command: ${cmd}\n\n${HELP}`)
  process.exitCode = 1
}

main().catch((err) => {
  process.stderr.write(`oceandive error: ${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
})
