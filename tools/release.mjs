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
//   No version regression: stop if remote's latest release is newer than this version, or its source is not an ancestor of HEAD.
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
// Interrupted runs resume on rerun: tag present but no release → finish rest using that tag's offidia.html.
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
    else die(`모르는 옵션: ${a}`, 2)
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
  if (r.error && r.error.code === 'ENOENT') die(cmd === GH ? 'gh(GitHub CLI)를 찾지 못했습니다. https://cli.github.com 에서 설치하고 gh auth login 으로 로그인하세요.' : `${cmd} 를 찾지 못했습니다.`)
  if (!res.ok && !allowFail) die(`${path.basename(cmd)} ${argv.join(' ')} 실패\n${res.err || res.out}`)
  return res
}
const git = (...argv) => run('git', argv).out

// ---- Version · repo ----
const rev = revisionCount(root)
if (rev == null) die('git 리비전 수(git rev-list --count HEAD)를 알 수 없습니다.')
let version
try { version = appVersion(path.join(root, 'src'), rev) } catch (e) { die(e.message) }
const repo = (/\nconst UPDATE_REPO = '([^']+)'/.exec(fs.readFileSync(path.join(root, 'src/js/app-update.js'), 'utf8')) || [])[1] || ''
if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) die(`src/js/app-update.js 의 UPDATE_REPO('${repo}')가 "소유자/이름" 모양이 아닙니다.`)
const tag = 'v' + version
const VERSION_LINE = `\nconst APP_VERSION = '${version}'`

say(`offidia ${tag} 릴리즈(리비전 ${rev}) → github.com/${repo}${opt.dryRun ? '  (연습: --dry-run, 아무것도 올리지 않는다)' : ''}`)

// ---- 1. Check ----
step(1, '확인')
if (!run(GH, ['auth', 'status'], { allowFail: true }).ok) die('gh 로그인이 필요합니다. 터미널에서 gh auth login 을 실행하세요.')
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
say(`  원격: ${remote}`)
const head = git('rev-parse', 'HEAD')
const branch = run('git', ['symbolic-ref', '-q', '--short', 'HEAD'], { allowFail: true }).out || '(브랜치 없음)'
say(`  릴리즈할 소스: ${head.slice(0, 7)} ${git('log', '-1', '--format=%s', 'HEAD')} [${branch}]`)

const rel = run(GH, ['release', 'view', tag, '--repo', repo, '--json', 'url', '--jq', '.url'], { allowFail: true })
if (rel.ok) die(`이 커밋(리비전 ${rev})은 이미 ${tag} 로 올렸습니다: ${rel.out}\n  새로 커밋한 뒤 다시 실행하면 다음 버전으로 올라갑니다.`)
if (!/not found/i.test(rel.err)) die(`GitHub에서 릴리즈를 확인하지 못했습니다: ${rel.err}`)
const lsr = run('git', ['ls-remote', '--tags', '--refs', remote, 'refs/tags/v*'], { allowFail: true })
if (!lsr.ok) die(`원격(${remote})에 접근하지 못했습니다: ${lsr.err}`)
const remoteTags = lsr.out.split('\n').map((l) => (l.split('\trefs/tags/')[1] || '').trim()).filter((t) => SEMVER.test(t))
const remoteTag = remoteTags.includes(tag)
const localTag = run('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`], { allowFail: true }).ok
const fetchTag = (t) => { if (!run('git', ['rev-parse', '-q', '--verify', `refs/tags/${t}`], { allowFail: true }).ok) git('fetch', '--no-tags', remote, `+refs/tags/${t}:refs/tags/${t}`) }

// Must be ahead of previous release (no version regression, no diverged-branch upload)
const latest = remoteTags.filter((t) => t !== tag).sort(verCmp).pop()
if (latest) {
  if (verCmp(latest, tag) > 0) die(`원격의 최신 릴리즈 ${latest} 가 이 버전(${tag})보다 높습니다.\n  그 릴리즈를 포함한 브랜치의 최신 커밋에서 Publish 하세요.`)
  fetchTag(latest)
  if (!run('git', ['merge-base', '--is-ancestor', sourceOf(latest, root), 'HEAD'], { allowFail: true }).ok) {
    die(`지난 릴리즈 ${latest} 의 소스가 HEAD 의 조상이 아닙니다(다른 브랜치에서 올렸거나 이력이 갈라졌습니다).\n  ${latest} 를 포함한 브랜치에서 Publish 하세요.`)
  }
  say(`  지난 릴리즈: ${latest} → 이번 ${tag}`)
} else say('  지난 릴리즈: 없음(첫 릴리즈)')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'offidia-release-'))
process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* OS cleans temp folder */ } })
const built = path.join(tmp, 'offidia.html')

/** Extract offidia.html from tag and check version. Used when resuming */
function takeFromTag(ref) {
  const r = run('git', ['show', `${ref}:offidia.html`], { allowFail: true })
  if (!r.ok) die(`${tag} 태그가 이미 있지만 offidia.html 이 들어 있지 않습니다(Publish 가 만든 태그가 아님).\n  그 태그를 지우거나 새로 커밋한 뒤 다시 실행하세요.`)
  if (!r.out.includes(VERSION_LINE)) die(`${tag} 태그의 offidia.html 버전이 ${version} 이 아닙니다.`)
  fs.writeFileSync(built, r.out + '\n')
}

