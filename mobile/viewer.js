'use strict'

window.offidiaMobile = (() => {
  const { App, Filesystem, Preferences, CapacitorHttp, OffidiaCredentials, PushNotifications, LocalNotifications } = window.Capacitor.Plugins
  const storage = { directory: 'DATA', encoding: 'utf8' }
  const indexKey = 'offidia-library'
  let state = { documents: [], active: null, settings: {}, auto: true }
  let queue = Promise.resolve()
  let pendingRefresh
  let renderer, picker
  const active = () => state.documents.find(doc => doc.id === state.active)
  const filePath = (snapshot) => 'library/' + snapshot + '.json'
  let startupError
  const otaUrl = 'https://offidia.advancequiz.cloud/mobile/ota.json'
  const otaKey = 'offidia-ota'
  const verCmp = (a, b) => {
    const pa = String(a).split(/[.-]/).map((n) => parseInt(n, 10) || 0)
    const pb = String(b).split(/[.-]/).map((n) => parseInt(n, 10) || 0)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] || 0) - (pb[i] || 0)
      if (d) return d > 0 ? 1 : -1
    }
    return 0
  }
  async function checkOta() {
    try {
      if (!window.__OFFIDIA_VERSION || !CapacitorHttp) return false
      const res = await CapacitorHttp.request({ method: 'GET', url: otaUrl, responseType: 'json', connectTimeout: 5000, readTimeout: 8000 })
      if (res?.status !== 200 || !res.data?.version || !res.data?.url) return false
      if (verCmp(res.data.version, window.__OFFIDIA_VERSION) <= 0) return false
      const saved = await Preferences.get({ key: otaKey })
      if (saved?.value === res.data.version) return false
      const file = await CapacitorHttp.request({ method: 'GET', url: res.data.url, responseType: 'text', connectTimeout: 8000, readTimeout: 30000 })
      if (file?.status !== 200 || typeof file.data !== 'string' || !file.data.includes('offidiaMobile')) return false
      await Filesystem.writeFile({ ...storage, path: 'ota/index.html', data: file.data, recursive: true })
      await Preferences.set({ key: otaKey, value: res.data.version })
      const { uri } = await Filesystem.getUri({ ...storage, path: 'ota/index.html' })
      window.location.replace(window.Capacitor.convertFileSrc(uri))
      return true
    } catch { return false }
  }
  const loadIndex = Preferences.get({ key: indexKey }).then(({ value }) => {
    if (!value) return
    state = JSON.parse(value)
    for (const [key, setting] of Object.entries(state.settings ?? {})) {
      if (setting === null) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify(setting))
    }
  }).catch(error => { startupError = error })
  const prepare = loadIndex.then(checkOta).then((updated) => updated ? new Promise(() => {}) : undefined).catch(error => { startupError = error })

  async function commit(next) {
    await Preferences.set({ key: indexKey, value: JSON.stringify(next) })
    state = next
  }

  function replace(record, isActive = false) {
    const exists = state.documents.some(doc => doc.id === record.id)
    const documents = exists ? state.documents.map(doc => doc.id === record.id ? record : doc) : [...state.documents, record]
    return commit({ ...state, documents, active: isActive ? record.id : state.active })
  }

  function mutate(task) {
    const next = queue.then(task)
    queue = next.catch(() => {})
    return next
  }

  const showError = error => renderer.toast(error.message || String(error), 5000)
  const run = task => mutate(task).catch(showError)

  async function read(record) {
    const snapshot = await Filesystem.readFile({ ...storage, path: filePath(record.snapshot) })
    return renderer.parse('snapshot.json', snapshot.data)
  }

  async function discard(snapshot) {
    if (snapshot) await Filesystem.deleteFile({ ...storage, path: filePath(snapshot) }).catch(() => {})
  }

  async function save(record, doc, select = false, render = true) {
    const snapshot = crypto.randomUUID()
    await Filesystem.writeFile({ ...storage, path: filePath(snapshot), data: JSON.stringify(doc), recursive: true })
    const next = { ...record, snapshot, title: record.customTitle || doc.title || 'Untitled' }
    try {
      await replace(next, select)
    } catch (error) {
      await discard(snapshot)
      throw error
    }
    await discard(record.snapshot)
    if (render && state.active === next.id) renderer.open(doc, next.page, !select)
  }

  function endpoint(value) {
    const url = new URL(value)
    const loopback = url.hostname === '127.0.0.1' && url.protocol === 'http:'
    if ((!loopback && url.protocol !== 'https:') || url.username || url.password || url.hash) {
      throw new Error('Enter an HTTPS document URL. Enter the username and password below.')
    }
    return url
  }

  async function request(record, method, headers, data, credentials) {
    const url = endpoint(record.url)
    const secret = credentials ?? (record.auth ? await OffidiaCredentials.get({ id: record.id }) : null)
    if (secret?.username) {
      if (url.protocol !== 'https:') throw new Error('Connect WebDAV that requires authentication over HTTPS.')
      headers.Authorization = 'Basic ' + btoa(Array.from(new TextEncoder().encode(secret.username + ':' + secret.password), byte => String.fromCharCode(byte)).join(''))
    }
    let response
    try {
      response = await CapacitorHttp.request({
        method, url: url.href, headers, data, responseType: 'text',
        connectTimeout: 8000, readTimeout: 12000, disableRedirects: true,
      })
    } catch {
      throw new Error('Cannot reach the sync server. Archived documents can be opened offline.')
    }
    if (response.status === 401 || response.status === 403) throw new Error('Check WebDAV authentication. Disconnect, then connect again.')
    return response
  }

  const responseEtag = response => Object.entries(response.headers ?? {}).find(([key]) => key.toLowerCase() === 'etag')?.[1]

  async function fetchRemote(record, credentials) {
    const url = endpoint(record.url)
    const headers = { 'Cache-Control': 'no-cache' }
    if (record.etag) headers['If-None-Match'] = record.etag
    const response = await request(record, 'GET', headers, undefined, credentials)
    if (response.status === 304) return null
    if (response.status !== 200) throw new Error('Sync failed (HTTP ' + response.status + ')')
    const name = /\.json$/i.test(url.pathname) ? 'remote.json' : 'remote.html'
    const data = typeof response.data === 'string' ? response.data : JSON.stringify(response.data)
    const doc = await renderer.parse(name, data)
    if (record.docId && record.docId !== doc.docId) throw new Error('The server URL returned a different Offidia document.')
    return { doc, etag: responseEtag(response), shell: data }
  }

  async function pushRemote(record) {
    const previous = await fetchRemote({ ...record, etag: undefined })
    if (!record.etag || record.etag.startsWith('W/') || record.etag !== previous.etag) {
      throw new Error('Could not verify the server version, or it was changed elsewhere. Your changes on this device were kept.')
    }
    const doc = await read(record)
    const json = /\.json$/i.test(endpoint(record.url).pathname)
    const data = json ? JSON.stringify(doc) : renderer.portable(previous.shell, doc)
    if (!data) throw new Error('Upload stopped because the server document format could not be preserved.')
    const response = await request(record, 'PUT', {
      'If-Match': record.etag,
      'Content-Type': json ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8',
    }, data)
    if (response.status < 200 || response.status >= 300) throw new Error('Upload failed (HTTP ' + response.status + '). Your changes on this device were kept.')
    await mutate(async () => {
      const current = state.documents.find(doc => doc.id === record.id)
      if (current?.url !== record.url || !current.pending) return
      await replace({ ...current, etag: responseEtag(response), pending: current.snapshot !== record.snapshot })
      renderer.refreshStatus()
    })
  }

  async function refreshAll() {
    let error
    for (const record of state.documents) {
      if (!record.url) continue
      try {
        if (record.pending) { await pushRemote(record); continue }
        const incoming = await fetchRemote(record)
        if (!incoming) continue
        await mutate(async () => {
          const current = state.documents.find(doc => doc.id === record.id)
          if (current?.url !== record.url || current.snapshot !== record.snapshot || current.pending) return
          if (state.active === current.id && renderer.current().dirty) return
          await save({ ...current, etag: incoming.etag }, incoming.doc)
        })
      } catch (reason) { error = reason }
    }
    if (error) throw error
  }

  function refresh() {
    pendingRefresh ??= refreshAll().finally(() => { pendingRefresh = null })
    return pendingRefresh
  }

  function importFile() {
    if (!picker) {
      picker = renderer.h('input', { type: 'file', accept: '.html,.htm,.json', hidden: true,
        onchange: () => {
          const file = picker.files[0]
          picker.value = ''
          if (!file) return
          void run(async () => {
            const doc = await renderer.parse(file.name, await file.text())
            await save({ id: crypto.randomUUID(), docId: doc.docId }, doc, true)
          })
        }
      })
      document.body.append(picker)
    }
    picker.click()
  }

  async function connect(localId) {
    const { h, modal, tt, toast } = renderer
    const url = h('input', { type: 'url', placeholder: 'https://server/offidia.html' })
    const username = h('input', { type: 'text', autocomplete: 'username' })
    const password = h('input', { type: 'password', autocomplete: 'current-password' })
    const body = h('div', { class: 'x-form cl-form' },
      h('label', { class: 'cl-field' }, h('span', null, 'Document URL'), url),
      h('label', { class: 'cl-field' }, h('span', null, 'Username'), username),
      h('label', { class: 'cl-field' }, h('span', null, 'Password'), password))
    if (!await modal({ title: 'Connect WebDAV document', body,
      actions: [{ label: tt('취소') }, { label: tt('연결'), value: true, primary: true }] })) return
    const credentials = { username: username.value.trim(), password: password.value }
    password.value = ''
    try {
      const href = endpoint(url.value.trim()).href
      if (state.documents.some(doc => doc.url === href)) throw new Error('This document is already connected.')
      const local = localId ? state.documents.find(doc => doc.id === localId && !doc.url) : null
      if (localId && !local) throw new Error('Could not find the device document to connect.')
      const id = localId || crypto.randomUUID()
      const auth = !!credentials.username
      if (auth && new URL(href).protocol !== 'https:') throw new Error('Connect WebDAV that requires authentication over HTTPS.')
      const { doc, etag } = await fetchRemote({ url: href, docId: local?.docId }, credentials)
      await mutate(async () => {
        const current = localId ? state.documents.find(entry => entry.id === localId && !entry.url) : null
        if ((localId && !current) || state.documents.some(entry => entry.url === href)) throw new Error('The document connection state changed.')
        if (current?.editedLocally) throw new Error('A document has edits on this device. Open the remote document separately to check its contents.')
        if (auth) await OffidiaCredentials.set({ id, ...credentials })
        try {
          await save({ ...current, id, url: href, auth, docId: doc.docId, etag }, doc, true)
        } catch (error) {
          if (auth && !state.documents.some(entry => entry.id === id && entry.url)) await OffidiaCredentials.remove({ id })
          throw error
        }
      })
      toast('Connected the WebDAV document.')
    } catch (error) { showError(error) }
  }

  function showDocument(id) {
    return run(async () => {
      const record = state.documents.find(doc => doc.id === id)
      if (!record) return
      const doc = await read(record)
      await commit({ ...state, active: id })
      renderer.open(doc, record.page)
    })
  }

  async function rename(id) {
    const record = state.documents.find(doc => doc.id === id)
    if (!record) return
    const { h, modal, tt } = renderer
    const name = h('input', { type: 'text', value: record.title })
    const value = await modal({ title: tt('이름 바꾸기'), body: h('div', { class: 'x-form' }, name),
      actions: [{ label: tt('취소') }, { label: tt('확인'), primary: true, run: () => name.value.trim() }] })
    if (!value) return
    await run(async () => {
      const current = state.documents.find(doc => doc.id === id)
      if (current) await replace({ ...current, title: value, customTitle: value })
    })
  }

  async function remove(id) {
    const record = state.documents.find(doc => doc.id === id)
    if (!record) return
    const { modal, tt } = renderer
    const label = record.url ? 'Disconnect WebDAV' : 'Delete from device'
    if (!await modal({ title: label, body: record.title,
      actions: [{ label: tt('취소') }, { label, value: true, danger: true }] })) return
    await run(async () => {
      const current = state.documents.find(doc => doc.id === id)
      if (!current) return
      if (current.url) {
        await replace({ ...current, url: undefined, etag: undefined, auth: undefined, pending: undefined })
        if (current.auth) await OffidiaCredentials.remove({ id })
        return
      }
      await commit({
        ...state, documents: state.documents.filter(doc => doc.id !== id),
        active: state.active === id ? null : state.active,
      })
      await discard(current.snapshot)
      if (!state.active) renderer.open(renderer.demo)
    })
  }

  const pushReady = { done: false }
  const hashId = (key) => { let h = 0; for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 2147483000) + 1 }
  async function setupPush() {
    if (pushReady.done || !PushNotifications) return
    pushReady.done = true
    try {
      if (PushNotifications.createChannel) await PushNotifications.createChannel({ id: 'reminders', name: 'Reminders', description: 'Reminder notifications', importance: 5, sound: 'default', visibility: 1 })
      const perm = await PushNotifications.requestPermissions()
      if (perm && perm.receive !== 'granted') return
      await PushNotifications.addListener('registration', ({ value }) => { try { localStorage.setItem('offidia:fcm-token', JSON.stringify(value)) } catch {} })
      await PushNotifications.addListener('registrationError', () => {})
      await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const pageId = action?.notification?.data?.pageId
        if (pageId) location.hash = '#p/' + encodeURIComponent(pageId)
      })
      await PushNotifications.register()
    } catch {}
  }
  let localListening = false
  async function rescheduleLocal() {
    if (!LocalNotifications || !renderer?.reminders) return
    try {
      if (!localListening) {
        localListening = true
        await LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
          const pageId = e?.notification?.extra?.pageId
          if (pageId) location.hash = '#p/' + encodeURIComponent(pageId)
        })
      }
      const perm = await LocalNotifications.checkPermissions?.()
      if (!perm || perm.display !== 'granted') {
        const asked = await LocalNotifications.requestPermissions()
        if (!asked || asked.display !== 'granted') return
      }
      const pending = await LocalNotifications.getPending()
      if (pending?.notifications?.length) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) })
      const now = Date.now()
      const list = (renderer.reminders() || []).filter((r) => r && Number.isFinite(r.at) && r.at > now - 60000).slice(0, 64)
      if (!list.length) return
      await LocalNotifications.schedule({ notifications: list.map((r) => ({
        id: hashId(r.key),
        title: '🔔 ' + (r.pageTitle || 'Offidia'),
        body: r.text || '',
        channelId: 'reminders',
        extra: { key: r.key, pageId: r.pageId || null, blockId: r.blockId || null },
        schedule: { at: new Date(Math.max(r.at, now + 1000)), allowWhileIdle: true },
      })) })
    } catch {}
  }

  return {
    prepare,
    storageStatus: () => active()?.pending ? 'pending' : 'saved',
    async enterEdit() {
      const doc = renderer.current()
      if (active()?.docId !== doc.docId) {
        await mutate(async () => save({ id: crypto.randomUUID(), docId: doc.docId, page: doc.page },
          await renderer.parse('local.json', doc.body), true, false)).catch(showError)
      }
      if (active()?.docId === doc.docId) renderer.setMode('edit')
    },
    async newDocument() {
      await this.finishSave()
      const doc = renderer.blank()
      await mutate(() => save({ id: crypto.randomUUID(), docId: doc.docId }, doc, true))
        .then(() => renderer.setMode('edit')).catch(showError)
    },
    changed() {
      void rescheduleLocal()
      const edit = renderer.current()
      const id = active()?.id
      void run(async () => {
        const record = state.documents.find(entry => entry.id === id)
        if (record?.docId !== edit.docId) return
        await save({ ...record, page: edit.page, pending: !!record.url, editedLocally: !record.url }, await renderer.parse('local.json', edit.body), false, false)
        renderer.saved(edit.docId, edit.rev)
      })
    },
    async finishSave(notify = false) {
      await queue
      if (renderer.current().dirty) {
        this.changed()
        await queue
      }
      if (notify && !renderer.current().dirty) renderer.toast(renderer.tt('저장했습니다'))
    },
    async downloadCopy() {
      const response = await fetch('desktop.html')
      if (!response.ok) throw new Error('Could not read the HTML to export.')
      const shell = await response.text()
      renderer.download(renderer.portable(shell, await renderer.parse('local.json', renderer.current().body)))
    },
    documentMenu() {
      const record = active()
      return [
        { section: 'On this device' },
        ...state.documents.map(doc => ({
          label: doc.title, icon: doc.url ? 'cloud' : 'file-text', checked: doc.id === state.active,
          action: () => showDocument(doc.id),
        })),
        record && { label: 'Rename in device list…', icon: '✎', action: () => rename(record.id) },
        record && !record.url && { label: 'Delete from device', icon: 'trash-2', action: () => remove(record.id) },
      ]
    },
    connectionMenu() {
      const { tt } = renderer
      const record = active()
      const linked = state.documents.some(doc => doc.url)
      return [
        { label: 'Dropbox / Google Drive…', icon: 'cloud', action: renderer.connectCloud },
        { label: 'Open file as new document…', icon: 'download', action: importFile },
        { label: 'Connect WebDAV document…', icon: 'cloud', action: () => connect() },
        record && !record.url && { label: 'Connect this document to WebDAV…', icon: 'cloud', action: () => connect(record.id) },
        record?.url && { label: 'Disconnect WebDAV', icon: 'trash-2', action: () => remove(record.id) },
        linked && { section: tt('동기화') },
        linked && { label: 'Sync now', icon: 'cloud', action: async () => {
          try { await refresh(); renderer.toast('Synced.') } catch (error) { showError(error) }
        } },
        linked && { label: 'Auto sync', checked: state.auto, action: () => run(() => commit({ ...state, auto: !state.auto })) },
      ]
    },
    rememberSetting(key, value) {
      if (!renderer || !/^offidia:(theme$|lang$|viewer-zoom$|mode:|side-|expanded:|recent:)/.test(key)) return
      return run(() => commit({ ...state, settings: { ...state.settings, [key]: value ?? null } }))
    },
    visit(page) {
      const id = state.active
      if (!id) return
      void run(async () => {
        const doc = state.documents.find(entry => entry.id === id)
        if (doc && doc.page !== page) await replace({ ...doc, page })
      })
    },
    async start(api) {
      renderer = api

      document.body.classList.add('mobile-viewer')
      let snapshot
      try {
        if (active()) snapshot = await read(active())
      } catch (error) { startupError = error }
      api.boot({ doc: snapshot || renderer.demo, page: snapshot ? active().page : null })
      if (snapshot) api.restoreMode()
      if (startupError) void run(() => { throw startupError })
      const autoSync = () => {
        if (state.auto && !pendingRefresh && state.documents.some(doc => doc.url)) void refresh().catch(showError)
      }
      await App.addListener('appStateChange', ({ isActive }) => { if (isActive) { autoSync(); void rescheduleLocal() } })
      window.addEventListener('online', autoSync)
      void setupPush()
      void rescheduleLocal()
      setInterval(() => { if (!document.hidden) void rescheduleLocal() }, 60000)
      setInterval(() => { if (!document.hidden && navigator.onLine) autoSync() }, 30000)
      autoSync()
    }
  }
})()
