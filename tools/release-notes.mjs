#!/usr/bin/env node
// Release notes. Publish (tools/release.mjs) makes first notes (commit subjects); GitHub Actions (.github/workflows/release-notes.yml)
// replaces them with English notes written by OpenAI once release is up. Node built-ins + git (+ gh for --update) only.
//
//   node tools/release-notes.mjs <tag>             Show notes made from commit subjects (no AI)
//   node tools/release-notes.mjs <tag> --ai        Write English notes with OpenAI
//   --update             Replace GitHub release body with made notes (gh release edit; GH_TOKEN in Actions)
//   --repo <owner/name>  Repo holding release (default GITHUB_REPOSITORY, else UPDATE_REPO in src/js/app-update.js)
//   --out <file>          Also write notes to file
//   --show-input          With --ai, show only text sent to OpenAI and exit (check without key)
// Env vars: OPENAI_API_KEY (required; secret OPEN_AI_API_KEY in Actions), OPENAI_MODEL (default DEFAULT_MODEL),
//   OPENAI_BASE_URL (default https://api.openai.com/v1), OFFIDIA_GH (gh to use; .js · .mjs run via node — for tests)
//
// Range: between this release's source commit and source commit of highest v-tag below this version (previous release).
//   Source commit = parent of release commit tag points to (tree containing offidia.html). No tag yet (during Publish): HEAD.
// Sent to OpenAI: commit subjects · bodies in range, changed-file stats, newly added/changed English screen text (added lines in src/js/i18n-en.js).
//   Code bodies are not sent. Notes also show in app update dialog, so prompt asks for "### heading" and "- list" lines only (updNotesEl in app-update.js).
// Failure: --ai without key only warns in Actions and keeps notes (exit 0); manual runs stop.
//   Failed OpenAI call exits 1 (shown as failure in Actions). Notes unchanged.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_MODEL = 'gpt-6.1-terra' // 2026-12: gpt-5-mini ended 2026-12-11. Override with repo variable OPENAI_MODEL
export const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/
/** 1 if a newer than b, 0 if equal, -1 if older (both must be SEMVER-shaped) */
export function verCmp(a, b) {
  const x = SEMVER.exec(a), y = SEMVER.exec(b)
  for (let i = 1; i <= 3; i++) if (+x[i] !== +y[i]) return +x[i] > +y[i] ? 1 : -1
  if ((x[4] || '') === (y[4] || '')) return 0
  return !x[4] ? 1 : !y[4] ? -1 : x[4] > y[4] ? 1 : -1
}

function git(args, { root = ROOT, allowFail = false } = {}) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20, windowsHide: true })
  if (r.error || r.status !== 0) {
    if (allowFail) return null
    throw new Error(`git ${args.join(' ')} Failure: ${(r.error && r.error.message) || (r.stderr || '').trim()}`)
  }
  return r.stdout.replace(/\n$/, '')
}
/** Tag or commit → source commit. Parent if release commit (tree holds built offidia.html) */
export function sourceOf(ref, root = ROOT) {
  const c = git(['rev-parse', '--verify', `${ref}^{commit}`], { root })
  const built = git(['ls-tree', '--name-only', c, 'offidia.html'], { root }) === 'offidia.html'
  return built ? git(['rev-parse', `${c}^1`], { root }) : c
}
/** Highest v-tag below version (null if none). Local tags of this repo only */
export function previousTag(version, root = ROOT) {
  const tags = git(['tag', '-l', 'v*'], { root }).split('\n').map((t) => t.trim()).filter((t) => SEMVER.test(t) && verCmp(t, version) < 0)
  return tags.sort(verCmp).pop() || null
}
/** Commits from..to (newest first) [{ hash, subject, body }]. Merge and release: commits excluded. from null → all up to to */
export function commitsBetween(from, to, root = ROOT) {
  const out = git(['log', '--no-merges', '--format=%x1e%h%x1f%s%x1f%b', from ? `${from}..${to}` : to], { root })
  return out.split('\x1e').filter((s) => s.trim()).map((s) => { const [hash, subject, body] = s.split('\x1f'); return { hash, subject: subject.trim(), body: (body || '').trim() } })
    .filter((c) => !/^release:/i.test(c.subject))
}
/** Notes from commit subjects (Publish uses when creating release; Actions soon replaces with English notes) */
export function plainNotes(commits, { first = false, prev = '' } = {}) {
  if (first) return 'First release. Download offidia.html and open it in Chrome or Edge.\n'
  const groups = { feat: [], fix: [], other: [] }
  for (const c of commits) {
    const m = /^(\w+)(?:\([^)]*\))?!?:\s*(.+)$/.exec(c.subject)
    groups[m && (m[1] === 'feat' || m[1] === 'fix') ? m[1] : 'other'].push('- ' + (m ? m[2] : c.subject))
  }
  const lines = []
  for (const [k, title] of [['feat', 'New'], ['fix', 'Fixed'], ['other', 'Other']]) if (groups[k].length) lines.push(`### ${title}`, ...groups[k], '')
  if (!lines.length) lines.push(`No changes since ${prev}.`)
  return lines.join('\n').trimEnd() + '\n'
}

