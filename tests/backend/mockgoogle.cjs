const vm = require('vm'), fs = require('fs');
const code = fs.readFileSync(require('path').join(__dirname, '../../backend/Code.gs'), 'utf8');
function makeEnv(opts = {}) {
  // ---- mock Sheets ----
  const sheets = {};
  const mkSheet = (name) => {
    const s = { name, rows: [], frozen: 0 };
    s.getLastRow = () => { let n = s.rows.length; while (n > 0 && s.rows[n - 1].every((v) => v === '' || v == null)) n--; return n; };
    s.getMaxRows = () => 1000;
    s.setFrozenRows = (n) => { s.frozen = n; };
    s.deleteRow = (r) => { s.rows.splice(r - 1, 1); };
    s.getDataRange = () => ({ getValues: () => s.rows.map((r) => r.slice()) });
    s.getRange = (r, c, nr = 1, nc = 1) => ({
      setValues(vals) { for (let i = 0; i < nr; i++) { s.rows[r - 1 + i] = s.rows[r - 1 + i] || []; for (let j = 0; j < nc; j++) s.rows[r - 1 + i][c - 1 + j] = vals[i][j]; } return this; },
      getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) { const v = (s.rows[r - 1 + i] || [])[c - 1 + j]; row.push(v === undefined ? '' : v); } out.push(row); } return out; },
      setNumberFormat() { return this; }, setFontWeight() { return this; },
    });
    sheets[name] = s; return s;
  };
  const ss = {
    getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => mkSheet(n),
    getSheets: () => Object.values(sheets), deleteSheet: (s) => delete sheets[s.name],
  };
  // ---- mock Drive ----
  let idc = 0; const nid = (p) => p + (++idc);
  const folders = {}, files = {};
  const mkFolder = (name) => {
    const f = { id: nid('fold'), name };
    f.getId = () => f.id; f.setName = (n) => { f.name = n; };
    f.createFolder = (n) => { const c = mkFolder(n); c.parent = f.id; return c; };
    f.getFiles = () => { const list = Object.values(files).filter((x) => x.parent === f.id); let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; };
    folders[f.id] = f; return f;
  };
  const addFile = (folderId, name, mime, size) => {
    const f = { id: nid('file'), name, mime, size, parent: folderId };
    f.getId = () => f.id; f.getName = () => f.name; f.getMimeType = () => f.mime; f.getSize = () => f.size;
    f.moveTo = (dest) => { f.parent = dest.id; return f; };
    files[f.id] = f; return f;
  };
  // ---- misc ----
  const props = {}, cache = {}; const triggers = [];
  let lockBusy = false; let tokenInfo = null; let fetchCalls = 0;
  const geminiCalls = []; let geminiHandler = () => ({ code: 500, body: '{}' });
  let nowOffsetMs = 0;
  const fbCalls = []; let fbHandler = () => ({ code: 200, body: { id: '1_2' } });
  const extCalls = []; const ytState = { sessions: 0 };
  const defaultExt = (c) => {
    const u = String(c.url), o = c.o;
    if (u.includes('oauth2.googleapis.com/token')) return { code: 200, body: { access_token: 'ya29.fake', expires_in: 3600 } };
    if (u.includes('/youtube/v3/channels')) return { code: 200, body: { items: [{ id: 'UC' + 'a'.repeat(22), snippet: { title: 'Tools Hub Channel' } }] } };
    if (u.includes('upload/youtube/v3/videos')) { ytState.sessions++; return { code: 200, body: '', headers: { Location: 'https://upload.example/session' + ytState.sessions } }; }
    if (u.includes('/drive/v3/files/')) { const m = /bytes=(\d+)-(\d+)/.exec(o.headers.Range); const n = Number(m[2]) - Number(m[1]) + 1; return { code: 206, body: '', bytes: new Uint8Array(n) }; }
    if (u.startsWith('https://upload.example/')) { const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(o.headers['Content-Range']); return Number(m[2]) === Number(m[3]) - 1 ? { code: 201, body: { id: 'vid_abc' } } : { code: 308, body: '', headers: { Range: 'bytes=0-' + m[2] } }; }
    return { code: 404, body: {} };
  };
  let extHandler = defaultExt;
  const mails = []; let mailQuota = 100;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(RealDate.now() + nowOffsetMs); else super(...a); }
    static now() { return RealDate.now() + nowOffsetMs; }
  }
  const g = {
    console, Logger: { log() {} },
    Date: FakeDate,
    MailApp: { sendEmail: (to, subject, body) => mails.push({ to, subject, body }), getRemainingDailyQuota: () => mailQuota },
    SpreadsheetApp: { getActive: () => ss, flush() {} },
    DriveApp: {
      createFolder: (n) => mkFolder(n),
      getFolderById: (id) => { if (!folders[id]) throw new Error('no folder'); return folders[id]; },
      getFileById: (id) => { if (!files[id]) throw new Error('File not found'); return files[id]; },
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => !lockBusy, releaseLock() {} }) },
    ScriptApp: { getOAuthToken: () => 'drive-oauth-token', getProjectTriggers: () => triggers, newTrigger: (fn) => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => triggers.push({ getHandlerFunction: () => fn }) }), everyHours: () => ({ create: () => triggers.push({ getHandlerFunction: () => fn }) }) }) }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (a, s) => [...require('crypto').createHash('sha256').update(s).digest()],
      base64EncodeWebSafe: (bytes) => Buffer.from(bytes).toString('base64url'),
      getUuid: () => require('crypto').randomUUID(),
      sleep() {},
      formatDate: (d, tz, fmt) => { const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); return p; },
    },
    UrlFetchApp: { fetch: (url, o) => {
      if (String(url).includes('generativelanguage.googleapis.com')) {
        geminiCalls.push({ url, o }); const r = geminiHandler(o);
        return { getResponseCode: () => r.code, getContentText: () => r.body };
      }
      if (String(url).includes('graph.facebook.com')) {
        const call = { url, o }; fbCalls.push(call);
        let r; try { r = fbHandler(call); } catch (e) { throw e; }
        return { getResponseCode: () => r.code, getContentText: () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)) };
      }
      if (/oauth2\.googleapis\.com\/token(?!info)|googleapis\.com\/(youtube|upload|drive)|upload\.example/.test(String(url))) {
        const call = { url, o }; extCalls.push(call); const r = extHandler(call);
        return { getResponseCode: () => r.code, getContentText: () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)), getHeaders: () => r.headers || {}, getAllHeaders: () => r.headers || {}, getContent: () => r.bytes || [] };
      }
      fetchCalls++; return { getResponseCode: () => (tokenInfo ? 200 : 400), getContentText: () => JSON.stringify(tokenInfo || {}) }; } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ text: s, setMimeType() { return this; } }) },
  };
  const ctx = vm.createContext(g);
  vm.runInContext(code.replace('PASTE_YOUR_CLIENT_ID_HERE', 'client-123').replace('PASTE_YOUR_EMAIL_HERE', 'Owner@Example.com').replace('AI_DAILY_LIMIT: 40', 'AI_DAILY_LIMIT: ' + (opts.dailyLimit ?? 40)), ctx);
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  const goodToken = () => { tokenInfo = { aud: 'client-123', email: 'owner@example.com', email_verified: 'true', exp: String(Math.floor(Date.now() / 1000) + 3000) }; };
  return { defaultExt, extCalls, ytState, setExt: (fn) => { extHandler = fn || defaultExt; }, fbCalls, mails, setFb: (fn) => { fbHandler = fn; }, advance: (ms) => { nowOffsetMs += ms; }, geminiCalls, setGemini: (fn) => { geminiHandler = fn; }, ctx, post, sheets, folders, files, addFile, props, setToken: (t) => { tokenInfo = t; }, goodToken, setLock: (b) => { lockBusy = b; }, fetchCount: () => fetchCalls, triggers };
}


module.exports = { makeEnv };
