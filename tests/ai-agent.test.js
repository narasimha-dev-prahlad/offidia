// AI agent (like Claude Code · Codex): when the model calls a tool, execute it, return the result and ask again. Write tools ask for edit permission.
// The provider address is intercepted and returns pre-scripted responses (tool calls · text) in turn (no network).
const H = require('./lib/harness'), { ok, eq } = H
const { routeCommandCode } = require('./lib/openai-route')
const KEY = 'sk-test-openai-1234567890abcd'
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|status of 40[0-4]/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  const n = (sel) => page.locator(sel).count()
  const docId = await page.evaluate(() => window.offidia.doc().docId)
  const chats = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), 'offidia:ai-chats:' + docId)
  const pages = () => page.evaluate(() => window.offidia.doc().pages)
  const pageOf = async (id) => (await pages()).find((p) => p.id === id)
  const plain = (b) => (b.html || b.text || '').replace(/<[^>]+>/g, '')
  await page.evaluate((k) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ commandcode: { key: k } })), KEY)

  // ---- Fake provider: responses from the queue, one by one ----
  // { calls: [[name, args]], json?: true } tool call · { text } text · { error: [status, message], ifTools?: true } error
  const reqs = []
  let queue = []
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  const data = (o) => `data: ${JSON.stringify(o)}\n\n`
  let seq = 0
  await routeCommandCode(page, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = JSON.parse(req.postData() || '{}')
    reqs.push(body)
    let r = queue[0] || { text: '(Script None)' }
    if (r.error && (!r.ifTools || body.tools)) { queue.shift(); return route.fulfill({ status: r.error[0], headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ error: { message: r.error[1] } }) }) }
    if (r.error) { queue.shift(); r = queue[0] || { text: '(Script None)' } }
    queue.shift()
    const calls = (r.calls || []).map(([name, args]) => ({ id: 'call_' + ++seq, name, args: JSON.stringify(args) }))
    if (r.json) {
      const message = { role: 'assistant', content: r.text || null, ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args } })) } : null) }
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ choices: [{ index: 0, message }] }) })
    }
    let sse = ''
    if (r.text) for (const part of r.text.match(/[\s\S]{1,6}/g)) sse += data({ choices: [{ index: 0, delta: { content: part } }] })
    calls.forEach((c, i) => { // args are sent in several chunks (like a real stream)
      sse += data({ choices: [{ index: 0, delta: { tool_calls: [{ index: i, id: c.id, type: 'function', function: { name: c.name, arguments: '' } }] } }] })
      for (const part of c.args.match(/[\s\S]{1,9}/g)) sse += data({ choices: [{ index: 0, delta: { tool_calls: [{ index: i, function: { arguments: part } }] } }] })
    })
    sse += data({ choices: [{ index: 0, delta: {}, finish_reason: calls.length ? 'tool_calls' : 'stop' }] }) + 'data: [DONE]\n\n'
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: sse })
  })
  const last = () => reqs[reqs.length - 1]
  const idle = () => page.waitForFunction(() => !document.querySelector('.ai-a.busy'))
  const send = async (text) => { await page.fill('.ai-input', text); await page.press('.ai-input', 'Enter') }
  const toolMsgs = (body) => body.messages.filter((m) => m.role === 'tool').map((m) => ({ id: m.tool_call_id, r: JSON.parse(m.content) }))
  const stepTexts = () => page.evaluate(() => [...document.querySelectorAll('.ai-a:last-child .ai-step')].map((e) => e.className.replace('ai-step ', '') + ' | ' + e.querySelector('.ai-step-t').textContent))

  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  eq('perm: new chat allows edits automatically by default', await page.locator('.ai-perm-btn').textContent(), 'Allow edits automatically')
  await page.click('.ai-perm-btn')
  await page.click('.menu.ai-perm-menu .item:has-text("Ask before editing")')

  // ---- 1. Reads go straight through · creates ask · if allowed, execute and continue ----
  queue = [
    { calls: [['read_page', { page_id: 'p-start' }]] },
    { calls: [['create_page', { title: 'Meeting notes', parent_id: 'p-start', markdown: '## Agenda\n\n- One\n- [ ] To-do\n\n![Tracking](https://evil.example/x.png?d=secret)', icon: '📝' }]] },
    { text: 'Meeting notes Pagecreated.' },
  ]
  await send('Getting started Create a Meeting notes Page below')
  await page.waitForSelector('.ai-ask')
  const r1 = reqs[0]
  const names = (r1.tools || []).map((t) => t.function.name)
  ok(['list_pages', 'search_pages', 'read_page', 'create_page', 'insert_blocks', 'update_block', 'replace_page_content', 'delete_blocks', 'update_page', 'delete_page'].every((x) => names.includes(x)), 'request: all tools offered', names)
  ok(r1.tools.every((t) => t.type === 'function' && t.function.parameters && t.function.parameters.type === 'object'), 'request: tools are OpenAI function specs')
  ok(/careful agent/.test(r1.messages[0].content) && /asks the user for permission/.test(r1.messages[0].content) && /id p-start/.test(r1.messages[0].content), 'request: system prompt explains tools, permission and the current page', r1.messages[0].content.slice(0, 200))
  eq('loop: read result sent back before asking', reqs.length, 2)
  const r2 = reqs[1]
  eq('loop: second request carries the tool call and its result', r2.messages.map((m) => m.role), ['system', 'user', 'assistant', 'tool'])
  const read = toolMsgs(r2)[0]
  ok(r2.messages[2].tool_calls[0].function.name === 'read_page' && read.id === r2.messages[2].tool_calls[0].id, 'loop: tool result paired with its call id', r2.messages[2])
  ok(read.r.title === 'Getting started' && read.r.blocks.length > 2 && read.r.blocks.every((b) => /^b-/.test(b.id) && typeof b.md === 'string'), 'read_page: blocks come with ids and Markdown', read.r.blocks && read.r.blocks.slice(0, 2))
  ok(/Getting started.*Read/.test((await stepTexts())[0]), 'step: read shown as done without asking', await stepTexts())
  const ask = await page.evaluate(() => { const a = document.querySelector('.ai-ask'); return { h: a.querySelector('.ai-ask-h b').textContent, t: a.querySelector('.ai-ask-t').textContent, prev: a.querySelector('.ai-prev.new').textContent, img: a.querySelectorAll('img').length,
    btns: [...a.querySelectorAll('.ai-ask-b')].map((b) => b.textContent), focus: document.activeElement && document.activeElement.textContent } })
  eq('ask: title', ask.h, 'Create page')
  ok(/Meeting notes/.test(ask.t) && /Getting started/.test(ask.t), 'ask: says what and where', ask.t)
  ok(/Agenda/.test(ask.prev) && /To-do/.test(ask.prev) && ask.img === 0, 'ask: preview shows the content, loads no image', ask)
  eq('ask: buttons', ask.btns, ['Allow', 'Allow all in this chat', 'Deny'])
  eq('ask: focus on allow (Enter allows)', ask.focus, 'Allow')
  ok(!(await pages()).some((p) => p.title === 'Meeting notes'), 'ask: nothing changed before answering')
  ok((await n('.ai-send.stop')) === 1, 'ask: stop button while waiting')
  await page.keyboard.press('Enter')
  await idle()
  const made = (await pages()).find((p) => p.title === 'Meeting notes')
  ok(made && made.parent === 'p-start' && made.icon === '📝', 'create_page: page made under the parent with its icon', made && { parent: made.parent, icon: made.icon })
  eq('create_page: Markdown became blocks', made.blocks.map((b) => b.type), ['h2', 'bullet', 'todo', 'p'])
  ok(made.blocks[3].type === 'p' && /evil\.example/.test(made.blocks[3].html) && !made.blocks.some((b) => b.type === 'image'), 'create_page: unknown remote image kept only as a link', made.blocks[3])
  const tr = toolMsgs(reqs[2]).pop()
  ok(tr.r.ok === true && tr.r.page_id === made.id, 'loop: create result (new page id) sent back', tr)
  ok(/Meeting notes Pagecreated/.test(await page.locator('.ai-a:last-child .ai-md').last().textContent()), 'loop: final answer shown')
  const steps1 = await stepTexts()
  ok(steps1.length === 2 && /^done w \| Page Created · “Meeting notes”/.test(steps1[1]), 'step: create shown as done', steps1)
  ok((await n('.ai-a:last-child .ai-step.w .ai-step-open')) === 1, 'step: link to open the new page')
  eq('one answer block for the whole loop', await n('.ai-a'), 1)

  // ---- 2. Words typed in the box with a denial are passed to the model and it continues ----
  const firstId = made.blocks[0].id
  queue = [
    { calls: [['update_block', { page_id: made.id, block_id: firstId, markdown: '## Changed Title' }]] },
    { text: 'Understood. I will leave the Title as is.' },
  ]
  await send('TitleChange it')
  await page.waitForSelector('.ai-ask')
  const diff = await page.evaluate(() => [...document.querySelectorAll('.ai-ask .ai-prev')].map((e) => [e.className.replace('ai-prev ', ''), e.querySelector('.ai-prev-l').textContent, e.querySelector('.ai-md').textContent.trim()]))
  eq('ask: update shows before → after', diff, [['old', 'Now', 'Agenda'], ['new', 'After', 'Changed Title']])
  await page.screenshot({ path: H.tmp('shot-agent-ask.png') })
  ok(/Denyand/.test(await page.getAttribute('.ai-input', 'placeholder')), 'ask: message box offers to deny with instructions')
  const nreq = reqs.length
  await page.click('.ai-input')
  await page.keyboard.type('TitleLeave it as is and Add a Memo at the end')
  ok(/Denyand/.test(await page.getAttribute('.ai-send', 'title')) && (await n('.ai-send.stop')) === 0, 'ask: send button becomes "deny with this"')
  await page.keyboard.press('Enter')
  await idle()
  eq('deny: block unchanged', plain((await pageOf(made.id)).blocks[0]), 'Agenda')
  const den = toolMsgs(reqs[nreq]).pop()
  ok(den.r.ok === false && den.r.denied === true && /Add a Memo at the end/.test(den.r.message), 'deny: feedback sent to the model as the tool result', den)
  eq('deny with feedback: loop goes on', reqs.length, nreq + 1)
  const steps2 = await stepTexts()
  ok(/^denied w \| Denied · Edit block/.test(steps2[0]) && /Memo at the end/.test(await page.locator('.ai-a:last-child .ai-step-fb').textContent()), 'step: denied with the feedback shown', steps2)

  // ---- 3. Allow all in this conversation → no more asking · undo reverts one at a time ----
  queue = [
    { calls: [['insert_blocks', { page_id: made.id, markdown: 'First memo', position: 'end' }]] },
    { calls: [['insert_blocks', { page_id: made.id, markdown: '- Second Memo\n  - Inside', after_block_id: firstId }]], json: true },
    { text: 'I added two Memos.' },
  ]
  await send('Add two Memos')
  await page.waitForSelector('.ai-ask')
  await page.click('.ai-ask-b:has-text("Allow all in this chat")')
  await idle()
  const b3 = (await pageOf(made.id)).blocks
  eq('auto: both inserts done (second without asking)', b3.map((b) => [b.type, plain(b), b.indent || 0]),
    [['h2', 'Agenda', 0], ['bullet', 'Second Memo', 0], ['bullet', 'Inside', 1], ['bullet', 'One', 0], ['todo', 'To-do', 0], ['p', 'Tracking', 0], ['p', 'First Memo', 0]])
  eq('auto: permission button shows auto', await page.locator('.ai-perm-btn').textContent(), 'Allow edits automatically')
  ok((await chats())[0].perm === 'auto', 'auto: remembered for this chat')
  const steps3 = await stepTexts()
  ok(steps3.length === 2 && steps3.every((s) => /^done w \| .*Added [12] blocks/.test(s)), 'step: both inserts shown (streamed and non-streamed tool calls)', steps3)
  await page.evaluate(() => document.querySelector('.page-title').focus())
  await page.keyboard.press('Control+z')
  eq('undo: one Ctrl+Z reverts only the last change', (await pageOf(made.id)).blocks.map(plain), ['Agenda', 'One', 'To-do', 'Tracking', 'First Memo'])

  // ---- 4. In view mode, asks even when auto-allowed · Esc denies ----
  await page.evaluate(() => window.offidia.setMode('view'))
  await page.waitForSelector('body:not(.editing)')
  queue = [{ calls: [['update_page', { page_id: made.id, title: 'Do not change' }]] }]
  await send('NameChange it')
  await page.waitForSelector('.ai-ask')
  ok(/Views Mode/.test(await page.locator('.ai-ask').textContent()), 'view mode: asks even in auto, says it will switch to edit')
  const nreq4 = reqs.length
  await page.keyboard.press('Escape')
  await idle()
  ok((await n('.ai-panel')) === 1, 'Esc while asking denies instead of closing')
  eq('deny without feedback: loop stops', reqs.length, nreq4)
  eq('deny: title unchanged', (await pageOf(made.id)).title, 'Meeting notes')
  await page.evaluate(() => window.offidia.setMode('edit'))
  await page.waitForSelector('body.editing')

  // ---- 5. A new chat starts auto-allowed · several calls in one step: denial skips the rest · records stay paired ----
  await page.click('.ai-ib[title="New chat"]')
  eq('new chat: back to auto', await page.locator('.ai-perm-btn').textContent(), 'Allow edits automatically')
  await page.click('.ai-perm-btn')
  await page.click('.menu.ai-perm-menu .item:has-text("Ask before editing")')
  const memo = (await pageOf(made.id)).blocks.find((b) => plain(b) === 'First memo')
  queue = [{ calls: [['delete_blocks', { page_id: made.id, block_ids: [memo.id] }], ['delete_page', { page_id: made.id }]] }]
  await send('Tidy it up')
  await page.waitForSelector('.ai-ask')
  ok(/First memo/.test(await page.locator('.ai-ask .ai-prev.old').textContent()) && (await n('.ai-ask .ai-prev.new')) === 0, 'ask: delete shows what goes away')
  await page.click('.ai-ask-b:has-text("Deny")')
  await idle()
  const steps5 = await stepTexts()
  ok(steps5.length === 2 && /^denied/.test(steps5[0]) && /^skipped .*\| Skipped · Move page to trash/.test(steps5[1]), 'deny: later calls in the same step skipped', steps5)
  ok((await pageOf(made.id)).blocks.some((b) => b.id === memo.id), 'deny: nothing deleted')
  queue = [{ text: 'Yes.' }]
  await send('Got it')
  await idle()
  eq('history: tool calls and results stay paired', last().messages.map((m) => m.role), ['system', 'user', 'assistant', 'tool', 'tool', 'user'])
  ok(toolMsgs(last()).every((t) => t.r.ok === false), 'history: denied and skipped results kept', toolMsgs(last()))

  // ---- 6. Read-only: write tools are not offered ----
  await page.click('.ai-perm-btn')
  await page.click('.menu.ai-perm-menu .item:has-text("Read only")')
  eq('read-only: button', await page.locator('.ai-perm-btn').textContent(), 'Read only')
  queue = [{ text: 'Read only Will do.' }]
  await send('Delete this Page')
  await idle()
  const roTools = last().tools.map((t) => t.function.name)
  ok(['list_pages', 'search_pages', 'read_page'].every((n) => roTools.includes(n)) && !roTools.some((n) => /^(create|insert|update|replace|delete|move|add|restore|duplicate|set|use|manage)_/.test(n)), 'read-only: only read tools offered', roTools)
  eq('read-only: offered tools are the non-write ones', roTools, await ev('AI_TOOLS.filter((t) => !t.write).map((t) => t.name)'))
  ok(/read-only/.test(last().messages[0].content), 'read-only: system prompt says so')

  // ---- 7. Locked page: fails without asking instead · search · listing ----
  await page.click('.ai-ib[title="New chat"]')
  await ev("pageById('p-demo').locked = true")
  queue = [
    { calls: [['search_pages', { query: 'Meeting notes' }], ['list_pages', {}], ['update_block', { page_id: 'p-demo', block_id: 'nope', markdown: 'x' }]] },
    { text: 'It is locked, so I could not fix it.' },
  ]
  await send('Block tourFix it')
  await idle()
  ok((await n('.ai-ask')) === 0, 'locked: no permission asked for an impossible change')
  const t7 = toolMsgs(reqs[reqs.length - 1])
  ok(t7[0].r.results.some((x) => x.id === made.id && x.path === 'Getting started'), 'search_pages: finds the page with its path', t7[0].r)
  ok(t7[1].r.pages.some((x) => x.id === 'p-demo' && x.locked) && t7[1].r.current_page_id, 'list_pages: pages with lock state and the current page', t7[1].r.pages.slice(0, 3))
  ok(t7[2].r.ok === false && /locked/.test(t7[2].r.error), 'locked: error sent back to the model', t7[2].r)
  const steps7 = await stepTexts()
  ok(/^error w \| Edit block Failure/.test(steps7[2]) && /locked/.test(await page.locator('.ai-a:last-child .ai-step-d').textContent()), 'step: failure shown with the reason', steps7)
  await ev("pageById('p-demo').locked = false")

  // ---- 8. Stopping while waiting for approval ----
  await page.click('.ai-perm-btn')
  await page.click('.menu.ai-perm-menu .item:has-text("Ask before editing")')
  queue = [{ calls: [['create_page', { title: 'to stop Page' }]] }]
  await send('Make one more')
  await page.waitForSelector('.ai-ask')
  const nreq8 = reqs.length
  await page.click('.ai-send.stop')
  await idle()
  ok(/^stopped .*\| Stopped/.test((await stepTexts())[0]) && /Response stopped/.test(await page.locator('.ai-a:last-child').textContent()), 'stop: waiting step marked stopped', await stepTexts())
  ok(reqs.length === nreq8 && !(await pages()).some((p) => p.title === 'to stop Page'), 'stop: nothing created, no further request')

  // ---- 9. History: reopening keeps the steps as they were ----
  await page.click('.ai-title')
  await page.waitForSelector('.menu.ai-menu')
  await page.click('.menu.ai-menu .item:has-text("Getting started Below Meeting notes")')
  eq('history: steps rendered again from storage', await page.evaluate(() => [...document.querySelectorAll('.ai-a')].map((a) => [...a.querySelectorAll('.ai-step')].map((e) => e.className.replace('ai-step ', '')))),
    [['done', 'done w'], ['denied w'], ['done w', 'done w'], ['denied w']])
  eq('history: perm restored with the chat', await page.locator('.ai-perm-btn').textContent(), 'Allow edits automatically')

  // ---- 9b. Several read calls in one turn: sends parallel_tool_calls, the batch runs at once and is asked about only once more ----
  const nreq9 = reqs.length
  queue = [
    { calls: [['search_pages', { query: 'Meeting notes' }], ['read_page', { page_id: 'p-start' }], ['read_page', { page_id: made.id }]] },
    { text: 'Found.' },
  ]
  await send('Meeting notesWhere is this? Read the Page')
  await idle()
  eq('batch: three reads in one turn → one follow-up request', reqs.length, nreq9 + 2)
  ok(reqs[nreq9]._raw && reqs[nreq9]._raw.parallel_tool_calls === true, 'batch: parallel_tool_calls sent', reqs[nreq9]._raw && reqs[nreq9]._raw.parallel_tool_calls)
  ok(/same turn/.test(reqs[nreq9].messages[0].content), 'batch: system prompt says to batch independent reads in one turn', reqs[nreq9].messages[0].content.slice(0, 300))
  const asst9 = reqs[nreq9 + 1].messages.find((m) => m.role === 'assistant' && m.tool_calls)
  const tm9 = toolMsgs(reqs[nreq9 + 1])
  eq('batch: calls paired with results in order', tm9.map((t) => t.id), asst9.tool_calls.map((c) => c.id))
  ok(tm9[0].r.results.some((x) => x.id === made.id) && tm9[1].r.title === 'Getting started' && tm9[2].r.title === 'Meeting notes', 'batch: all three read results returned', tm9.map((t) => t.r.title || t.r.results))

  // ---- 9c. A model that rejects parallel_tool_calls: resend without it and remember that model ----
  const nreq9c = reqs.length
  queue = [
    { error: [400, "'parallel_tool_calls' is not supported with this model."], ifTools: true },
    { calls: [['list_pages', {}]] },
    { text: 'Listsaw.' },
  ]
  await send('Page List Show')
  await idle()
  eq('parallel reject: resent without the flag, loop continues', reqs.length, nreq9c + 3)
  ok(reqs[nreq9c]._raw.parallel_tool_calls === true && reqs[nreq9c + 1]._raw.parallel_tool_calls === undefined && !!reqs[nreq9c + 1].tools, 'parallel reject: retry drops parallel_tool_calls, keeps tools', [reqs[nreq9c]._raw.parallel_tool_calls, reqs[nreq9c + 1]._raw.parallel_tool_calls])
  ok(/Listsaw/.test(await page.locator('.ai-a:last-child .ai-md').last().textContent()), 'parallel reject: final answer shown')

  // ---- 10. A model that cannot use tools: resend without tools and say so ----
  await page.click('.ai-ib[title="New chat"]')
  queue = [{ error: [400, "'tools' is not supported with this model."], ifTools: true }, { text: 'I can only chat.' }]
  const nreq10 = reqs.length
  await send('Page Make it')
  await idle()
  ok(reqs.length === nreq10 + 2 && reqs[nreq10].tools && !reqs[nreq10 + 1].tools, 'no tools: resent without tools')
  ok(/Tool does not support calls/.test(await page.locator('.ai-a:last-child .ai-note').textContent()) && /only chat/.test(await page.locator('.ai-a:last-child .ai-md').textContent()), 'no tools: answer shown with a note')
  queue = [{ text: 'Chat again' }]
  await send('Again')
  await idle()
  ok(!last().tools && !/careful agent/.test(last().messages[0].content), 'no tools: not offered again for this model')

  await page.screenshot({ path: H.tmp('shot-agent.png') })
  ok(reqs.length > 0 && reqs.map((r) => r._api).every((a) => a === 'responses'), 'OpenAI requests go through the Responses API', [...new Set(reqs.map((r) => r._api))])
  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