// ---- OpenAI ----
const SYSTEM = `You write the release notes for offidia, a note-taking app that is a single HTML file: the document, the viewer and the editor live in one file that saves into itself (in Chrome and Edge) and works offline. It has blocks, databases with many views, comments, version history, import and export, cloud saving and more.

Write the notes in English for the people who use the app, from the material you are given: commit messages (mostly in Korean), the list of changed files, and new or changed English UI strings.

Format. The notes are shown on GitHub and inside the app, and the app only understands two kinds of lines:
- Section headings written as "### " lines, in this order and only when they have content: "### New", "### Improved", "### Fixed", "### Under the hood". For a first release, use a single "### Highlights" section instead.
- Under each heading, "- " bullet lines, one sentence each.
Use plain text only: no title line, no version number, no links, no images, no tables, no HTML, no code blocks, no bold or italics.

Content:
- Say what people can now do or what now behaves differently, not how it was built.
- Merge commits that belong to the same change into one bullet.
- Put changes with no visible effect for users (refactoring, tests, build, release tooling) under "### Under the hood", at most three bullets, or leave them out.
- When you name a button, menu or setting, use its label from the English UI strings.
- Do not mention commit hashes, file names, function names or people.
- Do not invent anything the material does not support.
- At most 20 bullets in total.`

const cap = (s, n) => (s.length > n ? s.slice(0, n) + '\n…(truncated)' : s)
/** Text sent to OpenAI */
export function aiInput({ version, prevTag, from, to, commits }, root = ROOT) {
  const L = [`offidia version: ${version}`, `previous release: ${prevTag || 'none (this is the first release)'}`, '', '## Commits (newest first)']
  for (const c of commits) {
    L.push(`- ${c.subject}`)
    if (c.body) L.push(...cap(c.body, 1500).split('\n').map((l) => '    ' + l))
  }
  if (!commits.length) L.push('(none)')
  const base = from || '4b825dc642cb6eb9a060e54bf8d69288fbee4904' // First release: compare against git empty tree
  const stat = git(['diff', '--stat=110', '--stat-count=80', base, to], { root, allowFail: true })
  L.push('', '## Changed files', stat == null ? '(unknown)' : stat || '(no file changes)')
  if (from) {
    const added = (git(['diff', '-U0', from, to, '--', 'src/js/i18n-en.js'], { root, allowFail: true }) || '').split('\n')
      .filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => l.slice(1).trim()).filter((l) => /^'/.test(l))
    L.push('', '## New or changed English UI strings (Korean source → English)', added.length ? cap(added.join('\n'), 12000) : '(none)')
  }
  return cap(L.join('\n'), 60000)
}
/** Model output → notes: strip fences · heading lines, trim length */
export function cleanNotes(text) {
  let t = String(text || '').replace(/\r\n?/g, '\n').trim()
  const fence = /^```[\w-]*\n([\s\S]*?)\n```$/.exec(t)
  if (fence) t = fence[1].trim()
  t = t.split('\n').filter((l) => !/^#{1,2}\s/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim() // Drop # heading · ## version lines (release title already exists)
  if (t.length < 10 || !/^(###\s|-\s)/m.test(t)) throw new Error('OpenAI returned text not in Note shape:\n' + cap(t, 500))
  return t.slice(0, 19000) + '\n'
}
/** Write notes via Chat Completions. Retry 429 · 5xx · network errors twice more */
export async function aiNotes(input, { key, model = DEFAULT_MODEL, base = 'https://api.openai.com/v1' } = {}) {
  const url = base.replace(/\/+$/, '') + '/chat/completions'
  const body = JSON.stringify({ model, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: input }] })
  let last = null
  for (const wait of [0, 5000, 15000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait))
    let res
    try {
      res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(180000) })
    } catch (e) { last = new Error(`OpenAI failed to connect to: ${e.message}`); continue }
    const text = await res.text()
    if (res.ok) {
      let j = null
      try { j = JSON.parse(text) } catch { throw new Error('OpenAI Response is not JSON: ' + cap(text, 300)) }
      return cleanNotes(j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content)
    }
    let msg = text
    try { msg = JSON.parse(text).error.message } catch { /* keep text as-is */ }
    last = new Error(`OpenAI Error ${res.status} (${model}): ${cap(String(msg), 500)}`)
    if (res.status !== 429 && res.status < 500) break // Key · model-name errors etc. stay same on retry
  }
  throw last
}

