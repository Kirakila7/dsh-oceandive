/**
 * OceanDive — One-Click Host Integration & Subscription Quota Reuse.
 *
 * Lets everyday C-end users on macOS & Windows enable OceanDive in 1 click and
 * reuse their existing Antigravity Desktop or DSH Desktop subscription quota
 * with ZERO separate API keys:
 *
 * 1. Antigravity Desktop (`~/.gemini/config/plugins/oceandive/`):
 *    Installs OceanDive as a native Antigravity plugin (`plugin.json` +
 *    `mcp_config.json` + `skills/` + `rules/`). Antigravity's own signed-in
 *    Gemini model calls OceanDive's native macOS/Windows desktop tools directly
 *    — zero GEMINI_API_KEY needed!
 * 2. DSH Desktop (`dsh plugin --profile desktop add ...`):
 *    Installs `dsh-oceandive` into DSH so DSH's own model subscription +
 *    built-in Computer Use run immediately — zero API key needed!
 * 3. Optional CLI subscriptions (`codex`, `claude`) and local `Ollama` (free
 *    offline) are detected read-only (never touches credentials or tokens).
 */

import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const THIS_DIR = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = join(THIS_DIR, '..')

const PLUGIN_COPY_ITEMS = [
  'plugin.json',
  'mcp_config.json',
  'package.json',
  'assets',
  'bin',
  'live',
  'macos',
  'windows',
  'mcp',
  'rules',
  'skills',
  'README.md',
  'LICENSE',
]

async function hasBinary(cmd, platform = process.platform) {
  const checker = platform === 'win32' ? 'where' : 'which'
  try {
    const { stdout } = await execFileAsync(checker, [cmd], { timeout: 2500 })
    return stdout.trim().split(/\r?\n/u)[0] || null
  } catch {
    return null
  }
}

async function checkOllama(url = 'http://127.0.0.1:11434/api/tags') {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 1200)
    const res = await fetch(url, { signal: controller.signal })
    clearTimeout(timer)
    if (!res.ok) return { running: false, models: [] }
    const data = await res.json()
    const models = Array.isArray(data?.models) ? data.models.map((m) => m.name).slice(0, 6) : []
    return { running: true, models }
  } catch {
    return { running: false, models: [] }
  }
}

export function antigravityPluginDir(home = homedir()) {
  return join(home, '.gemini', 'config', 'plugins', 'oceandive')
}

/**
 * Read-only detection of zero-key subscription hosts & optional API providers.
 * Never reads or logs credentials, API keys, or OAuth tokens.
 */
export async function detectSubscriptions({
  home = homedir(),
  platform = process.platform,
  env = process.env,
  probeOllama = false,
} = {}) {
  const [agyBin, dshBin, codexBin, claudeBin] = await Promise.all([
    hasBinary('agy', platform),
    hasBinary('dsh', platform),
    hasBinary('codex', platform),
    hasBinary('claude', platform),
  ])

  const agyConfigDir = join(home, '.gemini', 'config')
  const agyInstalled = Boolean(agyBin || existsSync(agyConfigDir))
  const agyPluginInstalled = existsSync(join(antigravityPluginDir(home), 'plugin.json'))

  const dshConfigDir = join(home, '.dsh')
  const dshInstalled = Boolean(dshBin || existsSync(dshConfigDir))

  const hasGeminiKey = Boolean(env.GEMINI_API_KEY || env.GOOGLE_API_KEY)
  const ollama = probeOllama ? await checkOllama() : { running: false, models: [] }

  const recommended = hasGeminiKey
    ? 'gemini-live'
    : agyInstalled
      ? 'antigravity-subscription'
      : dshInstalled
        ? 'dsh-subscription'
        : ollama.running
          ? 'ollama-local'
          : 'demo'

  return {
    recommended,
    zeroKeyReady: agyInstalled || dshInstalled || Boolean(codexBin) || Boolean(claudeBin) || ollama.running,
    hosts: {
      antigravity: {
        available: agyInstalled,
        cliPath: agyBin,
        pluginInstalled: agyPluginInstalled,
        pluginDir: antigravityPluginDir(home),
        reusesSubscription: true,
        apiKeyRequired: false,
      },
      dsh: {
        available: dshInstalled,
        cliPath: dshBin,
        reusesSubscription: true,
        apiKeyRequired: false,
      },
      codex: {
        available: Boolean(codexBin),
        cliPath: codexBin,
        reusesSubscription: true,
        apiKeyRequired: false,
      },
      claudeCode: {
        available: Boolean(claudeBin),
        cliPath: claudeBin,
        reusesSubscription: true,
        apiKeyRequired: false,
      },
      geminiLive: {
        available: hasGeminiKey,
        apiKeyRequired: true,
        fullDuplexVoiceVideo: true,
      },
      ollama: {
        available: ollama.running,
        models: ollama.models,
        apiKeyRequired: false,
      },
    },
  }
}

/**
 * One-click Antigravity Desktop plugin installation (`~/.gemini/config/plugins/oceandive/`).
 * Antigravity auto-discovers native plugins placed there with no restart required,
 * letting Antigravity's built-in Gemini subscription drive OceanDive via stdio MCP.
 */
export function enableAntigravityPlugin({
  sourceRoot = REPO_ROOT,
  targetDir = antigravityPluginDir(),
} = {}) {
  mkdirSync(targetDir, { recursive: true })
  const copied = []
  for (const rel of PLUGIN_COPY_ITEMS) {
    const src = join(sourceRoot, rel)
    if (!existsSync(src)) continue
    const dst = join(targetDir, rel)
    if (existsSync(dst)) rmSync(dst, { recursive: true, force: true })
    cpSync(src, dst, { recursive: true })
    copied.push(rel)
  }
  return {
    ok: true,
    host: 'antigravity',
    targetDir,
    copied,
    reusesSubscription: true,
    nextStep: 'Open Antigravity Desktop → Customizations → Plugins → OceanDive Live (auto-discovered, no API key required).',
  }
}

/**
 * One-click DSH Desktop bundle installation (`dsh plugin --profile desktop add ...`).
 */
export async function enableDshPlugin({
  spec = 'github:Kirakila7/dsh-oceandive',
  profile = 'desktop',
  platform = process.platform,
} = {}) {
  const dshBin = await hasBinary('dsh', platform)
  if (!dshBin) {
    return {
      ok: false,
      host: 'dsh',
      error: 'DSH CLI (`dsh`) was not found in PATH. In DSH Desktop UI, open Plugins → Add plugin and paste `github:Kirakila7/dsh-oceandive`.',
      manualSpec: spec,
    }
  }
  try {
    const { stdout, stderr } = await execFileAsync(dshBin, ['plugin', '--profile', profile, 'add', spec], {
      timeout: 45_000,
    })
    return {
      ok: true,
      host: 'dsh',
      profile,
      spec,
      reusesSubscription: true,
      stdout: stdout.trim(),
      stderr: stderr.trim(),
      nextStep: 'Enable Computer Use in DSH: Plugins → Built-in plugin settings → Computer use, then start a new session.',
    }
  } catch (error) {
    return {
      ok: false,
      host: 'dsh',
      error: error instanceof Error ? error.message : String(error),
      manualSpec: spec,
    }
  }
}
