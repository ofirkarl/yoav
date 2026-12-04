/* יואב מחוץ ל-Claude: אותו ממשק window.claude.use שהאפליקציה מכירה, מעל Google (Gmail, Drive) ו-Gemini.
   הנתונים נשמרים בתיקייה "יואב · נתוני אפליקציה" ב-Drive של המשתמש. ההתחברות והטוקן נשארים בדפדפן בלבד. */
(function () {
  'use strict';
  const CFG = window.YOAV_CONFIG || {};
  const SCOPES = 'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose';
  const DATA_FOLDER = 'יואב · נתוני אפליקציה';
  const G = 'https://gmail.googleapis.com/gmail/v1/users/me/';
  const D = 'https://www.googleapis.com/drive/v3/';
  const DU = 'https://www.googleapis.com/upload/drive/v3/';

  /* ---------------- auth ---------------- */
  let tok = null, exp = 0, tc = null, waiters = [];
  try { const s = JSON.parse(localStorage.getItem('yv:tok') || 'null'); if (s && s.exp > Date.now() + 60000) { tok = s.t; exp = s.exp; } } catch (_) {}
  const valid = () => tok && Date.now() < exp - 60000;
  function gis() {
    return new Promise(res => { (function w() { if (window.google && google.accounts && google.accounts.oauth2) res(); else setTimeout(w, 150); })(); });
  }
  function gateEl() {
    let g = document.getElementById('yvGate');
    if (g) return g;
    g = document.createElement('div'); g.id = 'yvGate';
    g.innerHTML = '<div class="yvg-card"><svg viewBox="0 0 64 64" width="72" height="72" aria-hidden="true"><rect x="20" y="6" width="34" height="44" rx="7" fill="#F27766" transform="rotate(8 37 28)"/><path d="M15 12 H35 L47 24 V53 Q47 58 42 58 H15 Q10 58 10 53 V17 Q10 12 15 12 Z" fill="#F1F0E6"/><path d="M35 12 V20 Q35 24 39 24 H47 Z" fill="#F6B27A"/><path d="M18 36 L24 42 L36 30" fill="none" stroke="#0D2B30" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '<h1>יואב</h1><p id="yvgMsg">כדי לראות את המיילים, הקבלות והתיקייה ב-Drive, צריך להתחבר לחשבון Google.</p><button type="button" id="yvgBtn">התחבר עם Google</button></div>';
    const st = document.createElement('style');
    st.textContent = '#yvGate{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:24px;background:#0D2B30 radial-gradient(60% 40% at 15% 15%,rgba(246,178,122,.3),transparent 70%);color:#F1F0E6;font-family:Rubik,system-ui,sans-serif;direction:rtl}' +
      '#yvGate .yvg-card{max-width:380px;width:100%;display:flex;flex-direction:column;align-items:center;gap:16px;text-align:center}#yvGate h1{margin:0;color:#F1F0E6;font:600 40px Fredoka,Rubik,sans-serif}#yvGate p{margin:0;color:#A6BDB8;line-height:1.6}' +
      '#yvGate button{width:100%;height:56px;border:0;border-radius:999px;font:600 17px Rubik,sans-serif;color:#2E1408;background:linear-gradient(180deg,#FBC69A,#F6B27A 55%,#E8935A);box-shadow:0 14px 28px -12px rgba(232,147,90,.65)}';
    document.head.appendChild(st); document.body.appendChild(g);
    g.querySelector('#yvgBtn').onclick = () => signIn();
    checkReady();
    return g;
  }
  /* Two ways to stay signed in:
     1. With the yoav-auth server (CFG.AUTH_URL, on Supabase): signing in once gives an encrypted
        refresh token kept in this browser, and the server swaps it for a new 1-hour token whenever
        needed, with no taps and no Google window.
     2. Without it (server not set up yet): Google's browser-only token, renewed on the next tap
        in the last 10 minutes of the hour. */
  const AUTH = CFG.AUTH_URL || '';
  let renewing = false, cc = null, refreshing = null, isReady = false, timer = 0;
  /* ask the server whether it is set up: on load, whenever the app comes back to the screen, and when
     the sign-in screen shows (so a page left open from before the server was ready still uses it) */
  function checkReady() { if (AUTH && !isReady) fetch(AUTH).then(r => r.json()).then(j => { isReady = !!j.ready; }).catch(() => {}); }
  checkReady();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkReady(); });
  const gateMsg = t => { const m = document.getElementById('yvgMsg'); if (m && document.getElementById('yvGate')) m.textContent = t; };
  function setTok(t, sec) {
    tok = t; exp = Date.now() + (sec || 3600) * 1000;
    try { localStorage.setItem('yv:tok', JSON.stringify({ t: tok, exp })); localStorage.setItem('yv:ok', '1'); } catch (_) {}
    const g = document.getElementById('yvGate'); if (g) g.remove();
    const w = waiters; waiters = []; w.forEach(f => f(tok));
    rememberEmail(); schedule();
  }
  /* renew 5 minutes before the hour is up, and again whenever the app comes back to the screen */
  function schedule() {
    clearTimeout(timer);
    if (!localStorage.getItem('yv:rt')) return;
    timer = setTimeout(refresh, Math.max(0, exp - Date.now() - 5 * 60000));
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !valid()) refresh(); });
  function refresh() {
    const rt = localStorage.getItem('yv:rt');
    if (!AUTH || !rt) return Promise.resolve(false);
    if (refreshing) return refreshing;
    refreshing = fetch(AUTH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'refresh', rt }) })
      .then(async r => {
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.access_token) { setTok(j.access_token, j.expires_in); return true; }
        if (r.status === 401) { try { localStorage.removeItem('yv:rt'); } catch (_) {} }
        return false;
      })
      .catch(() => false)
      .finally(() => { refreshing = null; });
    return refreshing;
  }
  async function signIn(silent) {
    silent = silent === true;
    await gis();
    if (isReady && !silent) return codeSignIn();
    if (!tc) tc = google.accounts.oauth2.initTokenClient({
      client_id: CFG.CLIENT_ID, scope: SCOPES,
      login_hint: localStorage.getItem('yv:email') || undefined,
      callback: r => {
        renewing = false;
        if (r && r.access_token) setTok(r.access_token, r.expires_in);
        else gateMsg('ההתחברות לא הושלמה. נסה שוב.');
      },
      error_callback: () => { renewing = false; gateMsg('החלון של Google נסגר. לחץ שוב כדי להתחבר.'); }
    });
    renewing = true;
    tc.requestAccessToken({ prompt: localStorage.getItem('yv:ok') ? '' : 'consent' });
  }
  function codeSignIn() {
    if (!cc) cc = google.accounts.oauth2.initCodeClient({
      client_id: CFG.CLIENT_ID, scope: SCOPES, ux_mode: 'popup',
      login_hint: localStorage.getItem('yv:email') || undefined,
      callback: async r => {
        if (!r || !r.code) { gateMsg('ההתחברות לא הושלמה. נסה שוב.'); return; }
        gateMsg('מתחבר…');
        try {
          const x = await fetch(AUTH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'exchange', code: r.code }) });
          const j = await x.json().catch(() => ({}));
          if (j.access_token) { try { if (j.rt) localStorage.setItem('yv:rt', j.rt); } catch (_) {} setTok(j.access_token, j.expires_in); }
          else if (j.retry) gateMsg('עוד צעד אחד: לחץ שוב "התחבר עם Google" ואשר את הגישה. מעכשיו זה יישאר מחובר.');
          else gateMsg('ההתחברות לא הושלמה (' + (j.error || x.status) + '). נסה שוב.');
        } catch (_) { gateMsg('אין חיבור לשרת ההתחברות. בדוק את האינטרנט ונסה שוב.'); }
      },
      error_callback: () => gateMsg('החלון של Google נסגר. לחץ שוב כדי להתחבר.')
    });
    cc.requestCode();
  }
  /* The account's address, so Google does not ask which account to use. */
  async function rememberEmail() {
    if (localStorage.getItem('yv:email')) return;
    try { const r = await fetch(G + 'profile', { headers: { Authorization: 'Bearer ' + tok } }); if (r.ok) { const p = await r.json(); if (p.emailAddress) localStorage.setItem('yv:email', p.emailAddress); } } catch (_) {}
  }
  /* Way 2 only: Google renews a browser-only token just from a tap (it needs a popup), so in the last
     10 minutes of the hour the next tap anywhere renews it quietly (the Google window opens and closes). */
  document.addEventListener('click', e => {
    if (isReady || renewing || !localStorage.getItem('yv:ok')) return;
    if (e.target && e.target.closest && e.target.closest('#yvGate')) return;
    if (tok && Date.now() < exp - 10 * 60000) return;
    signIn(true);
  }, true);
  async function token() {
    if (valid()) return tok;
    if (await refresh() && valid()) return tok;
    return new Promise(res => {
      waiters.push(res);
      /* while a quiet renewal is running, give it a few seconds before showing the sign-in screen */
      const show = () => { if (renewing) setTimeout(() => { if (!valid()) gateEl(); }, 5000); else gateEl(); };
      if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
    });
  }
  schedule();

  /* ---------------- http ---------------- */
  async function api(url, opt, raw) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const t = await token();
      const o = Object.assign({}, opt || {}); o.headers = Object.assign({ Authorization: 'Bearer ' + t }, (opt && opt.headers) || {});
      let r;
      try { r = await fetch(url, o); } catch (e) { if (attempt < 2) { await sleep(1500); continue; } throw { code: 'network', retryable: true, message: 'אין חיבור לאינטרנט' }; }
      if (r.status === 401) { tok = null; try { localStorage.removeItem('yv:tok'); } catch (_) {} continue; }
      if (r.status === 429 || r.status >= 500) { if (attempt < 2) { await sleep(2000 * (attempt + 1)); continue; } throw { code: r.status === 429 ? 'rate_limited' : 'tool_error', retryable: true, message: 'Google ' + r.status }; }
      if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch (_) {} throw { code: 'tool_error', message: 'Google ' + r.status + (m ? ': ' + m : '') }; }
      return raw ? r : (r.status === 204 ? {} : r.json());
    }
    throw { code: 'session_expired', message: 'צריך להתחבר מחדש ל-Google' };
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function pool(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } })); return out; }
  function b64url(s) { return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  function utf8b64(str) { return btoa(unescape(encodeURIComponent(str))); }
  function fromB64url(s) { const b = atob(String(s).replace(/-/g, '+').replace(/_/g, '/')); try { return decodeURIComponent(escape(b)); } catch (_) { return b; } }
  function b64ToBlob(b64, type) { const bin = atob(String(b64).replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); }
  function blobToB64(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); }); }

  /* ---------------- Gmail ---------------- */
  const hdr = (m, n) => { const h = ((m.payload && m.payload.headers) || []).find(x => x.name.toLowerCase() === n.toLowerCase()); return h ? h.value : ''; };
  function parseAddr(v) { const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>/.exec(v || ''); return m ? { displayName: m[1].trim(), emailAddress: m[2].trim() } : { displayName: '', emailAddress: String(v || '').trim() }; }
  const mailUrl = id => 'https://mail.google.com/mail/u/0/#all/' + id;
  function msgOut(m) {
    const a = parseAddr(hdr(m, 'From'));
    return {
      id: m.id, threadId: m.threadId, sender: a.emailAddress, subject: hdr(m, 'Subject'), snippet: m.snippet || '',
      date: new Date(+m.internalDate).toISOString().replace(/\.\d{3}Z$/, 'Z'), internalDate: m.internalDate, labelIds: m.labelIds || [],
      addressDisplayNames: [a], viewUrl: mailUrl(m.id)
    };
  }
  function walk(p, out) { if (!p) return; out.push(p); (p.parts || []).forEach(x => walk(x, out)); }
  function fullMsg(m) {
    const o = msgOut(m); const parts = []; walk(m.payload, parts);
    const txt = parts.find(p => p.mimeType === 'text/plain' && p.body && p.body.data);
    const html = parts.find(p => p.mimeType === 'text/html' && p.body && p.body.data);
    o.plaintextBody = txt ? fromB64url(txt.body.data) : html ? fromB64url(html.body.data) : '';
    o.attachments = parts.filter(p => p.filename && p.body && p.body.attachmentId).map(p => {
      const cd = (p.headers || []).find(h => h.name.toLowerCase() === 'content-disposition');
      const cid = (p.headers || []).some(h => h.name.toLowerCase() === 'content-id');
      return { id: p.body.attachmentId, filename: p.filename, mimeType: p.mimeType, size: p.body.size, inline: !!(cd && /^inline/i.test(cd.value) && cid && /^image\//.test(p.mimeType)) };
    });
    return o;
  }
  const META = '&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=To';
  const gmail = {
    async search_threads(i) {
      let u = G + 'threads?q=' + encodeURIComponent(i.query || '') + '&maxResults=' + (i.pageSize || 50); if (i.pageToken) u += '&pageToken=' + encodeURIComponent(i.pageToken);
      const l = await api(u);
      const threads = await pool(l.threads || [], 6, async t => { const f = await api(G + 'threads/' + t.id + '?format=metadata' + META); return { id: t.id, viewUrl: mailUrl(t.id), messages: (f.messages || []).map(msgOut) }; });
      return { threads, nextPageToken: l.nextPageToken };
    },
    async get_thread(i) {
      const full = i.messageFormat !== 'MINIMAL';
      const f = await api(G + 'threads/' + i.threadId + '?format=' + (full ? 'full' : 'metadata' + META));
      return { id: f.id, viewUrl: mailUrl(i.threadId), messages: (f.messages || []).map(full ? fullMsg : msgOut) };
    },
    async download_gmail_attachment(i) {
      const r = await api(G + 'messages/' + i.messageId + '/attachments/' + encodeURIComponent(i.attachmentId));
      return { data: r.data };
    },
    async create_draft(i) {
      const enc = s => '=?UTF-8?B?' + utf8b64(s) + '?=';
      const to = (i.to || []).join(', ');
      const head = ['To: ' + to, 'Subject: ' + enc(i.subject || ''), 'MIME-Version: 1.0'];
      const body = utf8b64(i.body || '').replace(/.{76}/g, '$&\r\n');
      let mime;
      const atts = (i.attachments || []).filter(a => typeof a.content === 'string');
      if (!atts.length) mime = head.concat(['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', body]).join('\r\n');
      else {
        const b = 'yv' + Math.random().toString(36).slice(2);
        const lines = head.concat(['Content-Type: multipart/mixed; boundary="' + b + '"', '', '--' + b, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', body]);
        atts.forEach(a => lines.push('--' + b, 'Content-Type: ' + (a.mimeType || 'application/octet-stream') + '; name="' + enc(a.filename) + '"', 'Content-Disposition: attachment; filename="' + enc(a.filename) + '"', 'Content-Transfer-Encoding: base64', '', String(a.content).replace(/.{76}/g, '$&\r\n')));
        lines.push('--' + b + '--'); mime = lines.join('\r\n');
      }
      const raw = b64url(unescape(encodeURIComponent(mime)));
      const d = await api(G + 'drafts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: { raw } }) });
      return { id: d.id, viewUrl: 'https://mail.google.com/mail/u/0/#drafts?compose=' + (d.message && d.message.id) };
    }
  };

  /* ---------------- Drive ---------------- */
  /* the app speaks the connector's query dialect: title / parentId. Translate outside quoted values only. */
  function dq(q) {
    return String(q).split(/('(?:[^'\\]|\\.)*')/).map((s, i) => i % 2 ? s : s.replace(/\btitle\b/g, 'name')).join('')
      .replace(/parentId\s*=\s*('(?:[^'\\]|\\.)*')/g, '$1 in parents');
  }
  const FF = 'id,name,mimeType,webViewLink,size,modifiedTime';
  const fileOut = f => ({ id: f.id, title: f.name, mimeType: f.mimeType, viewUrl: f.webViewLink, size: f.size, modifiedTime: f.modifiedTime });
  async function dList(q, n) { const r = await api(D + 'files?pageSize=' + (n || 100) + '&fields=files(' + FF + ')&q=' + encodeURIComponent(q)); return r.files || []; }
  async function dCreate(meta, blob) {
    if (!blob) return api(D + 'files?fields=' + FF, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta) });
    const fd = new FormData(); fd.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' })); fd.append('file', blob);
    return api(DU + 'files?uploadType=multipart&fields=' + FF, { method: 'POST', body: fd });
  }
  const drive = {
    async search_files(i) { return { files: (await dList(dq(i.query), i.pageSize)).map(fileOut) }; },
    async create_file(i) {
      const meta = { name: i.title, mimeType: i.contentMimeType }; if (i.parentId) meta.parents = [i.parentId];
      const folder = i.contentMimeType === 'application/vnd.google-apps.folder';
      let blob = null;
      if (!folder) { if (typeof i.base64Content === 'string') blob = b64ToBlob(i.base64Content, i.contentMimeType); else if (typeof i.textContent === 'string') blob = new Blob([i.textContent], { type: i.contentMimeType }); }
      return fileOut(await dCreate(meta, blob));
    },
    async share_file(i) {
      await api(D + 'files/' + i.fileId + '/permissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'anyone', role: i.role || 'reader' }) });
      const f = await api(D + 'files/' + i.fileId + '?fields=webViewLink'); return { shareableLink: f.webViewLink };
    },
    async download_file_content(i) { const r = await api(D + 'files/' + i.fileId + '?alt=media', null, true); return { data: await blobToB64(await r.blob()) }; }
  };

  /* ---------------- app data in Drive ---------------- */
  let dataFolderP = null;
  function dataFolder() {
    if (!dataFolderP) dataFolderP = (async () => {
      const q = "name = '" + DATA_FOLDER + "' and mimeType = 'application/vnd.google-apps.folder' and 'root' in parents and trashed = false";
      const hit = (await dList(q, 5))[0]; if (hit) return hit.id;
      return (await dCreate({ name: DATA_FOLDER, mimeType: 'application/vnd.google-apps.folder', parents: ['root'] })).id;
    })().catch(e => { dataFolderP = null; throw e; });
    return dataFolderP;
  }
  const fileIds = new Map();
  async function dataFile(name) {
    if (fileIds.has(name)) return fileIds.get(name);
    const f = (await dList("name = '" + name.replace(/'/g, "\\'") + "' and '" + (await dataFolder()) + "' in parents and trashed = false", 5))[0];
    if (f) fileIds.set(name, f.id); return f ? f.id : null;
  }
  async function readJson(name) { const id = await dataFile(name); if (!id) return null; const r = await api(D + 'files/' + id + '?alt=media', null, true); return r.json(); }
  async function writeJson(name, obj) {
    const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' }); const id = await dataFile(name);
    if (id) return api(DU + 'files/' + id + '?uploadType=media', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: blob });
    const f = await dCreate({ name, mimeType: 'application/json', parents: [await dataFolder()] }, blob); fileIds.set(name, f.id); return f;
  }
  const docName = p => 'db__' + String(p).replace(/\//g, '__') + '.json';

  /* inbox: the claude.ai scheduled tasks can create files but usually can't edit ours, so they drop
     inbox__<YYYY-MM>__<ts>.json in the data folder: {photos:[...new entries...], patch:{photos:{<id>:{...}}, mailFix, draft, drive, sent}}.
     We merge them into periods/<YYYY-MM>, save, then rename each to merged__inbox__… so it's applied once. */
  const PATCH_PHOTO_KEYS = ['driveId', 'drive', 'dFolder', 'dAt', 'dErr', 'amt', 'vat', 'vk', 'cur', 'et', 'svc', 'ven', 'det', 'n', 'items'];
  async function mergeInbox(path, d) {
    const m = /^periods\/(\d{4}-\d{2})$/.exec(path); if (!m) return d;
    const files = (await dList("name contains 'inbox__" + m[1] + "__' and '" + (await dataFolder()) + "' in parents and trashed = false", 50))
      .filter(f => f.name.indexOf('inbox__' + m[1] + '__') === 0).sort((a, b) => a.name < b.name ? -1 : 1);
    if (!files.length) return d;
    const boxes = await pool(files, 4, async f => { try { return await (await api(D + 'files/' + f.id + '?alt=media', null, true)).json(); } catch (_) { return null; } });
    const P = d ? JSON.parse(JSON.stringify(d)) : {};
    P.photos = P.photos || [];
    const used = [];
    boxes.forEach((b, i) => {
      if (!b || typeof b !== 'object') return;
      (Array.isArray(b.photos) ? b.photos : []).forEach(ph => {
        if (!ph || !ph.id || P.photos.some(x => x.id === ph.id || (ph.mid && x.mid === ph.mid && x.name === ph.name))) return;
        P.photos.push(Object.assign({ src: 'mail', ts: Date.now(), drive: null }, ph));
      });
      const pt = b.patch || {};
      Object.keys(pt.photos || {}).forEach(id => { const ph = P.photos.find(x => x.id === id); if (!ph) return; PATCH_PHOTO_KEYS.forEach(k => { if (pt.photos[id][k] !== undefined) ph[k] = pt.photos[id][k]; }); });
      if (pt.mailFix) P.mailFix = Object.assign({}, P.mailFix, pt.mailFix);
      ['draft', 'drive', 'sent'].forEach(k => { if (pt[k]) P[k] = pt[k]; });
      used.push(files[i]);
    });
    if (!used.length) return d;
    await writeJson(docName(path), P);
    await pool(used, 4, f => api(D + 'files/' + f.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'merged__' + f.name }) }).catch(() => {}));
    return P;
  }

  const db = {
    doc(path) {
      return {
        async get() { let d = await readJson(docName(path)); try { d = await mergeInbox(path, d); } catch (e) { console.warn('inbox merge', e); } try { if (d) localStorage.setItem('yv:doc:' + path, JSON.stringify(d)); } catch (_) {} return { exists: !!d, data: () => d }; },
        async set(v) { await writeJson(docName(path), v); try { localStorage.setItem('yv:doc:' + path, JSON.stringify(v)); } catch (_) {} }
      };
    }
  };

  /* ---------------- files (photos, PDFs) ---------------- */
  const IDB = new Promise((res, rej) => { const r = indexedDB.open('yoav', 1); r.onupgradeneeded = () => r.result.createObjectStore('blobs'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function idb(mode, fn) { const d = await IDB; return new Promise((res, rej) => { const t = d.transaction('blobs', mode); const r = fn(t.objectStore('blobs')); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); }); }
  const putBlob = (id, b) => idb('readwrite', s => s.put(b, id));
  const getBlob = id => idb('readonly', s => s.get(id));
  const blobName = id => 'blob__' + id;
  const assets = {
    async upload(blob, o) {
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16))).map(b => b.toString(16).padStart(2, '0')).join('');
      const b = new Blob([blob], { type: (o && o.type) || blob.type });
      await putBlob(id, b);
      (async () => { for (let k = 0; k < 3; k++) { try { const f = await dCreate({ name: blobName(id), mimeType: b.type, parents: [await dataFolder()] }, b); fileIds.set(blobName(id), f.id); return; } catch (_) { await sleep(3000); } } })();
      return { id, sizeBytes: b.size };
    },
    async delete(id) { await idb('readwrite', s => s.delete(id)); try { const f = await dataFile(blobName(id)); if (f) await api(D + 'files/' + f, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); } catch (_) {} }
  };
  const blobP = new Map();
  function resolveBlob(id) {
    if (!blobP.has(id)) blobP.set(id, (async () => {
      let b = await getBlob(id).catch(() => null); if (b) return b;
      let fid = await dataFile(blobName(id)).catch(() => null);
      if (!fid) { try { const ph = (typeof S !== 'undefined' && S.P && S.P.photos || []).find(x => x.id === id); if (ph && ph.driveId) fid = ph.driveId; } catch (_) {} }
      if (!fid) throw new Error('missing');
      const r = await api(D + 'files/' + fid + '?alt=media', null, true); b = await r.blob(); putBlob(id, b).catch(() => {}); return b;
    })().catch(e => { blobP.delete(id); throw e; }));
    return blobP.get(id);
  }
  const BRE = /\/_blob\/([A-Za-z0-9_-]+)/;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = function (u, o) {
    const s = typeof u === 'string' ? u : (u && u.url) || '';
    const m = BRE.exec(s);
    if (m && (s.startsWith('/_blob/') || s.indexOf(location.origin + '/_blob/') === 0)) return resolveBlob(m[1]).then(b => new Response(b, { status: 200, headers: { 'Content-Type': b.type || 'application/octet-stream' } }), () => new Response('', { status: 404 }));
    return nativeFetch(u, o);
  };
  const urls = new Map();
  function fixImg(img) {
    const s = img.getAttribute('src') || ''; const m = BRE.exec(s); if (!m || !s.startsWith('/_blob/')) return;
    const id = m[1]; img.removeAttribute('src'); img.dataset.yvb = id;
    if (urls.has(id)) { img.src = urls.get(id); return; }
    resolveBlob(id).then(b => { const u = URL.createObjectURL(b); urls.set(id, u); document.querySelectorAll('img[data-yvb="' + id + '"]').forEach(x => { if (!x.getAttribute('src')) x.src = u; }); }).catch(() => {});
  }
  new MutationObserver(ms => ms.forEach(m => {
    if (m.type === 'attributes') { if (m.target.tagName === 'IMG') fixImg(m.target); return; }
    m.addedNodes.forEach(n => { if (n.nodeType !== 1) return; if (n.tagName === 'IMG') fixImg(n); else n.querySelectorAll && n.querySelectorAll('img[src^="/_blob/"]').forEach(fixImg); });
  })).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });

  /* ---------------- reading receipts (Gemini) ---------------- */
  let cfgP = null;
  const conf = () => (cfgP = cfgP || readJson('config.json').then(c => c || {}).catch(e => { cfgP = null; throw e; }));
  const sample = {
    async limits() { const c = await conf(); if (!c.geminiKey) throw { code: 'not_granted' }; return { images: { maxCount: 8 } }; },
    async json(prompt, o) {
      const c = await conf(); if (!c.geminiKey) throw { code: 'not_granted' };
      const parts = [{ text: prompt + '\n\nהחזר JSON תקין בלבד.' }];
      for (const b of ((o && o.images) || [])) parts.push({ inline_data: { mime_type: b.type || 'image/jpeg', data: await blobToB64(b) } });
      /* the saved model first; when Google says it is busy (503/500/429), the other Flash models */
      let model = c.geminiModel || 'gemini-2.5-flash';
      const body = JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0 } });
      const call = m => nativeFetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': c.geminiKey }, body }).catch(() => null);
      const busy = r => r && (r.status === 429 || r.status >= 500);
      let r = await call(model);
      if (r && r.status === 404) { model = await repickModel(c); r = await call(model); }
      if (!r || busy(r)) { await sleep(2500); r = await call(model); }
      if (!r || busy(r)) {
        for (const alt of await altModels(c, model)) { r = await call(alt); if (r && !busy(r)) break; await sleep(1000); }
      }
      if (!r) throw { code: 'network' };
      if (busy(r)) throw { code: r.status === 429 ? 'rate_limited' : 'busy' };
      if (!r.ok) { let m = ''; try { m = ((await r.json()).error || {}).message || ''; } catch (_) {} throw { code: 'tool_error', message: 'Gemini ' + r.status + (m ? ': ' + m.slice(0, 120) : '') }; }
      const j = await r.json();
      const t = (((j.candidates || [])[0] || {}).content || {}).parts || [];
      const txt = t.map(p => p.text || '').join('').replace(/^```(?:json)?|```$/g, '').trim();
      if (!txt) throw { code: 'empty_completion' };
      try { return JSON.parse(txt); } catch (_) { throw { code: 'invalid_json' }; }
    }
  };


  /* other Flash models this key can use, newest first, for when the saved one is overloaded */
  let altP = null;
  async function altModels(c, skip) {
    altP = altP || nativeFetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': c.geminiKey } })
      .then(t => t && t.ok ? t.json() : {}).then(j => (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', '')))
      .catch(() => { altP = null; return []; });
    const ms = await altP;
    const ver = n => parseFloat((n.match(/gemini-([\d.]+)/) || [])[1] || 0);
    const flash = ms.filter(n => /^gemini-[\d.]+-flash(-lite)?$/.test(n)).sort((a, b) => ver(b) - ver(a) || (a.includes('lite') ? 1 : -1));
    return ['gemini-flash-latest', 'gemini-flash-lite-latest'].filter(n => ms.includes(n)).concat(flash).filter((n, i, a) => n !== skip && a.indexOf(n) === i).slice(0, 4);
  }
  /* Google retires Gemini models; when the saved one is gone, take the newest Flash model the key can use. */
  async function repickModel(c) {
    const t = await nativeFetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': c.geminiKey } }).catch(() => null);
    if (!t || !t.ok) return c.geminiModel || 'gemini-flash-latest';
    const ms = ((await t.json()).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', ''));
    const flash = ms.filter(n => /^gemini-[\d.]+-flash$/.test(n)).sort((a, b) => parseFloat(b.slice(7)) - parseFloat(a.slice(7)));
    const model = ms.includes('gemini-flash-latest') ? 'gemini-flash-latest' : (flash[0] || c.geminiModel);
    if (model && model !== c.geminiModel) { c.geminiModel = model; try { await writeJson('config.json', c); } catch (_) {} }
    return model;
  }

  /* ---------------- Gemini key: asked once, kept in the private data folder in Drive ---------------- */
  function keySheet() {
    if (document.getElementById('yvKey')) return;
    const d = document.createElement('div'); d.id = 'yvKey';
    d.innerHTML = '<div class="yvk"><b>חסר מפתח קריאה</b><p>כדי שיואב יקרא סכום ומע״מ מהקבלות, צריך מפתח Gemini. לוחצים על הכפתור, יוצרים מפתח בפרויקט yoav, מעתיקים ומדביקים כאן. המפתח נשמר רק ב-Drive שלך.</p>' +
      '<a class="yvk-go" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">פתח את דף המפתחות של Gemini ↗</a>' +
      '<input id="yvKeyIn" dir="ltr" autocomplete="off" placeholder="AQ.… או AIza…" aria-label="מפתח Gemini"><div class="yvk-row"><button type="button" id="yvKeySave">שמור</button><button type="button" id="yvKeyLater">אחר כך</button></div><p id="yvKeyMsg"></p></div>';
    const st = document.createElement('style');
    st.textContent = '#yvKey{position:fixed;left:0;right:0;bottom:0;z-index:9998;padding:16px 16px calc(16px + env(safe-area-inset-bottom));direction:rtl;font-family:Rubik,system-ui,sans-serif}#yvKey .yvk{max-width:480px;margin:0 auto;background:#124047;color:#F1F0E6;border-radius:24px;padding:20px;box-shadow:0 -10px 40px rgba(0,0,0,.35);display:flex;flex-direction:column;gap:12px}#yvKey p{margin:0;color:#A6BDB8;line-height:1.55;font-size:14px}#yvKey a{color:#FBC69A}#yvKey input{height:48px;border-radius:14px;border:1px solid rgba(241,240,230,.2);background:rgba(0,0,0,.2);color:#F1F0E6;padding:0 14px;font:15px monospace}' +
      '#yvKey .yvk-go{display:flex;align-items:center;justify-content:center;height:48px;border-radius:999px;border:1px solid #F6B27A;color:#FBC69A;text-decoration:none;font:600 16px Rubik,sans-serif}#yvKey .yvk-row{display:flex;gap:8px}#yvKey button{flex:1;height:48px;border-radius:999px;border:0;font:600 16px Rubik,sans-serif}#yvKeySave{color:#2E1408;background:linear-gradient(180deg,#FBC69A,#F6B27A 55%,#E8935A)}#yvKeyLater{background:rgba(241,240,230,.1);color:#F1F0E6}';
    document.head.appendChild(st); document.body.appendChild(d);
    d.querySelector('#yvKeyLater').onclick = () => { try { sessionStorage.setItem('yv:keylater', '1'); } catch (_) {} d.remove(); };
    d.querySelector('#yvKeySave').onclick = async () => {
      const k = d.querySelector('#yvKeyIn').value.trim(); const msg = d.querySelector('#yvKeyMsg');
      if (!/^[A-Za-z0-9_.\-]{30,}$/.test(k)) { msg.textContent = 'זה לא נראה כמו מפתח. העתק אותו שוב מ-AI Studio.'; return; }
      msg.textContent = 'בודק את המפתח…';
      const t = await nativeFetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': k } }).catch(() => null);
      if (!t || !t.ok) { msg.textContent = 'Google לא קיבל את המפתח (' + (t ? t.status : 'אין חיבור') + '). בדוק ונסה שוב.'; return; }
      const names = ((await t.json()).models || []).map(m => m.name.replace('models/', ''));
      const model = ['gemini-2.5-flash', 'gemini-flash-latest'].find(n => names.includes(n)) || names.find(n => /^gemini-[\d.]+-flash$/.test(n)) || 'gemini-2.5-flash';
      const c = Object.assign({}, await conf().catch(() => ({})), { geminiKey: k, geminiModel: model });
      await writeJson('config.json', c); cfgP = Promise.resolve(c);
      d.remove();
      try { if (typeof S !== 'undefined' && typeof rereadPhotos === 'function' && S.P.photos.some(x => (x.det || 0) < 3)) rereadPhotos(); } catch (_) {}
    };
  }
  setTimeout(async () => { try { await token(); const c = await conf(); if (!c.geminiKey && !sessionStorage.getItem('yv:keylater')) keySheet(); } catch (_) {} }, 3500);
  /* ---------------- downloads ---------------- */
  const downloads = { async save(o) { const u = URL.createObjectURL(o.data); const a = document.createElement('a'); a.href = u; a.download = o.filename || 'file'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); } };

  /* ---------------- the runtime surface ---------------- */
  const SERVERS = { 'Gmail': gmail, 'Google Drive': drive };
  const mcp = {
    async callTool(server, tool, input) {
      const s = SERVERS[server]; if (!s || !s[tool]) throw { code: 'not_in_manifest', message: server + '/' + tool };
      const payload = await s[tool](input || {});
      return { payload };
    },
    async listTools() { return { fileArgs: false }; }
  };
  const CAPS = { mcp, db, assets, sample, downloads };
  window.claude = {
    async use(n) { await token(); if (!(n in CAPS)) throw { code: 'not_declared' }; return CAPS[n]; }
  };
  window.YOAV_EXT = { token, signIn, readJson, writeJson, dataFolder };
})();
