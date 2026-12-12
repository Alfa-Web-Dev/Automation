/**
 * BrandPilot backend (Google Apps Script)
 *
 * Paste this whole file into: your BrandPilot Google Sheet > Extensions > Apps Script.
 * Then follow docs/phase-3-google-setup.md.
 *
 * What it does:
 *  - checks every request carries a valid Google sign-in for YOUR email only
 *  - stores brands and content records in this Google Sheet
 *  - makes one Google Drive folder per brand and watches them for new files
 *
 * No secrets live in this file. The two values below are not secret.
 */

const CONFIG = {
  GOOGLE_CLIENT_ID: 'PASTE_YOUR_CLIENT_ID_HERE',
  ALLOWED_EMAIL: 'PASTE_YOUR_EMAIL_HERE',
};

const VERSION = '0.3.0';
const LIMITS = { name: 60, description: 500, logo: 45000 }; // a Sheets cell holds at most 50,000 characters
const SCAN_BUDGET_MS = 240000; // stop scanning after 4 minutes; Apps Script stops at 6

const TABLES = {
  brands: ['id', 'name', 'url', 'niche', 'audience', 'description', 'logo', 'status', 'drive_folder_id', 'created_at', 'updated_at'],
  content_items: ['id', 'brand_id', 'drive_file_id', 'name', 'mime_type', 'kind', 'size_bytes', 'process_status', 'created_at', 'updated_at', 'note'],
};

/* ---------- one-time setup (run from the editor) ---------- */

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(TABLES).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = TABLES[name];
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    // Plain text format keeps dates and long values exactly as written.
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
    sh.setFrozenRows(1);
  });
  const first = ss.getSheetByName('Sheet1');
  if (first && first.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(first);

  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ROOT_FOLDER_ID')) {
    props.setProperty('ROOT_FOLDER_ID', DriveApp.createFolder('BrandPilot').getId());
  }
  if (!props.getProperty('INBOX_FOLDER_ID')) {
    const inbox = DriveApp.getFolderById(props.getProperty('ROOT_FOLDER_ID')).createFolder('Inbox - unassigned');
    props.setProperty('INBOX_FOLDER_ID', inbox.getId());
  }
  const hasTrigger = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'scanTrigger';
  });
  if (!hasTrigger) ScriptApp.newTrigger('scanTrigger').timeBased().everyMinutes(10).create();

  Logger.log('Setup complete. Drive folder "BrandPilot" is ready and the 10-minute scan is on.');
}

/* ---------- web entry points ---------- */

function doGet() {
  return ContentService.createTextOutput('BrandPilot backend ' + VERSION + ' is running.');
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const email = verifyToken_(req.token);
    out = { ok: true, data: route_(String(req.action || ''), req.payload || {}, email) };
  } catch (err) {
    if (!err.code) console.error(err && err.stack ? err.stack : String(err));
    out = {
      ok: false,
      error: { code: err.code || 'server', message: err.userMessage || 'Something went wrong on the server. Try again.' },
    };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function scanTrigger() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    scanContent_();
  } finally {
    lock.releaseLock();
  }
}

/* ---------- security ---------- */

function err_(code, message) {
  const e = new Error(message);
  e.code = code;
  e.userMessage = message;
  return e;
}

// Accepts the request only if it carries a Google sign-in token that was issued for
// THIS app and belongs to the one allowed email.
function verifyToken_(idToken) {
  if (CONFIG.GOOGLE_CLIENT_ID.indexOf('PASTE_') === 0 || CONFIG.ALLOWED_EMAIL.indexOf('PASTE_') === 0) {
    throw err_('not_configured', 'The backend is not configured yet. Set the two values at the top of Code.gs.');
  }
  if (!idToken || typeof idToken !== 'string') throw err_('auth', 'Sign in with Google to continue.');

  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken);
  const cacheKey = 'tok_' + Utilities.base64EncodeWebSafe(digest);
  const cache = CacheService.getScriptCache();
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), {
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw err_('auth', 'Your sign-in expired. Sign in again.');
  const info = JSON.parse(res.getContentText());

  if (info.aud !== CONFIG.GOOGLE_CLIENT_ID) throw err_('auth', 'This sign-in is not for BrandPilot.');
  if (String(info.email_verified) !== 'true') throw err_('auth', 'Your Google email is not verified.');
  const expiresAt = Number(info.exp) * 1000;
  if (!expiresAt || expiresAt < Date.now()) throw err_('auth', 'Your sign-in expired. Sign in again.');
  if (String(info.email).toLowerCase() !== CONFIG.ALLOWED_EMAIL.toLowerCase()) {
    throw err_('forbidden', 'This Google account is not allowed to use this BrandPilot.');
  }
  const ttl = Math.max(1, Math.min(300, Math.floor((expiresAt - Date.now()) / 1000) - 5));
  cache.put(cacheKey, info.email, ttl);
  return info.email;
}

