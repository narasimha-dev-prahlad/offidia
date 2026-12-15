import { For, Show, createSignal, onMount } from 'solid-js'
import {
  addBlock,
  applyTemplate,
  createPage,
  collectReminders,
  curPage,
  deleteTrashForever,
  firebaseEmail,
  firebaseEnablePush,
  firebaseRedirectResult,
  firebaseSignIn,
  firebaseSignOut,
  doc,
  navigate,
  pageById,
  restoreTrash,
  saveSyncSettings,
  syncBusy,
  syncPull,
  syncPush,
  syncSettings,
} from '../store'

export type PanelKind = 'trash' | 'templates' | 'reminders' | 'library' | 'ai' | 'sync'

export default function Panels(props: { kind: PanelKind; onClose: () => void }) {
  return (
    <div
      class="solid-panel-wrap"
      role="dialog"
      aria-modal="true"
      aria-label={props.kind}
      onClick={(e) => { if (e.target === e.currentTarget) props.onClose() }}
    >
      <div class="solid-panel">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <h3 style="margin:0">
            <Show when={props.kind === 'trash'}>Trash</Show>
            <Show when={props.kind === 'templates'}>Templates</Show>
            <Show when={props.kind === 'reminders'}>Reminders</Show>
            <Show when={props.kind === 'library'}>Library</Show>
            <Show when={props.kind === 'ai'}>AI assistant</Show>
            <Show when={props.kind === 'sync'}>Sync</Show>
          </h3>
          <button type="button" class="tb-btn" aria-label="Close" onClick={() => props.onClose()}>✕</button>
        </div>

        <Show when={props.kind === 'trash'}>
          <Show when={doc.trash?.length} fallback={<p class="solid-hint">Trash is empty.</p>}>
            <For each={doc.trash ?? []}>
              {(b: any) => {
                const root = (b.pages ?? []).find((p: any) => p.id === b.root) ?? (b.pages ?? [])[0]
                return (
                  <div class="solid-panel-row">
                    <span>{root?.title || 'Untitled'} <small style="color:var(--faint)">{b.at ? new Date(b.at).toLocaleString() : ''}</small></span>
                    <span>
                      <button type="button" class="tb-btn" onClick={() => restoreTrash(b.id)}>Restore</button>
                      <button
                        type="button"
                        class="tb-btn"
                        onClick={() => { if (window.confirm('Delete permanently? This cannot be undone from Trash (the browser backup may still hold a copy).')) deleteTrashForever(b.id) }}
                      >
                        Delete forever
                      </button>
                    </span>
                  </div>
                )
              }}
            </For>
          </Show>
        </Show>

        <Show when={props.kind === 'templates'}>
          <Show when={doc.templates?.length} fallback={<p class="solid-hint">No templates.</p>}>
            <For each={doc.templates ?? []}>
              {(t: any) => (
                <div class="solid-panel-row">
                  <span>{t.icon && !String(t.icon).startsWith('asset:') && !String(t.icon).startsWith('icon:') ? String(t.icon) + ' ' : ''}{t.name || 'Template'} <small style="color:var(--faint)">{t.created ? new Date(t.created).toLocaleDateString() : ''}</small></span>
                  <button type="button" class="tb-btn" onClick={() => { applyTemplate(t.id); props.onClose() }}>Use template</button>
                </div>
              )}
            </For>
          </Show>
        </Show>

        <Show when={props.kind === 'library'}>
          <Show when={doc.pages.length} fallback={<p class="solid-hint">No pages.</p>}>
            <For each={doc.pages}>
              {(pg) => (
                <div class="solid-panel-row">
                  <a href={'#p/' + pg.id} onClick={(e) => { e.preventDefault(); props.onClose(); navigate(pg.id) }}>{pg.icon && !String(pg.icon).startsWith('asset:') && !String(pg.icon).startsWith('icon:') ? String(pg.icon) + ' ' : ''}{pg.title || 'Untitled'}</a>
                  <span style="color:var(--faint)">{pg.updated ? new Date(pg.updated).toLocaleDateString() : ''}</span>
                </div>
              )}
            </For>
          </Show>
          <Show when={doc.templates?.length}>
            <h4 style="margin:16px 0 4px">Templates</h4>
            <For each={doc.templates ?? []}>
              {(t: any) => (
                <div class="solid-panel-row">
                  <span>{t.icon && !String(t.icon).startsWith('asset:') && !String(t.icon).startsWith('icon:') ? String(t.icon) + ' ' : ''}{t.name || 'Template'}</span>
                  <button type="button" class="tb-btn" onClick={() => { applyTemplate(t.id); props.onClose() }}>Use template</button>
                </div>
              )}
            </For>
          </Show>
        </Show>

        <Show when={props.kind === 'ai'}>
          <AIChat />
        </Show>

        <Show when={props.kind === 'sync'}>
          <SyncPanel />
        </Show>

        <Show when={props.kind === 'reminders'}>
          <Show when={collectReminders().length} fallback={<p class="solid-hint">No reminders with dates.</p>}>
            <For each={collectReminders()}>
              {(r) => {
                const overdue = r.date.slice(0, 10) < new Date().toISOString().slice(0, 10)
                return (
                  <div class="solid-panel-row">
                    <span>
                      <span class="solid-chip">{r.kind}</span>{' '}
                      <a
                        href={'#p/' + r.pageId + (r.blockId ? '/' + r.blockId : '')}
                        onClick={(e) => { e.preventDefault(); props.onClose(); navigate(r.pageId, r.blockId) }}
                        style={overdue ? 'color:var(--danger)' : undefined}
                      >
                        {r.title}
                      </a>
                    </span>
                    <span style="color:var(--muted)">{r.date.slice(0, 16).replace('T', ' ')}{r.rm ? ` · ${r.rm} before` : ''}{overdue ? ' · overdue' : ''}</span>
                  </div>
                )
              }}
            </For>
          </Show>
        </Show>
      </div>
    </div>
  )
}


