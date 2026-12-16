import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { PACKAGE_NAME, PLUGIN_ID, VERSION, MODE, SKILL_NAME, COMMAND_NAME, TOOL_STATUS, TOOL_BEGIN, TOOL_END } from '../lib/constants.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

/** Recursively list files (relative POSIX paths), skipping nothing. */
function listFiles(dir = ROOT, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules') continue
    const full = join(dir, name)
    const rel = relative(ROOT, full).replaceAll('\\', '/')
    if (statSync(full).isDirectory()) listFiles(full, out)
    else out.push(rel)
  }
  return out
}

/** Minimal npm `files` matcher: literal files, directory prefixes, and `*` within one segment. */
function coveredByFiles(rel, patterns) {
  const segments = rel.split('/')
  const matchSegment = (pattern, value) => {
    if (!pattern.includes('*')) return pattern === value
    const regex = new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('[^/]*')}$`, 'u')
    return regex.test(value)
  }
  return patterns.some((pattern) => {
    const parts = pattern.split('/')
    if (parts.length > segments.length) return false
    for (let i = 0; i < parts.length; i += 1) {
      if (!matchSegment(parts[i], segments[i])) return false
    }
    return true
  })
}

test('package.json is a publishable DSH bundle with the expected display/runtime exports', () => {
  assert.equal(manifest.name, PACKAGE_NAME)
  assert.equal(manifest.version, VERSION)
  assert.notEqual(manifest.private, true)
  assert.equal(manifest.type, 'module')
  assert.equal(manifest.license, 'MIT')
  assert.match(manifest.repository.url, /github\.com\/Kirakila7\/dsh-oceandive/u)
  assert.equal(manifest.engines.dsh, '^0.3.0-rc.2')
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(manifest.dsh.client.platform, 'web')
  assert.equal(manifest.dsh.client.immediately, true)
  assert.ok(Array.isArray(manifest.dsh.client.inject) && manifest.dsh.client.inject.length > 0)
  for (const pkg of manifest.dsh.client.inject) assert.ok(pkg.startsWith('@deepseek-ai/'), `client inject ${pkg}`)
  assert.equal(manifest.exports['.'], './index.js')
  assert.equal(manifest.exports['./client'], './client.js')
  assert.equal(manifest.exports['./locale/*.json'], './locale/*.json')
  assert.equal(manifest.exports['./icon'], './icon.svg')
  for (const target of Object.values(manifest.exports)) {
    if (target.includes('*')) continue
    assert.ok(existsSync(join(ROOT, target)), `export target exists: ${target}`)
  }
  assert.ok(Array.isArray(manifest.files))
  for (const required of ['index.js', 'client.js', 'lib', 'cordis.patch.yml', 'locale/*.json', 'docs', 'icon.svg', 'LICENSE', 'README.md', 'README.zh.md', 'DESIGN.md', 'VERIFICATION.md', 'CHANGELOG.md']) {
    assert.ok(manifest.files.includes(required), `files includes ${required}`)
  }
  // Every shipped file (package.json is always packed by npm) is covered.
  const files = listFiles()
  for (const rel of files) {
    if (rel === 'package.json' || rel === '.gitignore' || rel.endsWith('.tgz')) continue
    assert.ok(coveredByFiles(rel, manifest.files), `files does not cover ${rel}`)
  }
  for (const expected of ['index.js', 'client.js', 'cordis.patch.yml', 'icon.svg', 'locale/en.json', 'locale/zh.json', 'docs/DETAIL.md', 'docs/DETAIL.zh.md', 'docs/preview.svg', 'README.md', 'README.zh.md', 'DESIGN.md', 'VERIFICATION.md', 'CHANGELOG.md', 'LICENSE', '.github/workflows/test.yml']) {
    assert.ok(files.includes(expected), `missing deliverable ${expected}`)
  }
})

test('cordis.patch.yml inserts exactly the OceanDive row and overrides nothing', () => {
  const patch = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /^- insert:/mu)
  assert.match(patch, /id: oceandive/mu)
  assert.match(patch, /name: 'dsh-oceandive'/mu)
  assert.ok(!/override|remove:|disabled:/u.test(patch.replace(/^\s*#.*$/gmu, '')), 'patch should only insert')
  const rows = [...patch.matchAll(/^\s+-\s+id:\s*(\S+)/gmu)].map((match) => match[1])
  assert.deepEqual(rows, [PLUGIN_ID])
  assert.equal(PLUGIN_ID, 'oceandive')
  assert.equal(SKILL_NAME, 'dsh-oceandive')
  assert.equal(COMMAND_NAME, 'oceandive')
  assert.deepEqual([TOOL_STATUS, TOOL_BEGIN, TOOL_END], ['oceandive_status', 'oceandive_begin', 'oceandive_end'])
  assert.equal(MODE, 'oceandive')
})

test('locale files carry localized display metadata and valid detail documents', () => {
  const en = JSON.parse(readFileSync(join(ROOT, 'locale/en.json'), 'utf8'))
  const zh = JSON.parse(readFileSync(join(ROOT, 'locale/zh.json'), 'utf8'))
  for (const [lang, locale] of [['en', en], ['zh', zh]]) {
    assert.equal(typeof locale.meta.title, 'string')
    assert.equal(locale.meta.title, 'OceanDive')
    assert.ok(locale.meta.description.length > 120, `${lang} description explains capability, usage, and limits`)
    assert.equal(typeof locale.meta.detail, 'string')
    const detailPath = join(ROOT, locale.meta.detail)
    assert.ok(existsSync(detailPath), `${lang} detail exists: ${locale.meta.detail}`)
    const lines = readFileSync(detailPath, 'utf8').split(/\r?\n/u).filter((line) => line.trim().length > 0)
    assert.equal(lines.length, 1, `${lang} detail must be exactly one image line`)
    const match = /^!\[([^\]]+)\]\(([^)]+)\)$/u.exec(lines[0])
    assert.ok(match, `${lang} detail line is a Markdown image with alt text`)
    assert.ok(match[1].trim().length > 10, `${lang} alt text is meaningful`)
    assert.ok(!match[2].includes('/') && !match[2].includes('\\'), `${lang} image is beside the document`)
    assert.ok(existsSync(join(ROOT, 'docs', match[2])), `${lang} detail image exists: ${match[2]}`)
    assert.ok(match[2].endsWith('.svg'))
  }
  assert.notEqual(en.meta.description, zh.meta.description)
  assert.equal(zh.meta.detail, 'docs/DETAIL.zh.md')
  assert.equal(en.meta.detail, 'docs/DETAIL.md')
  // The declared detail path is inside docs/ and covered by "docs".
  assert.ok(coveredByFiles('docs/DETAIL.zh.md', manifest.files))
  // Detail pages stay well under the default 1 MiB limit.
  for (const name of ['docs/DETAIL.md', 'docs/DETAIL.zh.md']) {
    assert.ok(statSync(join(ROOT, name)).size < 1024 * 1024)
  }
})

/** Tiny XML well-formedness check for the self-contained SVGs (comments and self-closing tags supported). */
function checkXml(text, label) {
  const body = text.replace(/<!--[\s\S]*?-->/gu, '')
  const stack = []
  let index = 0
  while (index < body.length) {
    const open = body.indexOf('<', index)
    if (open === -1) break
    const close = body.indexOf('>', open)
    assert.ok(close !== -1, `${label}: unterminated tag at ${open}`)
    const tag = body.slice(open + 1, close).trim()
    index = close + 1
    if (tag.startsWith('?') || tag.startsWith('!')) continue
    const closing = tag.startsWith('/')
    const name = (closing ? tag.slice(1) : tag).split(/[\s/]/u)[0]
    assert.ok(name.length > 0, `${label}: empty tag name`)
    if (closing) {
      assert.equal(stack.pop(), name, `${label}: mismatched closing tag </${name}>`)
    } else if (!tag.endsWith('/')) {
      stack.push(name)
    }
  }
  assert.deepEqual(stack, [], `${label}: unclosed tags ${stack.join(', ')}`)
}

function checkArtwork(file, { width, height }) {
  const text = readFileSync(join(ROOT, file), 'utf8')
  assert.ok(statSync(join(ROOT, file)).size <= 256 * 1024, `${file} within the icon size limit`)
  checkXml(text, file)
  assert.match(text, /^<svg\b/u)
  assert.match(text, new RegExp(`width="${width}"`, 'u'), `${file} width`)
  assert.match(text, new RegExp(`height="${height}"`, 'u'), `${file} height`)
  assert.match(text, new RegExp(`viewBox="0 0 ${width} ${height}"`, 'u'), `${file} viewBox`)
  for (const forbidden of ['<script', '<style', '<foreignObject', '<text', '<image', '<animate', '<set ', '<use ', 'onload=', 'onclick=', 'onmouseover=', 'javascript:']) {
    assert.ok(!text.toLowerCase().includes(forbidden.toLowerCase()), `${file} must not contain ${forbidden}`)
  }
  assert.ok(!/@import|font-family|<font/u.test(text), `${file} must not rely on fonts or imports`)
  // No remote resources; only the SVG namespace URL may contain http(s).
  const urls = [...text.matchAll(/https?:\/\/[^\s"'<>)]+/gu)].map((match) => match[0])
  for (const url of urls) assert.equal(url, 'http://www.w3.org/2000/svg', `${file}: remote URL ${url}`)
  assert.ok(!/(?:href|src)\s*=\s*["'](?!#)/u.test(text), `${file}: no external href/src`)
  // Every url(#id) reference resolves to a local id; every id is unique.
  const ids = [...text.matchAll(/\sid="([^"]+)"/gu)].map((match) => match[1])
  assert.equal(new Set(ids).size, ids.length, `${file}: ids are unique`)
  for (const match of text.matchAll(/url\(#([^)]+)\)/gu)) {
    assert.ok(ids.includes(match[1]), `${file}: unresolved paint reference #${match[1]}`)
  }
  return text
}

