#!/usr/bin/env node
// Upload GitHub release. Called by Publish command (.hecaton/.command/Publish.cmake). Node built-ins + git + gh (GitHub CLI) only.
//
//   node tools/release.mjs              Upload HEAD as v<major.minor.revision> release
//   node tools/release.mjs --dry-run    Checks, build, and release-commit creation only; no tag, push, or release
//   --notes <file>   First release notes (Markdown). Default: commit subjects since previous release (tools/release-notes.mjs)
//   --remote <remote>  Remote name or URL to push tag to. Default: remote whose URL points to UPDATE_REPO,
//                    else GitHub URL from gh git protocol (ssh · https)
//   Env OFFIDIA_GH: gh executable to use (default gh on PATH). .js · .mjs run via node (fake gh for tests).
//
// Version: never set by hand. Fill template 'major.minor.x' in src/js/core-base.js with HEAD revision count (git rev-list --count HEAD)
//   (same rule as build, tools/assemble.mjs) → e.g. v1.4.41. Version grows with commits. Edit major · minor in template only on big changes.
//   No version regression: stop if remote latest release is newer than this version, or its source is not an ancestor of HEAD.
//   Rerunning without new commits stops with same version as "already uploaded".
// Release notes: put commit-subject notes here; once release is up, GitHub Actions (.github/workflows/release-notes.yml)
//   asks OpenAI with repo secret OPEN_AI_API_KEY to write English notes and replaces body.
// Repo: UPDATE_REPO in src/js/app-update.js (same place app checks for new version).
//
// Steps
//  1. Check: gh login, no uncommitted changes in src/ · tools/ (build uses worktree, release commit holds HEAD),
//     no tag · release for this version yet, and ahead of previous release.
//  2. Build: node tools/build.mjs --reset-doc --out <tmp>/offidia.html — distribution build with starter document. Repo offidia.html untouched.
//  3. Release commit: make commit (parent = HEAD) adding offidia.html to HEAD tree via temporary index. Worktree · index · branch untouched.
//     offidia.html is gitignored, so it stays off branch and only in this tagged commit.
//  4. Annotate that commit with tag v<version> and push (source history up to HEAD goes along).
//     App (src/js/app-update.js) fetches new app from raw.githubusercontent.com/<repo>/v<version>/offidia.html.
//     Release attachments lack CORS headers, so page cannot read them; file must live inside tag.
//  5. gh release create v<version> offidia.html --verify-tag — create release and attach same file (human download spot).
// Interrupted runs resume on rerun: tag present but no release → finish rest using that tag offidia.html.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { appVersion, revisionCount } from './assemble.mjs'
import { SEMVER, verCmp, sourceOf, commitsBetween, plainNotes } from './release-notes.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const opt = { dryRun: false, notes: '', remote: '' }
{
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--dry-run') opt.dryRun = true
    else if (a === '--notes' && args[i + 1]) opt.notes = path.resolve(args[++i])
    else if (a === '--remote' && args[i + 1]) opt.remote = args[++i]
    else die(`Unknown option: ${a}`, 2)
  }
}

function die(msg, code = 1) { console.error('\nRelease failed: ' + msg); process.exit(code) }
const say = (msg) => console.log(msg)
const step = (n, msg) => console.log(`\n[${n}/5] ${msg}`)

const GH = process.env.OFFIDIA_GH || 'gh'
/** Run command. Without quiet, output streams through (push progress · auth prompts). Stops on failure (allowFail returns result). */
function run(cmd, argv, { allowFail = false, quiet = true, env = null } = {}) {
  if (cmd === GH && /\.m?js$/i.test(GH)) { argv = [GH, ...argv]; cmd = process.execPath }
  const r = spawnSync(cmd, argv, { cwd: root, encoding: 'utf8', stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit', windowsHide: true,
    maxBuffer: 256 << 20, env: env ? { ...process.env, ...env } : process.env })
  const res = { ok: !r.error && r.status === 0, out: (r.stdout || '').trim(), err: r.error ? r.error.message : (r.stderr || '').trim() }
  if (r.error && r.error.code === 'ENOENT') die(cmd === GH ? 'gh(GitHub CLI) not found. Install from https://cli.github.com and log in with gh auth login.' : `${cmd} not found.`)
  if (!res.ok && !allowFail) die(`${path.basename(cmd)} ${argv.join(' ')} Failure\n${res.err || res.out}`)
  return res
}
const git = (...argv) => run('git', argv).out