// ---- Command line ----
async function main() {
  const args = process.argv.slice(2)
  const opt = { tag: '', ai: false, update: false, repo: '', out: '', showInput: false }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--ai') opt.ai = true
    else if (a === '--update') opt.update = true
    else if (a === '--show-input') opt.showInput = true
    else if (a === '--repo' && args[i + 1]) opt.repo = args[++i]
    else if (a === '--out' && args[i + 1]) opt.out = path.resolve(args[++i])
    else if (!a.startsWith('--') && !opt.tag) opt.tag = a
    else die(`Unknown option: ${a}`, 2)
  }
  if (!SEMVER.test(opt.tag)) die('Please give a release tag (e.g.: v1.4.41).', 2)
  const tag = opt.tag.startsWith('v') ? opt.tag : 'v' + opt.tag, version = tag.slice(1)
  const inActions = process.env.GITHUB_ACTIONS === 'true'
  const repo = opt.repo || process.env.GITHUB_REPOSITORY || (/\nconst UPDATE_REPO = '([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'src/js/app-update.js'), 'utf8')) || [])[1]

  const to = sourceOf(tag)
  const prevTag = previousTag(version)
  const from = prevTag ? sourceOf(prevTag) : null
  const commits = commitsBetween(from, to)
  console.log(`${tag}: source ${to.slice(0, 7)}, previous release ${prevTag || 'none'}${from ? ` (${from.slice(0, 7)})` : ''}, commits ${commits.length}`)

  let notes
  if (!opt.ai) notes = plainNotes(commits, { first: !prevTag, prev: prevTag })
  else {
    const input = aiInput({ version, prevTag, from, to, commits })
    if (opt.showInput) { console.log('\n' + input); return }
    const key = (process.env.OPENAI_API_KEY || '').trim()
    if (!key) {
      if (inActions) { console.log('::warning title=Release notes::OPENAI_API_KEY is empty (secret OPEN_AI_API_KEY). Keeping notes as-is.'); return }
      die('OPENAI_API_KEY Environment variable is missing.')
    }
    const model = (process.env.OPENAI_MODEL || '').trim() || DEFAULT_MODEL
    console.log(`OpenAI (${model}) writing English notes…`)
    notes = await aiNotes(input, { key, model, base: (process.env.OPENAI_BASE_URL || '').trim() || undefined })
  }
  console.log('\n' + notes)
  if (opt.out) fs.writeFileSync(opt.out, notes)
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${tag} release notes\n\n${notes}\n`)
  if (opt.update) {
    const file = opt.out || path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-notes-')), 'notes.md')
    if (!opt.out) fs.writeFileSync(file, notes)
    const gh = process.env.OFFIDIA_GH || 'gh'
    const [cmd, pre] = /\.m?js$/i.test(gh) ? [process.execPath, [gh]] : [gh, []]
    const r = spawnSync(cmd, [...pre, 'release', 'edit', tag, '--repo', repo, '--notes-file', file], { encoding: 'utf8', windowsHide: true })
    if (r.error || r.status !== 0) die(`Could not update release body: ${(r.error && r.error.message) || (r.stderr || '').trim()}`)
    console.log(`Updated notes for release ${tag}. ${(r.stdout || '').trim()}`)
  }
}
function die(msg, code = 1) { console.error((process.env.GITHUB_ACTIONS === 'true' ? '::error title=Release notes::' : 'Release notes failed: ') + msg.replace(/\n/g, process.env.GITHUB_ACTIONS === 'true' ? '%0A' : '\n')); process.exit(code) }

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch((e) => die(e.message || String(e)))