interface AiCfg { base: string; model: string; key: string }

function loadAiCfg(): AiCfg {
  try {
    const v = JSON.parse(localStorage.getItem('offidia-solid:ai') || '{}')
    return { base: String(v.base || 'https://api.openai.com/v1'), model: String(v.model || 'gpt-4o-mini'), key: String(v.key || '') }
  } catch {
    return { base: 'https://api.openai.com/v1', model: 'gpt-4o-mini', key: '' }
  }
}

function AIChat() {
  const [cfg, setCfg] = createSignal<AiCfg>(loadAiCfg())
  const [msgs, setMsgs] = createSignal<{ role: string; text: string }[]>([])
  const [input, setInput] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [err, setErr] = createSignal('')
  const saveCfg = () => { try { localStorage.setItem('offidia-solid:ai', JSON.stringify(cfg())) } catch { /* ignore */ } }
  const [mode, setMode] = createSignal<'chat' | 'agent'>('chat')
  const TOOLS = [
    { type: 'function', function: { name: 'read_page', description: 'Read a page (by id or exact title) as plain text', parameters: { type: 'object', properties: { page: { type: 'string', description: 'Page id or exact title' } }, required: ['page'] } } },
    { type: 'function', function: { name: 'open_page', description: 'Open a page in the editor (by id or exact title)', parameters: { type: 'object', properties: { page: { type: 'string' } }, required: ['page'] } } },
    { type: 'function', function: { name: 'create_page', description: 'Create a new top-level page and open it', parameters: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] } } },
    { type: 'function', function: { name: 'append_block', description: 'Append a block to a page (default: current page)', parameters: { type: 'object', properties: { page: { type: 'string' }, type: { type: 'string', enum: ['p', 'h1', 'h2', 'bullet', 'number', 'todo', 'quote', 'callout', 'code', 'divider'] }, text: { type: 'string' } }, required: ['type', 'text'] } } },
  ]
  const escT = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const findPage = (q: any) => {
    const t = String(q || '').trim()
    return doc.pages.find((x) => x.id === t) || doc.pages.find((x) => (x.title || '').toLowerCase() === t.toLowerCase())
  }
  const execTool = (name: string, args: any): string => {
    try {
      if (name === 'read_page') {
        const pg = findPage(args.page) || curPage()
        if (!pg) return 'Page not found'
        const body = (pg.blocks ?? []).map((b) => (b.type === 'database' ? '[database]' : (b.html || b.text || '').replace(/<[^>]*>/g, ' ').trim())).filter(Boolean).join('\n')
        return `${pg.title || 'Untitled'} (${pg.id})\n${body.slice(0, 4000)}`
      }
      if (name === 'open_page') {
        const pg = findPage(args.page)
        if (!pg) return 'Page not found'
        navigate(pg.id)
        return 'Opened ' + (pg.title || 'Untitled')
      }
      if (name === 'create_page') {
        const id = createPage(null, String(args.title || 'Untitled').slice(0, 200))
        navigate(id)
        return 'Created page ' + id
      }
      if (name === 'append_block') {
        const pg = findPage(args.page) || curPage()
        if (!pg) return 'No page to append to'
        const types = ['p', 'h1', 'h2', 'bullet', 'number', 'todo', 'quote', 'callout', 'code', 'divider']
        const t = types.includes(args.type) ? args.type : 'p'
        const id = addBlock(pg, t === 'code' ? { type: t, text: String(args.text || '') } : { type: t, html: escT(String(args.text || '')) })
        return `Appended ${t} block ${id} to ${pg.title || 'Untitled'}`
      }
      return 'Unknown tool ' + name
    } catch (e: any) {
      return 'Error: ' + String(e?.message || e)
    }
  }
  const send = async () => {
    const text = input().trim()
    if (!text || busy()) return
    const history = [...msgs(), { role: 'user', text }]
    setMsgs(history)
    setInput('')
    setBusy(true)
    setErr('')
    try {
      const pg = curPage()
      const ctx = `You are an assistant inside the Offidia note app. Current page: ${pg?.title || 'Untitled'}. Page content (plain text): ${(pg?.blocks ?? []).map((b) => (b.html || b.text || '').replace(/<[^>]*>/g, ' ')).join('\n').slice(0, 3000)}`
      const c = cfg()
      const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(c.key ? { Authorization: 'Bearer ' + c.key } : {}) }
      const callApi = async (messages: any[]) => {
        const res = await fetch(c.base.replace(/\/$/, '') + '/chat/completions', {
          method: 'POST',
          headers,
          body: JSON.stringify({ model: c.model || 'gpt-4o-mini', messages, ...(mode() === 'agent' ? { tools: TOOLS, tool_choice: 'auto' } : {}) }),
        })
        if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + (await res.text()).slice(0, 200))
        return res.json()
      }
      let messages: any[] = [{ role: 'system', content: ctx }, ...history.map((m) => ({ role: m.role, content: m.text }))]
      if (mode() === 'chat') {
        const data = await callApi(messages)
        const reply = data?.choices?.[0]?.message?.content || '(empty response)'
        setMsgs([...history, { role: 'assistant', text: String(reply) }])
        return
      }
      const trail: { role: string; text: string }[] = [...history]
      for (let round = 0; round < 5; round++) {
        const data = await callApi(messages)
        const msg = data?.choices?.[0]?.message
        if (!msg) throw new Error('Empty response')
        if (!msg.tool_calls?.length) {
          trail.push({ role: 'assistant', text: String(msg.content || '(empty response)') })
          break
        }
        messages.push(msg)
        for (const tc of msg.tool_calls) {
          const name = tc.function?.name || ''
          let args: any = {}
          try { args = JSON.parse(tc.function?.arguments || '{}') } catch { /* malformed args: tool returns its own error */ }
          const result = execTool(name, args)
          trail.push({ role: 'assistant', text: `⚙ ${name}: ${result}` })
          messages.push({ role: 'tool', tool_call_id: tc.id, name, content: result })
        }
        if (round === 4) trail.push({ role: 'assistant', text: '(agent stopped after 5 tool rounds)' })
      }
      setMsgs(trail)
    } catch (e: any) {
      setErr(String(e?.message || e))
    } finally {
      setBusy(false)
    }
  }
  const setF = (k: keyof AiCfg, v: string) => setCfg((c) => ({ ...c, [k]: v }))
  return (
    <div>
      <div class="solid-form" style="max-width:none">
        <label class="solid-form-field"><span>API base URL (OpenAI-compatible)</span>
          <input type="text" value={cfg().base} onInput={(e) => setF('base', e.currentTarget.value)} />
        </label>
        <label class="solid-form-field"><span>Model</span>
          <input type="text" value={cfg().model} onInput={(e) => setF('model', e.currentTarget.value)} />
        </label>
        <label class="solid-form-field"><span>API key (stored only in this browser)</span>
          <input type="password" value={cfg().key} onInput={(e) => setF('key', e.currentTarget.value)} />
        </label>
        <button type="button" class="solid-action-btn" style="align-self:flex-start" onClick={saveCfg}>Save settings</button>
      </div>
      <div style="display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap">
        <button type="button" class="solid-action-btn" style="padding:4px 12px" aria-pressed={mode() === 'chat'} onClick={() => setMode('chat')}>Chat</button>
        <button type="button" class="solid-action-btn" style="padding:4px 12px" aria-pressed={mode() === 'agent'} onClick={() => setMode('agent')}>Agent</button>
        <span style="color:var(--muted);font-size:12px">{mode() === 'agent' ? 'Agent can read/open/create pages and append blocks. Undo is available.' : 'Chat answers using the current page context.'}</span>
      </div>
      <div class="solid-ai-msgs">
        <For each={msgs()}>
          {(m) => <div class={'solid-ai-msg ' + m.role} style="white-space:pre-wrap">{m.text}</div>}
        </For>
        <Show when={busy()}><div class="solid-ai-msg assistant">…</div></Show>
      </div>
      <Show when={err()}><p style="color:var(--danger)">{err()}</p></Show>
      <div class="solid-comment-row">
        <input
          type="text"
          placeholder={cfg().key ? 'Ask about this page…' : 'Add an API key above, then ask…'}
          aria-label="AI message"
          value={input()}
          onInput={(e) => setInput(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void send() }}
        />
        <button type="button" disabled={busy()} onClick={() => void send()}>Send</button>
      </div>
    </div>
  )
}