// ---- Version · repo ----
const rev = revisionCount(root)
if (rev == null) die('git Could not determine revision count (git rev-list --count HEAD).')
let version
try { version = appVersion(path.join(root, 'src'), rev) } catch (e) { die(e.message) }
const repo = (/\nconst UPDATE_REPO = '([^']+)'/.exec(fs.readFileSync(path.join(root, 'src/js/app-update.js'), 'utf8')) || [])[1] || ''
if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) die(`src/js/app-update.js  UPDATE_REPO('${repo}') is not in "owner/name" form.`)
const tag = 'v' + version
const VERSION_LINE = `\nconst APP_VERSION = '${version}'`

say(`offidia ${tag} Release (revision ${rev}) → github.com/${repo}${opt.dryRun ? '  (Dry run: --dry-run, uploads nothing)' : ''}`)

// ---- 1. Check ----
step(1, 'Check')
if (!run(GH, ['auth', 'status'], { allowFail: true }).ok) die('gh Login required. Run gh auth login in the terminal.')
const remote = (() => {
  if (opt.remote) return opt.remote
  const want = new RegExp('github\\.com[:/]' + repo.replace(/\./g, '\\.') + '(\\.git)?/?$', 'i')
  for (const line of run('git', ['remote', '-v'], { allowFail: true }).out.split('\n')) {
    const [name, url, kind] = line.trim().split(/\s+/)
    if (kind === '(push)' && want.test(url)) return name
  }
  // Protocol chosen by gh auth login lives in host config (-h github.com); else global config
  const proto = run(GH, ['config', 'get', 'git_protocol', '-h', 'github.com'], { allowFail: true }).out || run(GH, ['config', 'get', 'git_protocol'], { allowFail: true }).out
  return proto === 'ssh' ? `git@github.com:${repo}.git` : `https://github.com/${repo}.git`
})()
say(`  Remote: ${remote}`)
const head = git('rev-parse', 'HEAD')
const branch = run('git', ['symbolic-ref', '-q', '--short', 'HEAD'], { allowFail: true }).out || '(No branch)'
say(`  Source to release: ${head.slice(0, 7)} ${git('log', '-1', '--format=%s', 'HEAD')} [${branch}]`)

const rel = run(GH, ['release', 'view', tag, '--repo', repo, '--json', 'url', '--jq', '.url'], { allowFail: true })
if (rel.ok) die(`This commit (revision ${rev}) is already uploaded as ${tag}: ${rel.out}\n  Commit again and re-run to move to the next version.`)
if (!/not found/i.test(rel.err)) die(`GitHubCould not check the release in: ${rel.err}`)
const lsr = run('git', ['ls-remote', '--tags', '--refs', remote, 'refs/tags/v*'], { allowFail: true })
if (!lsr.ok) die(`Could not access remote (${remote}): ${lsr.err}`)
const remoteTags = lsr.out.split('\n').map((l) => (l.split('\trefs/tags/')[1] || '').trim()).filter((t) => SEMVER.test(t))
const remoteTag = remoteTags.includes(tag)
const localTag = run('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`], { allowFail: true }).ok
const fetchTag = (t) => { if (!run('git', ['rev-parse', '-q', '--verify', `refs/tags/${t}`], { allowFail: true }).ok) git('fetch', '--no-tags', remote, `+refs/tags/${t}:refs/tags/${t}`) }

// Must be ahead of previous release (no version regression, no diverged-branch upload)
const latest = remoteTags.filter((t) => t !== tag).sort(verCmp).pop()
if (latest) {
  if (verCmp(latest, tag) > 0) die(`The latest remote release ${latest} is higher than this version (${tag}).\n  Publish from the latest commit on the branch containing that release.`)
  fetchTag(latest)
  if (!run('git', ['merge-base', '--is-ancestor', sourceOf(latest, root), 'HEAD'], { allowFail: true }).ok) {
    die(`The source of the previous release ${latest} is not an ancestor of HEAD (uploaded from another branch or history diverged).\n  ${latest} Publish from the branch containing.`)
  }
  say(`  Previous release: ${latest} → This one ${tag}`)
} else say('  Previous release: none (first release)')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-release-'))
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* OS cleans temp folder */ } })
const built = path.join(tmp, 'offidia.html')

/** Extract offidia.html from tag and check version. Used when resuming */
function takeFromTag(ref) {
  const r = run('git', ['show', `${ref}:offidia.html`], { allowFail: true })
  if (!r.ok) die(`${tag} Tag already exists but does not contain offidia.html (not a tag made by Publish).\n  Delete that tag or make a new commit and re-run.`)
  if (!r.out.includes(VERSION_LINE)) die(`${tag} The offidia.html version in the tag is not ${version}.`)
  fs.writeFileSync(built, r.out + '\n')
}