test('icon and feature image are self-contained, original SVG artwork without text or remote resources', () => {
  const icon = checkArtwork('icon.svg', { width: 36, height: 36 })
  assert.ok(icon.includes('linearGradient'), 'icon uses the restrained blue gradient family')
  assert.ok(icon.includes('cursor') || icon.includes('Cursor'), 'icon subject includes the cursor payload')
  const preview = checkArtwork('docs/preview.svg', { width: 640, height: 300 })
  assert.ok(preview.includes('oceandive') || preview.includes('OceanDive'), 'feature image is specific to OceanDive')
  // A single feature image per bundle; language variants share it.
  const docs = listFiles().filter((rel) => rel.startsWith('docs/') && !rel.endsWith('.md'))
  assert.deepEqual(docs, ['docs/preview.svg'])
  assert.ok(statSync(join(ROOT, 'icon.svg')).size <= 256 * 1024)
  assert.ok(statSync(join(ROOT, 'docs/preview.svg')).size <= 5 * 1024 * 1024)
})

test('no template copy or unrelated project content leaked into the bundle', () => {
  // Tests and the verification record may name the strings they guard against;
  // only shipped runtime, display, and user-facing documentation is scanned.
  const files = listFiles().filter((rel) => !rel.startsWith('test/')
    && rel !== 'docs/VERIFICATION.md'
    && /\.(js|mjs|json|md|yml|svg)$/u.test(rel))
  const text = files.map((rel) => readFileSync(join(ROOT, rel), 'utf8')).join('\n')
  for (const leftover of ['my-decoration', 'Composer decoration', 'blue circle below', 'skydive-dsh-plugin', 'dsh-skydive-lite', 'skydive-lite', 'Matsuhama', 'toy-cat-town', 'case564', '@local/skydive-lite']) {
    assert.ok(!text.includes(leftover), `unexpected leftover: ${leftover}`)
  }
  // No credentials or personal Host paths.
  assert.ok(!/sk-[A-Za-z0-9_-]{16,}/u.test(text), 'bundle should not embed an API key')
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{12,}/u.test(text), 'bundle should not embed a bearer token')
  assert.ok(!/C:\\Users\\/u.test(text), 'bundle should not embed a Windows user path')
  assert.ok(!/\/Users\/[A-Za-z0-9._-]+\//u.test(text), 'bundle should not embed a macOS user path')
})

test('bundle docs exist and cover installation, limits, and verification', () => {
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8')
  const readmeZh = readFileSync(join(ROOT, 'README.zh.md'), 'utf8')
  const design = readFileSync(join(ROOT, 'DESIGN.md'), 'utf8')
  for (const phrase of ['Install', 'Computer Use', 'Limitations', 'Verification', 'License']) {
    assert.ok(readme.includes(phrase), `README should cover ${phrase}`)
  }
  for (const phrase of ['安装', 'Computer Use', '限制', '验证']) {
    assert.ok(readmeZh.includes(phrase), `README.zh should cover ${phrase}`)
  }
  for (const phrase of ['Architecture', 'session', 'Limitations', 'turn-based']) {
    assert.ok(design.includes(phrase), `DESIGN should cover ${phrase}`)
  }
  assert.ok(readme.length > 1200)
  assert.ok(readmeZh.length > 1200)
  assert.ok(design.length > 1200)
})
