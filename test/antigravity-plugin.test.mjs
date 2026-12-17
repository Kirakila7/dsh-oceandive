import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const ALLOWED_PLUGIN_JSON_KEYS = new Set([
  'name',
  'displayName',
  'version',
  'description',
  'logo',
  'suggestedPrompts',
  'author',
  'homepage',
  'repository',
  'disabled',
])

test('Antigravity plugin.json contains only valid documented top-level fields and valid logo/prompts', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'plugin.json'), 'utf8'))
  for (const key of Object.keys(manifest)) {
    assert.ok(ALLOWED_PLUGIN_JSON_KEYS.has(key), `unexpected top-level field in plugin.json: ${key}`)
  }
  assert.equal(manifest.name, 'oceandive')
  assert.equal(manifest.version, '1.0.1')
  assert.ok(typeof manifest.description === 'string' && manifest.description.length > 40)
  assert.equal(manifest.logo, 'assets/logo.svg')
  assert.ok(existsSync(join(ROOT, manifest.logo)), 'plugin logo file exists')
  assert.ok(Array.isArray(manifest.suggestedPrompts) && manifest.suggestedPrompts.length === 3)
  assert.match(manifest.repository, /^https:\/\/github\.com\/Kirakila7\/dsh-oceandive$/u)
})

test('Antigravity mcp_config.json uses ${PLUGIN_ROOT} and ${PLUGIN_DATA} without hardcoded paths', () => {
  const mcp = JSON.parse(readFileSync(join(ROOT, 'mcp_config.json'), 'utf8'))
  assert.ok(mcp.mcpServers && mcp.mcpServers.live)
  assert.equal(mcp.mcpServers.live.command, 'node')
  assert.deepEqual(mcp.mcpServers.live.args, ['${PLUGIN_ROOT}/mcp/server.js', '--data-dir', '${PLUGIN_DATA}'])
})

test('Antigravity skill, rules, macOS Swift helper, Windows PowerShell helper, and C-end installers exist and are well-formed', () => {
  const skill = readFileSync(join(ROOT, 'skills/oceandive/SKILL.md'), 'utf8')
  assert.match(skill, /^---\r?\nname:\s*oceandive\r?\ndescription:/u)
  assert.ok(skill.includes('oceandive_doctor'))
  assert.ok(skill.includes('Antigravity'))
  assert.ok(skill.includes('Windows'))

  const rules = readFileSync(join(ROOT, 'rules/AGENTS.md'), 'utf8')
  assert.ok(!rules.startsWith('---'), 'rules/AGENTS.md must not include YAML frontmatter')
  assert.ok(rules.includes('Safety Gate'))

  const swift = readFileSync(join(ROOT, 'macos/OceanDiveHelper.swift'), 'utf8')
  assert.ok(swift.includes('sharingType') && swift.includes('.none'))
  assert.ok(swift.includes('AXSecureTextField'))

  const ps1 = readFileSync(join(ROOT, 'windows/OceanDiveHelper.ps1'), 'utf8')
  assert.ok(ps1.includes('WDA_EXCLUDEFROMCAPTURE'))
  assert.ok(ps1.includes('IsPassword'))

  assert.ok(existsSync(join(ROOT, 'scripts/install.sh')))
  assert.ok(existsSync(join(ROOT, 'scripts/install.ps1')))
  assert.ok(existsSync(join(ROOT, 'assets/hero-banner.svg')))
})