let resume = ''
if (remoteTag) {
  resume = 'remote'
  fetchTag(tag)
  takeFromTag(`refs/tags/${tag}`)
  say(`  ${tag} Tag is already on the remote; only the release is missing → Create only the release from that tag offidia.html.`)
} else if (localTag) {
  resume = 'local'
  takeFromTag(`refs/tags/${tag}`)
  say(`  ${tag} Tag exists only in this repository (previous run stopped before push) → Push that tag and create the release.`)
} else {
  const dirty = run('git', ['status', '--porcelain', '--untracked-files=all', '--', 'src', 'tools']).out
  if (dirty) die(`src/  or tools/ has uncommitted changes. The release contains HEAD, so commit first.\n${dirty}`)
  const ahead = run('git', ['branch', '-r', '--contains', 'HEAD'], { allowFail: true }).out
  if (!ahead) say('  Note: This commit is not yet on a remote branch. Source history uploads with the tag but is not visible on the branch (branches are separate push).')
}

// ---- 2. Build ----
if (!resume) {
  step(2, 'Build (shipped build containing the starter document)')
  run(process.execPath, [path.join(root, 'tools', 'build.mjs'), '--reset-doc', '--out', built], { quiet: false })
  const html = fs.readFileSync(built, 'utf8')
  if (!html.includes(VERSION_LINE)) die(`Build output version is not ${version}.`)
  if (!html.includes(`\nconst UPDATE_REPO = '${repo}'`)) die('Build output has no UPDATE_REPO line.')
} else step(2, 'Build: skipped (uses the tag file)')

// ---- 3. Release commit ----
let commit = ''
if (!resume) {
  step(3, 'Release commit (HEAD + offidia.html, outside branch)')
  const env = { GIT_INDEX_FILE: path.join(tmp, 'index') }
  run('git', ['read-tree', 'HEAD'], { env })
  const blob = git('hash-object', '-w', '--no-filters', built) // built bytes as-is (no line-ending conversion)
  run('git', ['update-index', '--add', '--cacheinfo', `100644,${blob},offidia.html`], { env })
  const tree = run('git', ['write-tree'], { env }).out
  commit = git('commit-tree', tree, '-p', head, '-m', `release: offidia ${tag}`, '-m', 'Release commit containing the built offidia.html (tools/release.mjs). The app update receives this tag file.')
  say(`  ${commit.slice(0, 7)} release: offidia ${tag}`)
} else step(3, 'Release commit: skipped (already exists)')

// ---- First release notes: commit subjects (Actions soon replaces with English notes) ----
let notes
if (opt.notes) notes = fs.readFileSync(opt.notes, 'utf8')
else {
  // Previous release = one on remote (same rule as Actions; ignore old tags only in this repo)
  const prev = latest || null
  const source = resume ? sourceOf(`refs/tags/${tag}`, root) : head
  notes = plainNotes(commitsBetween(prev ? sourceOf(prev, root) : null, source, root), { first: !prev, prev })
}
const notesFile = path.join(tmp, 'notes.md')
fs.writeFileSync(notesFile, notes)

if (opt.dryRun) {
  say('\n--- Initial release notes (after upload, Actions rewrites the notes in English with OpenAI) ---\n' + notes + '-------------------')
  say(`\nDry run complete: tag (${tag}) · push (${remote}) · release (gh release create) not done.`)
  if (commit) say(`  The created release commit ${commit.slice(0, 7)} is not reachable anywhere, so git will clean it up later.`)
  process.exit(0)
}

// ---- 4. Tag · push ----
step(4, `Tag ${tag} → ${remote}`)
if (resume === 'remote') say('  Already on the remote.')
else {
  if (!resume) git('tag', '-a', tag, commit, '-m', `offidia ${version}`)
  const push = run('git', ['push', remote, `refs/tags/${tag}`], { allowFail: true, quiet: false })
  if (!push.ok) die(`Could not push the tag. Check the remote URL and permissions and re-run to continue (tag remains in this repository).`)
}

// ---- 5. Release ----
step(5, 'GitHub Release')
const prerelease = version.includes('-')
const create = run(GH, ['release', 'create', tag, built, '--repo', repo, '--verify-tag', '--title', `offidia ${version}`, '--notes-file', notesFile,
  ...(prerelease ? ['--prerelease'] : [])], { allowFail: true })
if (!create.ok) die(`Could not create the release: ${create.err}\n  Tag is already uploaded, so re-running creates only the release.`)
say(`  ${create.out}`)
say(`\nDone: uploaded offidia ${version}.`)
say(`  File the app will receive: https://raw.githubusercontent.com/${repo}/${tag}/offidia.html`)
say(`  Release notes: GitHub Actions (Release notes) will soon replace them with English notes written by OpenAI → https://github.com/${repo}/actions`)