let resume = ''
if (remoteTag) {
  resume = 'remote'
  fetchTag(tag)
  takeFromTag(`refs/tags/${tag}`)
  say(`  ${tag} 태그는 이미 원격에 있고 릴리즈만 없습니다 → 그 태그의 offidia.html 로 릴리즈만 만듭니다.`)
} else if (localTag) {
  resume = 'local'
  takeFromTag(`refs/tags/${tag}`)
  say(`  ${tag} 태그가 이 저장소에만 있습니다(지난 실행이 푸시 전에 멈춤) → 그 태그를 푸시하고 릴리즈를 만듭니다.`)
} else {
  const dirty = run('git', ['status', '--porcelain', '--untracked-files=all', '--', 'src', 'tools']).out
  if (dirty) die(`src/ 나 tools/ 에 커밋하지 않은 변경이 있습니다. 릴리즈는 HEAD 를 담으므로 먼저 커밋하세요.\n${dirty}`)
  const ahead = run('git', ['branch', '-r', '--contains', 'HEAD'], { allowFail: true }).out
  if (!ahead) say('  알림: 이 커밋은 아직 원격 브랜치에 없습니다. 태그와 함께 소스 이력도 올라가지만 브랜치에는 보이지 않습니다(브랜치는 따로 push).')
}

// ---- 2. Build ----
if (!resume) {
  step(2, '빌드 (시작 문서가 든 배포본)')
  run(process.execPath, [path.join(root, 'tools', 'build.mjs'), '--reset-doc', '--out', built], { quiet: false })
  const html = fs.readFileSync(built, 'utf8')
  if (!html.includes(VERSION_LINE)) die(`빌드 결과의 버전이 ${version} 이 아닙니다.`)
  if (!html.includes(`\nconst UPDATE_REPO = '${repo}'`)) die('빌드 결과에 UPDATE_REPO 줄이 없습니다.')
} else step(2, '빌드: 건너뜀(태그의 파일을 쓴다)')

// ---- 3. Release commit ----
let commit = ''
if (!resume) {
  step(3, '릴리즈 커밋 (HEAD + offidia.html, 브랜치 밖)')
  const env = { GIT_INDEX_FILE: path.join(tmp, 'index') }
  run('git', ['read-tree', 'HEAD'], { env })
  const blob = git('hash-object', '-w', '--no-filters', built) // built bytes as-is (no line-ending conversion)
  run('git', ['update-index', '--add', '--cacheinfo', `100644,${blob},offidia.html`], { env })
  const tree = run('git', ['write-tree'], { env }).out
  commit = git('commit-tree', tree, '-p', head, '-m', `release: offidia ${tag}`, '-m', '빌드한 offidia.html 을 담은 릴리즈 커밋(tools/release.mjs). 앱의 업데이트가 이 태그의 파일을 받는다.')
  say(`  ${commit.slice(0, 7)} release: offidia ${tag}`)
} else step(3, '릴리즈 커밋: 건너뜀(이미 있다)')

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
  say('\n--- 처음 릴리즈 노트(올린 뒤 Actions 가 OpenAI 로 영어 노트를 다시 쓴다) ---\n' + notes + '-------------------')
  say(`\n연습 끝: 태그(${tag}) · 푸시(${remote}) · 릴리즈(gh release create)는 하지 않았습니다.`)
  if (commit) say(`  만든 릴리즈 커밋 ${commit.slice(0, 7)} 은 어디에도 이어지지 않아 git 이 나중에 치웁니다.`)
  process.exit(0)
}

// ---- 4. Tag · push ----
step(4, `태그 ${tag} → ${remote}`)
if (resume === 'remote') say('  이미 원격에 있습니다.')
else {
  if (!resume) git('tag', '-a', tag, commit, '-m', `offidia ${version}`)
  const push = run('git', ['push', remote, `refs/tags/${tag}`], { allowFail: true, quiet: false })
  if (!push.ok) die(`태그를 푸시하지 못했습니다. 원격 주소와 권한을 확인한 뒤 다시 실행하면 이어서 합니다(태그는 이 저장소에 남아 있습니다).`)
}

// ---- 5. Release ----
step(5, 'GitHub 릴리즈')
const prerelease = version.includes('-')
const create = run(GH, ['release', 'create', tag, built, '--repo', repo, '--verify-tag', '--title', `offidia ${version}`, '--notes-file', notesFile,
  ...(prerelease ? ['--prerelease'] : [])], { allowFail: true })
if (!create.ok) die(`릴리즈를 만들지 못했습니다: ${create.err}\n  태그는 올라가 있으니 다시 실행하면 릴리즈만 만듭니다.`)
say(`  ${create.out}`)
say(`\n완료: offidia ${version} 을(를) 올렸습니다.`)
say(`  앱이 받을 파일: https://raw.githubusercontent.com/${repo}/${tag}/offidia.html`)
say(`  릴리즈 노트: GitHub Actions(Release notes)가 곧 OpenAI 로 쓴 영어 노트로 바꿉니다 → https://github.com/${repo}/actions`)
