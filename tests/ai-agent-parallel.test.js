// AI 에이전트 병렬 도구 호출: 한 턴에 여러 읽기 호출을 보내면 한 번에 실행되고 한 번만 더 묻는다.
// CommandCode(유일한 등록 프로바이더) Chat Completions 경로를 가로채 본다. (ai-agent.test.js는 OpenAI 시절 것이라 이 배포본에서는 돌지 않는다.)
const H = require('./lib/harness'), { ok, eq } = H
;(async () => {
  const { page, errs } = await H.open({ kind: 'empty+hook', edit: true, ignore: /ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_FILE_NOT_FOUND|status of 40[0-4]/ })
  const ev = (s) => page.evaluate((x) => window.__ev(x), s)
  await page.evaluate((k) => localStorage.setItem('offidia:ai-providers', JSON.stringify({ commandcode: { key: k } })), 'user_testkey1234')

  const reqs = []
  let queue = []
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  const data = (o) => `data: ${JSON.stringify(o)}\n\n`
  let seq = 0
  await page.route('https://api.commandcode.ai/provider/v1/chat/completions', async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const body = JSON.parse(req.postData() || '{}')
    reqs.push(body)
    let r = queue[0] || { text: '(대본 None)' }
    if (r.error && (!r.ifTools || body.tools)) { queue.shift(); return route.fulfill({ status: r.error[0], headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ error: { message: r.error[1] } }) }) }
    if (r.error) { queue.shift(); r = queue[0] || { text: '(대본 None)' } }
    queue.shift()
    const calls = (r.calls || []).map(([name, args]) => ({ id: 'call_' + ++seq, name, args: JSON.stringify(args) }))
    let sse = ''
    if (r.text) for (const part of r.text.match(/[\s\S]{1,6}/g)) sse += data({ choices: [{ index: 0, delta: { content: part } }] })
    calls.forEach((c, i) => {
      sse += data({ choices: [{ index: 0, delta: { tool_calls: [{ index: i, id: c.id, type: 'function', function: { name: c.name, arguments: '' } }] } }] })
      for (const part of c.args.match(/[\s\S]{1,9}/g)) sse += data({ choices: [{ index: 0, delta: { tool_calls: [{ index: i, function: { arguments: part } }] } }] })
    })
    sse += data({ choices: [{ index: 0, delta: {}, finish_reason: calls.length ? 'tool_calls' : 'stop' }] }) + 'data: [DONE]\n\n'
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'text/event-stream' }, body: sse })
  })
  const idle = () => page.waitForFunction(() => !document.querySelector('.ai-a.busy'))
  const send = async (text) => { await page.fill('.ai-input', text); await page.press('.ai-input', 'Enter') }
  const toolMsgs = (body) => body.messages.filter((m) => m.role === 'tool').map((m) => ({ id: m.tool_call_id, r: JSON.parse(m.content) }))
  const stepTexts = () => page.evaluate(() => [...document.querySelectorAll('.ai-a:last-child .ai-step')].map((e) => e.className.replace('ai-step ', '') + ' | ' + e.querySelector('.ai-step-t').textContent))

  await page.keyboard.press('Control+j')
  await page.waitForSelector('.ai-panel')
  await page.click('.ai-perm-btn')
  await page.click('.menu.ai-perm-menu .item:has-text("Ask before editing")')

  // ---- 1. 한 턴의 여러 읽기 호출(검색 + 다른 오프셋으로 읽기 둘) → 한 번만 더 묻고 결과가 순서대로 짝지어진다 ----
  const n1 = reqs.length
  queue = [
    { calls: [['search_pages', { query: 'Starts with' }], ['read_page', { page_id: 'p-start', offset: 0 }], ['read_page', { page_id: 'p-start', offset: 2 }]] },
    { text: '찾았습니다.' },
  ]
  await send('Starts with Page를 찾아서 읽어 봐')
  await idle()
  eq('batch: three reads in one turn, one follow-up request', reqs.length, n1 + 2)
  ok(reqs[n1].parallel_tool_calls === true, 'batch: parallel_tool_calls sent', reqs[n1].parallel_tool_calls)
  ok(/same turn/.test(reqs[n1].messages[0].content), 'batch: system prompt says to batch independent reads in one turn')
  const asst = reqs[n1 + 1].messages.find((m) => m.role === 'assistant' && m.tool_calls)
  const tm = toolMsgs(reqs[n1 + 1])
  eq('batch: calls paired with results in order', tm.map((t) => t.id), asst.tool_calls.map((c) => c.id))
  ok(Array.isArray(tm[0].r.results) && tm[1].r.title && tm[2].r.title === tm[1].r.title && tm[1].r.blocks[0].id !== tm[2].r.blocks[0].id, 'batch: search + both offset reads returned', tm.map((t) => t.r.title || 'search'))

  // ---- 2. parallel_tool_calls를 거부하는 모델: 플래그만 빼고 다시 보내고 그 모델은 기억한다 ----
  const n2 = reqs.length
  queue = [
    { error: [400, "'parallel_tool_calls' is not supported with this model."], ifTools: true },
    { calls: [['list_pages', {}]] },
    { text: 'List을 봤습니다.' },
  ]
  await send('Page List 보여 줘')
  await idle()
  eq('parallel reject: resent without flag, loop continues', reqs.length, n2 + 3)
  ok((reqs[n2] || {}).parallel_tool_calls === true && (reqs[n2 + 1] || {}).parallel_tool_calls === undefined && !!(reqs[n2 + 1] || {}).tools, 'parallel reject: retry drops only parallel_tool_calls, keeps tools', [(reqs[n2] || {}).parallel_tool_calls, (reqs[n2 + 1] || {}).parallel_tool_calls])
  ok(/List을 봤습니다/.test(await page.locator('.ai-a:last-child .ai-md').last().textContent()), 'parallel reject: final answer shown')

  // ---- 3. 같은 턴의 쓰기 둘: 거부하면 둘째는 건너뛰고(실행 금지) 이어 묻지 않는다 ----
  const firstBlock = await ev("pageById('p-start').blocks[0].id")
  const before3 = await ev("blockPlain(pageById('p-start').blocks[0])")
  const n3 = reqs.length
  queue = [{ calls: [['update_block', { page_id: 'p-start', block_id: firstBlock, markdown: '## 바뀐 Title' }], ['delete_page', { page_id: 'p-start' }]] }]
  await send('Title 바꾸고 이 Page 지워 줘')
  await page.waitForSelector('.ai-ask')
  await page.click('.ai-ask-b:has-text("Deny")')
  await idle()
  const steps3 = await stepTexts()
  ok(steps3.length === 2 && /^denied/.test(steps3[0]) && /^skipped/.test(steps3[1]), 'segment: denied write skips later write in same turn', steps3)
  eq('segment: nothing applied', await ev("blockPlain(pageById('p-start').blocks[0])"), before3)
  ok(await ev("!!pageById('p-start')"), 'segment: page not trashed')
  eq('segment: deny without feedback stops the loop', reqs.length, n3 + 1)

  // ---- 4. 읽기 12개(10개 넘는 구간): 청크를 나눠 실행해도 전부 짝지어진다 ----
  const n4 = reqs.length
  queue = [
    { calls: Array.from({ length: 12 }, (_, i) => ['read_page', { page_id: 'p-start', offset: i }]) },
    { text: '다 읽었습니다.' },
  ]
  await send('Page를 끝까지 읽어 봐')
  await idle()
  eq('chunk: 12 reads, one follow-up request', reqs.length, n4 + 2)
  const asst4 = [...reqs[n4 + 1].messages].reverse().find((m) => m.role === 'assistant' && m.tool_calls)
  const tm4 = toolMsgs(reqs[n4 + 1]).slice(-12)
  eq('chunk: all 12 paired in order', tm4.map((t) => t.id), asst4.tool_calls.map((c) => c.id))
  ok(tm4.every((t) => t.r.title === 'Getting started'), 'chunk: every read returned the page')

  // ---- 5. 읽기 → 쓰기 한 턴: 읽기가 먼저 끝난 뒤 묻고, 둘 다 순서대로 기록된다 ----
  const blk5 = await ev("pageById('p-start').blocks[0].id")
  const n5 = reqs.length
  queue = [
    { calls: [['read_page', { page_id: 'p-start' }], ['update_block', { page_id: 'p-start', block_id: blk5, markdown: '## 바뀐 Title' }]] },
    { text: '바꿨습니다.' },
  ]
  await send('읽고 나서 Title을 바꿔 줘')
  await page.waitForSelector('.ai-ask')
  await page.keyboard.press('Enter')
  await idle()
  eq('order: read+write in one turn, one follow-up', reqs.length, n5 + 2)
  const tm5 = toolMsgs(reqs[n5 + 1]).slice(-2)
  ok(tm5.length === 2 && tm5[0].r.title === 'Getting started' && tm5[1].r.ok === true, 'order: read result before write result, both applied', tm5.map((t) => t.r.title || t.r.ok))
  eq('order: block changed', await ev("blockPlain(pageById('p-start').blocks[0])"), '바뀐 Title')

  // ---- 6. 거부하며 말 남기기: 그 턴은 건너뛰되 루프는 이어진다(go=true) ----
  const n6 = reqs.length
  queue = [
    { calls: [['update_block', { page_id: 'p-start', block_id: blk5, markdown: '## 또 바꾸기' }]] },
    { text: '알겠습니다. 그대로 두겠습니다.' },
  ]
  await send('Title을 또 바꿔 줘')
  await page.waitForSelector('.ai-ask')
  await page.click('.ai-input')
  await page.keyboard.type('Title은 그대로 둬')
  await page.keyboard.press('Enter')
  await idle()
  eq('deny-feedback: loop continues to the model', reqs.length, n6 + 2)
  const den6 = toolMsgs(reqs[n6 + 1]).pop()
  ok(den6.r.ok === false && den6.r.denied === true && /Title은 그대로 둬/.test(den6.r.message), 'deny-feedback: feedback sent as tool result', den6.r)
  eq('deny-feedback: block unchanged', await ev("blockPlain(pageById('p-start').blocks[0])"), '바뀐 Title')

  ok(!errs.length, 'no console errors', errs.slice(0, 5))
  await H.closeAll(); process.exit(H.fails() ? 1 : 0)
})()