function SyncPanel() {
  const [base, setBase] = createSignal(syncSettings().base)
  const [token, setToken] = createSignal(syncSettings().token)
  const [enabled, setEnabled] = createSignal(syncSettings().enabled)
  const [status, setStatus] = createSignal('')
  const [fbEmail, setFbEmail] = createSignal('')
  const [pushStatus, setPushStatus] = createSignal('')
  onMount(async () => {
    const em = (await firebaseRedirectResult().catch(() => '')) || (await firebaseEmail().catch(() => ''))
    if (em) {
      setFbEmail(em)
      setToken(syncSettings().token)
    }
  })
  const doSignIn = async () => {
    setStatus('Opening Google sign-in…')
    try {
      const em = await firebaseSignIn()
      setFbEmail(em)
      setToken(syncSettings().token)
      setStatus(em ? `Signed in as ${em}` : 'Signed in ✓')
    } catch (e: any) {
      setStatus('Google sign-in failed' + (e?.code ? ' · ' + e.code : ''))
    }
  }
  const doSignOut = async () => {
    await firebaseSignOut()
    setFbEmail('')
    setToken('')
    setStatus('Signed out.')
  }
  const doPushEnable = async () => {
    setPushStatus('Registering for push…')
    try {
      const t = await firebaseEnablePush()
      setPushStatus(t ? 'Push enabled ✓ (token saved in this browser)' : 'Push not enabled — permission denied or unsupported here (needs HTTPS served from the app origin).')
    } catch (e: any) {
      setPushStatus('Push registration failed: ' + String(e?.message || e))
    }
  }
  const save = () => saveSyncSettings({ base: base().trim(), token: token().trim(), enabled: enabled() })
  const doPull = async () => {
    save()
    if (!window.confirm('Replace the local document with the server copy? A backup of the current document is saved in this browser first.')) return
    setStatus(await syncPull() ? 'Pulled from server ✓' : 'Pull failed — check server URL and token.')
  }
  const doPush = async () => {
    save()
    setStatus((await syncPush()) ? 'Pushed to server ✓' : 'Push failed — check server URL and token.')
  }
  return (
    <div>
      <p style="color:var(--muted)">Simplified whole-document sync against the Offidia server API (same server as the legacy app). Pull replaces the local document after a backup; push is last-write-wins for the whole document. Leave the base URL empty when this app is served from the server origin.</p>
      <div class="solid-form" style="max-width:none">
        <label class="solid-form-field"><span>Server base URL</span>
          <input type="text" placeholder="https://your-server.example" value={base()} onInput={(e) => setBase(e.currentTarget.value)} />
        </label>
        <label class="solid-form-field"><span>Bearer token (stored only in this browser)</span>
          <input type="password" value={token()} onInput={(e) => setToken(e.currentTarget.value)} />
        </label>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <Show
            when={fbEmail()}
            fallback={<button type="button" class="solid-action-btn" onClick={() => void doSignIn()}>Sign in with Google</button>}
          >
            <span style="font-size:13px">Signed in as {fbEmail()}</span>
            <button type="button" class="solid-action-btn" onClick={() => void doSignOut()}>Sign out</button>
          </Show>
          <button type="button" class="solid-action-btn" onClick={() => void doPushEnable()}>Enable push notifications</button>
        </div>
        <Show when={pushStatus()}><span style="color:var(--muted);font-size:13px">{pushStatus()}</span></Show>
        <label style="display:flex;gap:8px;align-items:center;font-size:14px">
          <input type="checkbox" checked={enabled()} onChange={(e) => setEnabled(e.currentTarget.checked)} />
          Auto-push edits to the server (debounced)
        </label>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="solid-action-btn" onClick={save}>Save settings</button>
          <button type="button" class="solid-action-btn" disabled={syncBusy()} onClick={() => void doPull()}>Pull from server</button>
          <button type="button" class="solid-action-btn" disabled={syncBusy()} onClick={() => void doPush()}>Push now</button>
        </div>
        <Show when={status()}><span style="color:var(--muted)">{status()}</span></Show>
        <Show when={syncBusy()}><span style="color:var(--muted)">Working…</span></Show>
      </div>
    </div>
  )
}