/* ---------- routing ---------- */

function route_(action, p, email) {
  switch (action) {
    case 'ping':
      return { email: email, version: VERSION, brands: readAll_('brands').length };
    case 'brands.list':
      return readAll_('brands').map(publicBrand_);
    case 'brands.save':
      return withLock_(function () { return saveBrand_(p); });
    case 'brands.delete':
      return withLock_(function () { return deleteBrand_(p); });
    case 'content.list':
      return listContent_(p);
    case 'content.scan':
      return withLock_(function () { return scanContent_(); });
    case 'content.assign':
      return withLock_(function () { return assignContent_(p); });
    default:
      throw err_('bad_request', 'Unknown action.');
  }
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw err_('busy', 'The server is busy. Try again in a moment.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ---------- brands ---------- */

function publicBrand_(r) {
  return {
    id: r.id, name: r.name, url: r.url, niche: r.niche, audience: r.audience, description: r.description,
    logo: r.logo, status: r.status, driveFolderId: r.drive_folder_id, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function cleanBrand_(p) {
  const name = String(p.name || '').trim();
  if (!name) throw err_('invalid', 'Enter the website name.');
  if (name.length > LIMITS.name) throw err_('invalid', 'Keep the name under ' + LIMITS.name + ' characters.');

  let url = String(p.url || '').trim();
  if (!url) throw err_('invalid', 'Enter the website address.');
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  if (!/^https?:\/\/[^\s\/]+\.[^\s\/]+/i.test(url)) throw err_('invalid', 'This does not look like a website address.');

  const description = String(p.description || '').trim();
  if (description.length > LIMITS.description) throw err_('invalid', 'Keep the description under ' + LIMITS.description + ' characters.');

  const logo = String(p.logo || '');
  if (logo && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(logo)) throw err_('invalid', 'The logo must be a PNG, JPEG or WebP image.');
  if (logo.length > LIMITS.logo) throw err_('invalid', 'The logo is too large. Choose a smaller picture.');

  return {
    name: name, url: url, niche: String(p.niche || '').trim().slice(0, 80), audience: String(p.audience || '').trim().slice(0, 200),
    description: description, logo: logo, status: p.status === 'paused' ? 'paused' : 'active',
  };
}

function saveBrand_(p) {
  const c = cleanBrand_(p);
  const all = readAll_('brands');
  if (all.some(function (b) { return b.id !== p.id && b.name.toLowerCase() === c.name.toLowerCase(); })) {
    throw err_('invalid', 'Another brand already uses this name.');
  }
  const now = new Date().toISOString();

  if (p.id) {
    const existing = all.filter(function (b) { return b.id === p.id; })[0];
    if (!existing) throw err_('not_found', 'That brand no longer exists.');
    if (existing.name !== c.name && existing.drive_folder_id) {
      try { DriveApp.getFolderById(existing.drive_folder_id).setName(c.name); } catch (e) { console.error('rename folder failed: ' + e); }
    }
    const row = Object.assign({}, existing, {
      name: c.name, url: c.url, niche: c.niche, audience: c.audience, description: c.description,
      logo: c.logo, status: c.status, updated_at: now,
    });
    updateRow_('brands', row);
    return publicBrand_(row);
  }

  const folder = DriveApp.getFolderById(rootFolderId_()).createFolder(c.name);
  const row = {
    id: 'brand_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), name: c.name, url: c.url, niche: c.niche,
    audience: c.audience, description: c.description, logo: c.logo, status: c.status,
    drive_folder_id: folder.getId(), created_at: now, updated_at: now,
  };
  appendRows_('brands', [row]);
  return publicBrand_(row);
}

// Removes the brand and its content RECORDS. Files in Google Drive are never touched.
function deleteBrand_(p) {
  const id = String(p.id || '');
  if (!readAll_('brands').some(function (b) { return b.id === id; })) throw err_('not_found', 'That brand no longer exists.');
  deleteRows_('content_items', function (r) { return r.brand_id === id; });
  deleteRows_('brands', function (r) { return r.id === id; });
  return { deleted: id };
}

/* ---------- content library ---------- */

function kindOf_(mime) {
  if (/^video\//.test(mime)) return 'video';
  if (/^image\//.test(mime)) return 'image';
  if (/^text\//.test(mime) || mime === 'application/vnd.google-apps.document' || mime === 'application/pdf') return 'text';
  return 'other';
}

function publicItem_(r) {
  return {
    id: r.id, brandId: r.brand_id, driveFileId: r.drive_file_id, name: r.name, mimeType: r.mime_type, kind: r.kind,
    sizeBytes: Number(r.size_bytes) || 0, status: r.process_status, createdAt: r.created_at, note: r.note,
    url: 'https://drive.google.com/file/d/' + r.drive_file_id + '/view',
  };
}

function listContent_(p) {
  const brandId = p.brandId && p.brandId !== 'all' ? String(p.brandId) : null;
  return readAll_('content_items')
    .filter(function (r) { return !brandId || r.brand_id === brandId; })
    .sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; })
    .map(publicItem_);
}

// Finds new files. A file in a brand folder belongs to that brand. A file in the Inbox
// is NEVER guessed: it waits as "needs_brand" until you assign it.
function scanContent_() {
  const started = Date.now();
  const seen = {};
  readAll_('content_items').forEach(function (r) { seen[r.drive_file_id] = true; });

  const sources = readAll_('brands')
    .filter(function (b) { return b.drive_folder_id; })
    .map(function (b) { return { brandId: b.id, folderId: b.drive_folder_id, status: 'new' }; });
  sources.push({ brandId: 'unassigned', folderId: PropertiesService.getScriptProperties().getProperty('INBOX_FOLDER_ID'), status: 'needs_brand' });

  const rows = [];
  let partial = false;
  const now = new Date().toISOString();
  for (let i = 0; i < sources.length && !partial; i++) {
    let folder;
    try { folder = DriveApp.getFolderById(sources[i].folderId); } catch (e) { continue; }
    const files = folder.getFiles();
    while (files.hasNext()) {
      if (Date.now() - started > SCAN_BUDGET_MS) { partial = true; break; }
      const f = files.next();
      const fid = f.getId();
      if (seen[fid]) continue;
      seen[fid] = true;
      const mime = f.getMimeType();
      rows.push({
        id: 'item_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), brand_id: sources[i].brandId, drive_file_id: fid,
        name: f.getName(), mime_type: mime, kind: kindOf_(mime), size_bytes: f.getSize(),
        process_status: sources[i].status, created_at: now, updated_at: now, note: '',
      });
    }
  }
  if (rows.length) appendRows_('content_items', rows);
  return { added: rows.length, partial: partial };
}

function assignContent_(p) {
  const items = readAll_('content_items');
  const item = items.filter(function (r) { return r.id === p.itemId; })[0];
  if (!item) throw err_('not_found', 'That file is no longer listed.');
  if (item.brand_id !== 'unassigned') throw err_('invalid', 'This file already belongs to a brand.');
  const brand = readAll_('brands').filter(function (b) { return b.id === p.brandId; })[0];
  if (!brand || !brand.drive_folder_id) throw err_('invalid', 'Choose a brand for this file.');

  DriveApp.getFileById(item.drive_file_id).moveTo(DriveApp.getFolderById(brand.drive_folder_id));
  item.brand_id = brand.id;
  item.process_status = 'new';
  item.updated_at = new Date().toISOString();
  updateRow_('content_items', item);
  return publicItem_(item);
}

/* ---------- Google Sheets as a database ---------- */

function rootFolderId_() {
  const id = PropertiesService.getScriptProperties().getProperty('ROOT_FOLDER_ID');
  if (!id) throw err_('not_configured', 'Run the setup function once in the Apps Script editor.');
  return id;
}

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw err_('not_configured', 'Run the setup function once in the Apps Script editor.');
  return sh;
}

function readAll_(name) {
  const headers = TABLES[name];
  const sh = sheet_(name);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, headers.length).getValues()
    .filter(function (r) { return r[0] !== ''; })
    .map(function (r) {
      const o = {};
      headers.forEach(function (h, i) { o[h] = r[i] === null || r[i] === undefined ? '' : String(r[i]); });
      return o;
    });
}

function toRow_(name, o) {
  return TABLES[name].map(function (h) { return o[h] === undefined || o[h] === null ? '' : String(o[h]); });
}

function appendRows_(name, objs) {
  const sh = sheet_(name);
  const start = Math.max(sh.getLastRow(), 1) + 1;
  const values = objs.map(function (o) { return toRow_(name, o); });
  sh.getRange(start, 1, values.length, TABLES[name].length).setNumberFormat('@').setValues(values);
}

function updateRow_(name, o) {
  const sh = sheet_(name);
  const last = sh.getLastRow();
  const ids = last < 2 ? [] : sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === o.id) {
      sh.getRange(i + 2, 1, 1, TABLES[name].length).setNumberFormat('@').setValues([toRow_(name, o)]);
      return;
    }
  }
  throw err_('not_found', 'That record no longer exists.');
}

function deleteRows_(name, predicate) {
  const sh = sheet_(name);
  // Walk upward so row numbers stay valid while deleting.
  const last = sh.getLastRow();
  if (last < 2) return;
  const raw = sh.getRange(2, 1, last - 1, TABLES[name].length).getValues();
  for (let i = raw.length - 1; i >= 0; i--) {
    const o = {};
    TABLES[name].forEach(function (h, j) { o[h] = raw[i][j] === null ? '' : String(raw[i][j]); });
    if (o.id !== '' && predicate(o)) sh.deleteRow(i + 2);
  }
}
