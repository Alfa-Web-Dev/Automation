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
  // AI settings. The API key is NOT here: add it as the script property GEMINI_API_KEY.
  AI_MODEL: 'gemini-2.5-flash', // use a model that your Google AI Studio shows as free
  AI_DAILY_LIMIT: 40, // keep this BELOW the daily limit that Google AI Studio shows for your model
  // Publishing settings. Access tokens are NOT here: they go in Script properties (see the setup guide).
  META_API_VERSION: 'v25.0', // Facebook Graph API version; can be overridden by the script property META_API_VERSION
  YOUTUBE_PRIVACY: 'public', // 'public', 'unlisted' or 'private'. Use 'private' for your very first test upload.
  YOUTUBE_CATEGORY: '22', // 22 = People and Blogs
  YOUTUBE_MADE_FOR_KIDS: false, // YouTube requires you to declare this for every video
  EMAIL_NOTIFICATIONS: true, // email ALLOWED_EMAIL when a post is published or needs attention (free, 100 mails/day)
};

const VERSION = '0.9.0';
const LIMITS = { name: 60, description: 500, logo: 45000 }; // a Sheets cell holds at most 50,000 characters
const SCAN_BUDGET_MS = 240000; // stop scanning after 4 minutes; Apps Script stops at 6

const TABLES = {
  brands: ['id', 'name', 'url', 'niche', 'audience', 'description', 'logo', 'status', 'drive_folder_id', 'created_at', 'updated_at'],
  drafts: ['id', 'request_id', 'brand_id', 'item_id', 'topic', 'platform', 'title', 'caption', 'hashtags', 'notes', 'status', 'approval_status', 'source', 'error', 'created_at', 'updated_at', 'decided_at', 'review_note', 'scheduled_for', 'approved_hash', 'publish_status', 'publish_error', 'published_at', 'post_url', 'publish_attempts', 'next_attempt_at'],
  quota_usage: ['id', 'period', 'used', 'updated_at'],
  accounts: ['id', 'brand_id', 'platform', 'external_id', 'display_name', 'status', 'last_checked_at', 'last_error', 'created_at', 'updated_at'],
  publish_log: ['id', 'draft_id', 'account_id', 'brand_id', 'platform', 'status', 'post_id', 'post_url', 'error', 'started_at', 'finished_at'],
  notifications: ['id', 'kind', 'title', 'body', 'brand_id', 'draft_id', 'created_at', 'is_read'],
  metrics: ['id', 'brand_id', 'platform', 'post_id', 'views', 'likes', 'comments', 'shares', 'fetched_at', 'error'],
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
  const hasAiTrigger = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'aiQueueTrigger';
  });
  if (!hasAiTrigger) ScriptApp.newTrigger('aiQueueTrigger').timeBased().everyMinutes(10).create();

  const hasPublishTrigger = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'publishTrigger';
  });
  if (!hasPublishTrigger) ScriptApp.newTrigger('publishTrigger').timeBased().everyMinutes(5).create();

  const hasMetricsTrigger = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === 'analyticsTrigger';
  });
  if (!hasMetricsTrigger) ScriptApp.newTrigger('analyticsTrigger').timeBased().everyHours(6).create();

  Logger.log('Setup complete. Drive folder "BrandPilot" is ready. The file scan, AI queue and the (still switched OFF) publisher are scheduled.');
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

function aiQueueTrigger() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    processAiQueue_();
    autoDraft_();
  } finally {
    lock.releaseLock();
  }
}

function publishTrigger() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    publishDue_();
  } finally {
    lock.releaseLock();
  }
}

function analyticsTrigger() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    fetchMetrics_(false);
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
    case 'ai.quota':
      return quotaState_();
    case 'ai.generate':
      return withLock_(function () { return generateDrafts_(p); });
    case 'ai.retry':
      return withLock_(function () { return retryDraft_(p); });
    case 'approvals.set':
      return withLock_(function () { return setApproval_(p); });
    case 'accounts.list':
      return listAccounts_();
    case 'accounts.save':
      return withLock_(function () { return saveAccount_(p); });
    case 'accounts.delete':
      return withLock_(function () { return deleteAccount_(p); });
    case 'accounts.check':
      return withLock_(function () { return checkAccount_(p); });
    case 'automation.get':
      return automationState_();
    case 'autodraft.set':
      return withLock_(function () { return setAutoDraft_(p); });
    case 'automation.set':
      return withLock_(function () { return setAutomation_(p); });
    case 'publish.now':
      return withLock_(function () { return publishNow_(p); });
    case 'publish.resolve':
      return withLock_(function () { return resolveUncertain_(p); });
    case 'analytics.get':
      return analyticsFor_(p);
    case 'analytics.refresh':
      return withLock_(function () { fetchMetrics_(true); return analyticsFor_(p); });
    case 'notifications.list':
      return listNotifications_();
    case 'notifications.read':
      return withLock_(function () { return markNotificationsRead_(); });
    case 'drafts.list':
      return listDrafts_(p);
    case 'drafts.setMedia':
      return withLock_(function () { return setMedia_(p); });
    case 'drafts.update':
      return withLock_(function () { return updateDraft_(p); });
    case 'drafts.delete':
      return withLock_(function () { return deleteDraft_(p); });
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
  deleteRows_('drafts', function (r) { return r.brand_id === id; });
  readAll_('accounts').filter(function (a) { return a.brand_id === id; }).forEach(function (a) {
    PropertiesService.getScriptProperties().deleteProperty(tokenName_(a));
  });
  deleteRows_('accounts', function (r) { return r.brand_id === id; });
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


/* ---------- free quota controller ---------- */
// Google's free AI quota resets at midnight Pacific time, so we count days in that zone.
// Rule: this program NEVER switches to a paid service. When the free quota is used up,
// work waits in a queue and resumes automatically after the reset.

const PACIFIC = 'America/Los_Angeles';

function pacificDay_(d) {
  return Utilities.formatDate(d || new Date(), PACIFIC, 'yyyy-MM-dd');
}

// The next moment the Pacific date changes (found by stepping, accurate to the minute).
function nextResetIso_() {
  const now = new Date();
  const today = pacificDay_(now);
  let t = now.getTime();
  for (let i = 0; i < 26 && pacificDay_(new Date(t)) === today; i++) t += 3600000;
  t -= 3600000;
  for (let i = 0; i < 61 && pacificDay_(new Date(t)) === today; i++) t += 60000;
  return new Date(t).toISOString();
}

function quotaState_() {
  const day = pacificDay_();
  const rows = readAll_('quota_usage').filter(function (r) { return r.period === 'ai_' + day; });
  const used = rows.length ? Number(rows[0].used) || 0 : 0;
  const limit = Number(CONFIG.AI_DAILY_LIMIT) || 0;
  const blockedUntil = PropertiesService.getScriptProperties().getProperty('AI_BLOCKED_UNTIL') || '';
  const blocked = !!blockedUntil && new Date(blockedUntil).getTime() > Date.now();
  return {
    used: used, limit: limit, remaining: Math.max(0, limit - used), blocked: blocked,
    available: !blocked && used < limit, resetsAt: nextResetIso_(), model: CONFIG.AI_MODEL,
    keyConfigured: !!PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY'),
  };
}

function bumpQuota_() {
  const id = 'ai_' + pacificDay_();
  const rows = readAll_('quota_usage').filter(function (r) { return r.id === id; });
  const now = new Date().toISOString();
  if (rows.length) {
    rows[0].used = String((Number(rows[0].used) || 0) + 1);
    rows[0].updated_at = now;
    updateRow_('quota_usage', rows[0]);
  } else {
    appendRows_('quota_usage', [{ id: id, period: id, used: '1', updated_at: now }]);
  }
}

/* ---------- AI content studio ---------- */

const PLATFORMS = {
  youtube: { title: 100, caption: 5000, hashtags: 15 },
  instagram: { title: 0, caption: 2200, hashtags: 30 },
  facebook: { title: 0, caption: 5000, hashtags: 10 },
};

function publicDraft_(r) {
  return {
    id: r.id, requestId: r.request_id, brandId: r.brand_id, itemId: r.item_id, topic: r.topic, platform: r.platform,
    title: r.title, caption: r.caption, hashtags: r.hashtags ? r.hashtags.split(/\s+/).filter(Boolean) : [], notes: r.notes,
    status: r.status, approval: r.approval_status, source: r.source, error: r.error, createdAt: r.created_at, updatedAt: r.updated_at,
    decidedAt: r.decided_at, reviewNote: r.review_note, scheduledFor: r.scheduled_for,
    publishStatus: r.publish_status, publishError: r.publish_error, publishedAt: r.published_at, postUrl: r.post_url,
    attempts: Number(r.publish_attempts) || 0, nextAttemptAt: r.next_attempt_at,
  };
}

function cleanText_(v, max) {
  return String(v === undefined || v === null ? '' : v)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .trim()
    .slice(0, max);
}

function cleanTags_(list, max) {
  const arr = Array.isArray(list) ? list : String(list || '').split(/[\s,]+/);
  const out = [];
  arr.forEach(function (t) {
    const word = String(t).replace(/[^\p{L}\p{N}_]/gu, '');
    const tag = word ? '#' + word.slice(0, 40) : '';
    if (tag && out.indexOf(tag) === -1 && out.length < max) out.push(tag);
  });
  return out;
}

function shortenTitle_(t, max) {
  t = cleanText_(t, 500);
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).trim();
}

function listDrafts_(p) {
  const brandId = p.brandId && p.brandId !== 'all' ? String(p.brandId) : null;
  return readAll_('drafts')
    .filter(function (r) { return !brandId || r.brand_id === brandId; })
    .sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; })
    .map(publicDraft_);
}

function generateDrafts_(p) {
  const brand = readAll_('brands').filter(function (b) { return b.id === p.brandId; })[0];
  if (!brand) throw err_('invalid', 'Choose a brand first.');
  if (brand.status === 'paused') throw err_('invalid', 'This brand is paused. Set it to active to prepare content.');
  const topic = cleanText_(p.topic, 1000);
  if (topic.length < 3) throw err_('invalid', 'Describe what the post is about (at least a few words).');
  const platforms = (Array.isArray(p.platforms) && p.platforms.length ? p.platforms : Object.keys(PLATFORMS))
    .filter(function (x, i, a) { return PLATFORMS[x] && a.indexOf(x) === i; });
  if (!platforms.length) throw err_('invalid', 'Choose at least one platform.');

  let itemId = '';
  if (p.itemId) {
    const item = readAll_('content_items').filter(function (r) { return r.id === p.itemId; })[0];
    if (!item || item.brand_id !== brand.id) throw err_('invalid', 'That file does not belong to this brand.');
    itemId = item.id;
  }
  if (!PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY')) {
    throw err_('not_configured', 'Add your free Gemini key as the script property GEMINI_API_KEY first.');
  }

  const requestId = 'req_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  const now = new Date().toISOString();
  const rows = platforms.map(function (pl) {
    return {
      id: 'draft_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), request_id: requestId, brand_id: brand.id, item_id: itemId,
      topic: topic, platform: pl, title: '', caption: '', hashtags: '', notes: '', status: 'queued', approval_status: 'pending',
      source: 'ai', error: '', created_at: now, updated_at: now,
    };
  });
  appendRows_('drafts', rows);
  if (quotaState_().available) runRequest_(requestId);
  return readAll_('drafts').filter(function (r) { return r.request_id === requestId; }).map(publicDraft_);
}

function buildPrompt_(brand, topic, fileName, platforms) {
  const shape = {
    youtube: '"youtube":{"title":"","description":"","hashtags":[""],"thumbnailIdea":"","scriptOutline":""}',
    instagram: '"instagram":{"caption":"","hashtags":[""],"thumbnailIdea":""}',
    facebook: '"facebook":{"post":"","hashtags":[""]}',
  };
  return [
    'You are a careful marketing copywriter for one website. Use ONLY the facts below.',
    'Website name: ' + brand.name,
    'Category: ' + (brand.niche || 'not given'),
    'Target audience: ' + (brand.audience || 'not given'),
    'About the website: ' + (brand.description || 'not given'),
    'Idea for this post: ' + topic,
    fileName ? 'The post will go with this file: ' + fileName : '',
    '',
    'Write one post for each of these platforms: ' + platforms.join(', ') + '.',
    'Rules:',
    '- Write each platform differently: its own wording, length and tone. Never copy one text to another platform.',
    '- YouTube: a clear, searchable title under 100 characters, and a helpful description of 2 to 4 short paragraphs. Use at most 3 hashtags.',
    '- Instagram: a short hook first, then the caption. Use 5 to 10 relevant hashtags.',
    '- Facebook: a friendly, conversational post. Use at most 3 hashtags.',
    '- Do not invent features, numbers, prices, awards, reviews or guarantees. Do not make claims that are not in the facts above.',
    '- No clickbait, no spam, no mention of other brands or competitors.',
    '- Do not include any web address; one is added automatically.',
    '- Also give a thumbnail idea, and for YouTube a short script outline, described in plain words.',
    '',
    'Reply with JSON only, in exactly this shape, including only these platforms:',
    '{' + platforms.map(function (x) { return shape[x]; }).join(',') + '}',
  ].filter(function (l) { return l !== null; }).join('\n');
}

// Returns { text } on success. Throws err with code 'quota' when Google says the free quota is used up.
function callGemini_(prompt) {
  const key = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(CONFIG.AI_MODEL) + ':generateContent';
  let res;
  try {
    res = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key }, muteHttpExceptions: true,
      payload: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.8, maxOutputTokens: 2048 },
      }),
    });
  } catch (e) {
    throw err_('ai_unavailable', 'Could not reach the AI service. It will be tried again.');
  }
  const code = res.getResponseCode();
  if (code === 429) {
    PropertiesService.getScriptProperties().setProperty('AI_BLOCKED_UNTIL', nextResetIso_());
    throw err_('quota', 'The free AI quota is used up for now.');
  }
  if (code === 400 || code === 401 || code === 403) {
    throw err_('not_configured', 'The AI service refused the request. Check the GEMINI_API_KEY and AI_MODEL values.');
  }
  if (code !== 200) throw err_('ai_unavailable', 'The AI service had a problem. Try again later.');
  bumpQuota_();
  try {
    const body = JSON.parse(res.getContentText());
    return body.candidates[0].content.parts[0].text;
  } catch (e) {
    throw err_('ai_bad_reply', 'The AI reply could not be read. Try again.');
  }
}

function parseReply_(text) {
  let t = String(text).trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(t); } catch (e) { throw err_('ai_bad_reply', 'The AI reply could not be read. Try again.'); }
}

// Generates all queued platforms of one request with a SINGLE AI call (saves free quota).
function runRequest_(requestId) {
  const drafts = readAll_('drafts').filter(function (r) { return r.request_id === requestId && r.status === 'queued'; });
  if (!drafts.length) return;
  const brand = readAll_('brands').filter(function (b) { return b.id === drafts[0].brand_id; })[0];
  const now = function () { return new Date().toISOString(); };
  const fail = function (message, status) {
    drafts.forEach(function (d) { d.status = status; d.error = message; d.updated_at = now(); updateRow_('drafts', d); });
  };
  if (!brand || brand.status === 'paused') return fail('The brand is missing or paused.', 'failed');

  let fileName = '';
  if (drafts[0].item_id) {
    const item = readAll_('content_items').filter(function (r) { return r.id === drafts[0].item_id; })[0];
    fileName = item ? item.name : '';
  }
  const platforms = drafts.map(function (d) { return d.platform; });

  let reply;
  try {
    reply = parseReply_(callGemini_(buildPrompt_(brand, drafts[0].topic, fileName, platforms)));
  } catch (e) {
    if (e.code === 'quota') return drafts.forEach(function (d) { d.error = 'Waiting for free quota. It will run automatically after the reset.'; updateRow_('drafts', d); });
    if (e.code === 'ai_unavailable') return drafts.forEach(function (d) { d.error = 'The AI service is busy. It will be tried again.'; updateRow_('drafts', d); });
    return fail(e.userMessage || 'The AI request failed.', 'failed');
  }

  drafts.forEach(function (d) {
    const r = reply && reply[d.platform];
    const limits = PLATFORMS[d.platform];
    const text = r && (d.platform === 'facebook' ? r.post : d.platform === 'youtube' ? r.description : r.caption);
    if (!r || !cleanText_(text, 10)) { d.status = 'failed'; d.error = 'The AI reply was incomplete for this platform. Try again.'; d.updated_at = now(); return updateRow_('drafts', d); }
    let caption = cleanText_(text, limits.caption);
    if (d.platform !== 'instagram') caption = cleanText_(caption + '\n\n' + brand.url, limits.caption);
    d.title = limits.title ? shortenTitle_(r.title || d.topic, limits.title) : '';
    d.caption = caption;
    d.hashtags = cleanTags_(r.hashtags, limits.hashtags).join(' ');
    d.notes = cleanText_([r.thumbnailIdea ? 'Thumbnail idea: ' + r.thumbnailIdea : '', r.scriptOutline ? 'Script outline: ' + r.scriptOutline : ''].filter(Boolean).join('\n'), 2000);
    d.status = 'ready';
    d.error = '';
    d.updated_at = now();
    updateRow_('drafts', d);
  });
}

// Runs waiting requests when free quota is available. Called every 10 minutes.
function processAiQueue_() {
  const queued = readAll_('drafts').filter(function (r) { return r.status === 'queued'; });
  const ids = [];
  queued.sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; }).forEach(function (r) { if (ids.indexOf(r.request_id) === -1) ids.push(r.request_id); });
  let done = 0;
  for (let i = 0; i < ids.length && done < 3; i++) {
    if (!quotaState_().available) break;
    if (done > 0) Utilities.sleep(6000);
    runRequest_(ids[i]);
    done++;
  }
  return { processed: done, waiting: Math.max(0, ids.length - done) };
}

// Retries one failed draft (p.id) or every failed draft of a request (p.requestId).
function retryDraft_(p) {
  const all = readAll_('drafts');
  const targets = all.filter(function (r) {
    return r.status === 'failed' && (p.requestId ? r.request_id === p.requestId : r.id === p.id);
  });
  if (!targets.length) {
    const exists = all.some(function (r) { return r.id === p.id || r.request_id === p.requestId; });
    throw err_(exists ? 'invalid' : 'not_found', exists ? 'Only failed drafts can be retried.' : 'That draft no longer exists.');
  }
  const now = new Date().toISOString();
  targets.forEach(function (d) { d.status = 'queued'; d.error = ''; d.updated_at = now; updateRow_('drafts', d); });
  const requestId = targets[0].request_id;
  if (quotaState_().available) runRequest_(requestId);
  const ids = targets.map(function (d) { return d.id; });
  return readAll_('drafts').filter(function (r) { return ids.indexOf(r.id) !== -1; }).map(publicDraft_);
}

function updateDraft_(p) {
  const d = readAll_('drafts').filter(function (r) { return r.id === p.id; })[0];
  if (!d) throw err_('not_found', 'That draft no longer exists.');
  if (d.status !== 'ready') throw err_('invalid', 'Only finished drafts can be edited.');
  assertNotPublished_(d);
  const limits = PLATFORMS[d.platform];
  const caption = cleanText_(p.caption, limits.caption + 1);
  if (!caption) throw err_('invalid', 'The text cannot be empty.');
  if (caption.length > limits.caption) throw err_('invalid', 'The text is too long for ' + d.platform + '.');
  const title = limits.title ? cleanText_(p.title, limits.title + 1) : '';
  if (limits.title && !title) throw err_('invalid', 'The title cannot be empty.');
  if (title.length > limits.title) throw err_('invalid', 'The title is too long. The limit is ' + limits.title + ' characters.');
  d.title = title;
  d.caption = caption;
  d.hashtags = cleanTags_(p.hashtags, limits.hashtags).join(' ');
  d.notes = cleanText_(p.notes, 2000);
  d.approval_status = 'pending'; // an edited post must be approved again
  d.decided_at = '';
  d.review_note = '';
  d.scheduled_for = '';
  d.approved_hash = '';
  resetPublish_(d);
  d.updated_at = new Date().toISOString();
  updateRow_('drafts', d);
  return publicDraft_(d);
}

function deleteDraft_(p) {
  const found = readAll_('drafts').filter(function (r) { return r.id === p.id; })[0];
  if (!found) throw err_('not_found', 'That draft no longer exists.');
  if (found.publish_status === 'publishing') throw err_('invalid', 'This post is being published right now.');
  deleteRows_('drafts', function (r) { return r.id === p.id; });
  return { deleted: p.id };
}

/* ---------- approval center ---------- */
// The ONLY way a draft becomes approved. AI code never sets this. The publisher (a later phase)
// publishes only drafts that are approved AND whose content still matches approved_hash (see publishDue_).

function contentHash_(d) {
  const text = [d.platform, d.title, d.caption, d.hashtags, d.item_id || ''].join('\u0001');
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text));
}

// Same limits the editor uses; checked again at approval time.
function draftProblem_(d) {
  const lim = PLATFORMS[d.platform];
  if (!lim) return 'Unknown platform.';
  if (lim.title && !String(d.title).trim()) return 'The title is empty.';
  if (lim.title && String(d.title).length > lim.title) return 'The title is too long.';
  if (!String(d.caption).trim()) return 'The text is empty.';
  if (String(d.caption).length > lim.caption) return 'The text is too long for ' + d.platform + '.';
  return '';
}

function setApproval_(p) {
  const d = readAll_('drafts').filter(function (r) { return r.id === p.id; })[0];
  if (!d) throw err_('not_found', 'That draft no longer exists.');
  const decision = String(p.decision || '');
  if (['approved', 'rejected', 'pending'].indexOf(decision) === -1) throw err_('invalid', 'Unknown decision.');
  if (d.status !== 'ready') throw err_('invalid', 'Only finished drafts can be reviewed.');
  assertNotPublished_(d);

  const now = new Date();
  d.approval_status = decision;
  d.decided_at = decision === 'pending' ? '' : now.toISOString();
  d.review_note = decision === 'rejected' ? cleanText_(p.note, 300) : '';
  d.scheduled_for = '';
  d.approved_hash = '';
  resetPublish_(d);

  if (decision === 'approved') {
    const brand = readAll_('brands').filter(function (b) { return b.id === d.brand_id; })[0];
    if (!brand) throw err_('invalid', 'The brand no longer exists.');
    if (brand.status === 'paused') throw err_('invalid', 'This brand is paused. Set it to active before approving posts.');
    const problem = draftProblem_(d);
    if (problem) throw err_('invalid', problem + ' Edit the draft first.');
    const mediaIssue = mediaProblem_(d);
    if (mediaIssue) throw err_('invalid', mediaIssue);
    if (p.scheduledFor) {
      const t = new Date(p.scheduledFor);
      if (isNaN(t.getTime())) throw err_('invalid', 'The publish time is not valid.');
      if (t.getTime() < now.getTime() + 60000) throw err_('invalid', 'Pick a publish time in the future.');
      if (t.getTime() > now.getTime() + 366 * 86400000) throw err_('invalid', 'Pick a publish time within the next year.');
      d.scheduled_for = t.toISOString();
    }
    d.approved_hash = contentHash_(d);
  }
  d.updated_at = now.toISOString();
  updateRow_('drafts', d);
  return publicDraft_(d);
}

/* ---------- publishing: accounts, connectors, automatic publisher ---------- */
// SAFETY RULES (each one is covered by a test):
//  1. Only drafts that are approved AND still match approved_hash are ever published.
//  2. A draft is only published to the account of ITS OWN brand. One account cannot belong to two brands.
//  3. Nothing is ever posted twice: a log row is written BEFORE the post is sent. If the result is unknown
//     (network cut, server error) the post is marked "uncertain" and is NEVER retried automatically.
//  4. A post is "published" only when the platform returned a post id.
//  5. Access tokens live only in Script properties. They are never stored in the Sheet, sent to the app or logged.
//  6. The automation switch is OFF until you turn it on.

const PUBLISH = { GRACE_MS: 24 * 3600000, STUCK_MS: 10 * 60000, MAX_ATTEMPTS: 3, PER_RUN: 8, BUDGET_MS: 240000 };
const RETRY_STATES = ['', 'retry', 'no_account'];
const LOCKED_STATES = ['published', 'publishing', 'uncertain'];

const CONNECTORS = {
  facebook: {
    label: 'Facebook Page',
    idHint: 'the numeric Page ID',
    validId: function (id) { return /^\d{5,25}$/.test(id); },
    publish: function (account, d) { return facebookPublish_(account, d); },
    check: function (account) { return facebookCheck_(account); },
    metrics: function (account, postId) { return facebookMetrics_(account, postId); },
  },
  youtube: {
    label: 'YouTube channel',
    idHint: 'the channel ID (starts with UC)',
    validId: function (id) { return /^UC[A-Za-z0-9_-]{22}$/.test(id); },
    publish: function (account, d) { return youtubePublish_(account, d); },
    check: function (account) { return youtubeCheck_(account); },
    metrics: function (account, postId) { return youtubeMetrics_(account, postId); },
  },
  // instagram needs a public image/video address; it is added in a later phase.
};

// Platforms whose posts need a file from the brand's Drive library.
const MEDIA_KINDS = { youtube: 'video' };
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;

function assertNotPublished_(d) {
  if (LOCKED_STATES.indexOf(d.publish_status) !== -1) {
    throw err_('invalid', d.publish_status === 'published' ? 'This post is already published.' : 'This post is being published or needs your check first.');
  }
}

function resetPublish_(d) {
  d.publish_status = '';
  d.publish_error = '';
  d.published_at = '';
  d.post_url = '';
  d.publish_attempts = '';
  d.next_attempt_at = '';
}

function tokenName_(a) {
  return 'TOKEN_' + String(a.id).toUpperCase();
}

function tokenFor_(a) {
  return PropertiesService.getScriptProperties().getProperty(tokenName_(a)) || '';
}

function metaVersion_() {
  return PropertiesService.getScriptProperties().getProperty('META_API_VERSION') || CONFIG.META_API_VERSION;
}

/* --- accounts --- */

function publicAccount_(a) {
  return {
    id: a.id, brandId: a.brand_id, platform: a.platform, externalId: a.external_id, displayName: a.display_name, status: a.status,
    lastCheckedAt: a.last_checked_at, lastError: a.last_error, tokenName: tokenName_(a), hasToken: !!tokenFor_(a),
  };
}

function listAccounts_() {
  return readAll_('accounts').map(publicAccount_);
}

function saveAccount_(p) {
  const brand = readAll_('brands').filter(function (b) { return b.id === p.brandId; })[0];
  if (!brand) throw err_('not_found', 'That brand no longer exists.');
  const platform = String(p.platform || '');
  const conn = CONNECTORS[platform];
  if (!conn) throw err_('invalid', 'Automatic posting for ' + (platform || 'this platform') + ' is not available yet.');
  const externalId = String(p.externalId || '').trim();
  if (!conn.validId(externalId)) throw err_('invalid', 'Enter ' + conn.idHint + ' (digits only).');
  const all = readAll_('accounts');
  const clash = all.filter(function (a) { return a.platform === platform && a.external_id === externalId && a.id !== p.id; })[0];
  if (clash) throw err_('invalid', 'That account is already connected' + (clash.brand_id === brand.id ? '.' : ' to a different brand. One account can belong to only one brand.'));
  const existing = all.filter(function (a) { return a.id === p.id; })[0];
  const sameSlot = all.filter(function (a) { return a.brand_id === brand.id && a.platform === platform && a.id !== p.id; })[0];
  if (sameSlot) throw err_('invalid', 'This brand already has a ' + conn.label + '. Remove it first.');
  const now = new Date().toISOString();
  const name = cleanText_(p.displayName, 80);
  if (existing) {
    if (existing.brand_id !== brand.id) throw err_('invalid', 'An account cannot be moved to another brand. Remove it and add it again.');
    if (existing.external_id !== externalId) { existing.status = 'new'; existing.last_error = ''; }
    existing.external_id = externalId;
    existing.display_name = name || existing.display_name;
    existing.updated_at = now;
    updateRow_('accounts', existing);
    return publicAccount_(existing);
  }
  const row = {
    id: 'acct_' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), brand_id: brand.id, platform: platform, external_id: externalId,
    display_name: name, status: 'new', last_checked_at: '', last_error: '', created_at: now, updated_at: now,
  };
  appendRows_('accounts', [row]);
  return publicAccount_(row);
}

function deleteAccount_(p) {
  const a = readAll_('accounts').filter(function (r) { return r.id === p.id; })[0];
  if (!a) throw err_('not_found', 'That account no longer exists.');
  PropertiesService.getScriptProperties().deleteProperty(tokenName_(a));
  deleteRows_('accounts', function (r) { return r.id === a.id; });
  return { deleted: a.id };
}

function checkAccount_(p) {
  const a = readAll_('accounts').filter(function (r) { return r.id === p.id; })[0];
  if (!a) throw err_('not_found', 'That account no longer exists.');
  const r = CONNECTORS[a.platform].check(a);
  a.last_checked_at = new Date().toISOString();
  if (r.ok) {
    a.status = 'connected';
    a.last_error = '';
    if (r.name) a.display_name = r.name;
  } else {
    a.status = r.kind === 'token' || r.kind === 'missing_token' ? 'needs_reconnect' : a.status === 'connected' ? 'connected' : 'new';
    a.last_error = r.message;
  }
  a.updated_at = a.last_checked_at;
  updateRow_('accounts', a);
  return publicAccount_(a);
}

/* --- Facebook Page connector (official Graph API) --- */

function graphRequest_(method, path, a, form) {
  const token = tokenFor_(a);
  if (!token) {
    return { ok: false, kind: 'missing_token', sure: true, message: 'No access token yet. Add the script property ' + tokenName_(a) + '.' };
  }
  const opts = { method: method, headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true };
  if (form) opts.payload = form;
  const scrub = function (t) { return String(t).split(token).join('***'); };
  let resp;
  try {
    resp = UrlFetchApp.fetch('https://graph.facebook.com/' + metaVersion_() + path, opts);
  } catch (e) {
    return { ok: false, kind: 'network', sure: false, message: 'Could not get an answer from Facebook.' };
  }
  const status = resp.getResponseCode();
  let body = {};
  try { body = JSON.parse(resp.getContentText()); } catch (e) { body = {}; }
  if (status >= 200 && status < 300) return { ok: true, body: body };
  const fe = body.error || {};
  const code = Number(fe.code) || 0;
  const msg = cleanText_(scrub(fe.message || 'Facebook answered with HTTP ' + status + '.'), 300);
  let kind = 'rejected';
  let sure = true; // true = Facebook clearly did NOT create the post
  if (status >= 500 || code === 1 || code === 2) { kind = 'server'; sure = false; }
  else if ([4, 17, 32, 341, 613].indexOf(code) !== -1 || status === 429) kind = 'rate';
  else if (code === 190 || code === 102) kind = 'token';
  else if (code === 10 || (code >= 200 && code <= 299)) kind = 'permission';
  return { ok: false, kind: kind, sure: sure, message: msg };
}

function facebookCheck_(a) {
  const r = graphRequest_('get', '/' + a.external_id + '?fields=id,name', a, null);
  if (!r.ok) return r;
  if (String(r.body.id) !== String(a.external_id)) return { ok: false, kind: 'rejected', message: 'Facebook returned a different Page than the ID you entered.' };
  return { ok: true, name: cleanText_(r.body.name, 80) };
}

function facebookPublish_(a, d) {
  const tags = String(d.hashtags || '').split(/\s+/).filter(Boolean).map(function (t) { return t.charAt(0) === '#' ? t : '#' + t; });
  const message = d.caption + (tags.length ? '\n\n' + tags.join(' ') : '');
  const r = graphRequest_('post', '/' + a.external_id + '/feed', a, { message: message });
  if (!r.ok) return r;
  const id = r.body && r.body.id ? String(r.body.id) : '';
  if (!id) return { ok: false, kind: 'server', sure: false, message: 'Facebook did not confirm the post.' };
  return { ok: true, postId: id, url: 'https://www.facebook.com/' + id };
}

/* --- media (the file a post needs) --- */

function mediaProblem_(d) {
  const kind = MEDIA_KINDS[d.platform];
  if (!kind) return '';
  const item = d.item_id ? readAll_('content_items').filter(function (r) { return r.id === d.item_id; })[0] : null;
  if (!item) return 'Choose a ' + kind + ' from this brand\'s library for this post.';
  if (item.brand_id !== d.brand_id) return 'The ' + kind + ' belongs to a different brand.';
  if (item.kind !== kind) return 'This post needs a ' + kind + ' file.';
  if ((Number(item.size_bytes) || 0) > MAX_VIDEO_BYTES) return 'The video is larger than ' + Math.round(MAX_VIDEO_BYTES / 1048576) + ' MB, which is the limit for automatic uploads.';
  if (!(Number(item.size_bytes) > 0)) return 'The video file looks empty.';
  return '';
}

// Attach (or change) the library file of a post. The post must be approved again afterwards.
function setMedia_(p) {
  const d = readAll_('drafts').filter(function (r) { return r.id === p.id; })[0];
  if (!d) throw err_('not_found', 'That draft no longer exists.');
  if (d.status !== 'ready') throw err_('invalid', 'Only finished drafts can be changed.');
  assertNotPublished_(d);
  if (!MEDIA_KINDS[d.platform]) throw err_('invalid', 'This platform does not use a media file yet.');
  const item = readAll_('content_items').filter(function (r) { return r.id === p.itemId; })[0];
  if (!item) throw err_('not_found', 'That file no longer exists.');
  if (item.brand_id !== d.brand_id) throw err_('invalid', 'That file belongs to a different brand.');
  d.item_id = item.id;
  const issue = mediaProblem_(d);
  if (issue) throw err_('invalid', issue);
  d.approval_status = 'pending'; // a different file means the post must be approved again
  d.decided_at = '';
  d.review_note = '';
  d.scheduled_for = '';
  d.approved_hash = '';
  resetPublish_(d);
  d.updated_at = new Date().toISOString();
  updateRow_('drafts', d);
  return publicDraft_(d);
}

/* --- YouTube connector (official YouTube Data API, resumable upload) --- */
// Needs a Google Cloud OAuth client (script properties YT_CLIENT_ID and YT_CLIENT_SECRET) and one
// refresh token PER CHANNEL (the account's TOKEN_ property). The video is read from the brand's Drive
// folder in chunks, so nothing is stored anywhere else.

const YT_CHUNK = 8 * 1024 * 1024; // must be a multiple of 256 KB

function youtubeAccessToken_(a) {
  const props = PropertiesService.getScriptProperties();
  const cid = props.getProperty('YT_CLIENT_ID');
  const secret = props.getProperty('YT_CLIENT_SECRET');
  const refresh = tokenFor_(a);
  if (!cid || !secret) return { ok: false, kind: 'missing_token', sure: true, message: 'Add the script properties YT_CLIENT_ID and YT_CLIENT_SECRET.' };
  if (!refresh) return { ok: false, kind: 'missing_token', sure: true, message: 'No access token yet. Add the script property ' + tokenName_(a) + '.' };
  let resp;
  try {
    resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
      method: 'post', muteHttpExceptions: true,
      payload: { client_id: cid, client_secret: secret, refresh_token: refresh, grant_type: 'refresh_token' },
    });
  } catch (e) {
    return { ok: false, kind: 'transient', sure: true, message: 'Could not reach Google to sign in to YouTube.' };
  }
  let body = {};
  try { body = JSON.parse(resp.getContentText()); } catch (e) { body = {}; }
  if (resp.getResponseCode() === 200 && body.access_token) return { ok: true, token: String(body.access_token) };
  const code = resp.getResponseCode();
  if (code >= 500) return { ok: false, kind: 'transient', sure: true, message: 'Google sign-in is temporarily unavailable.' };
  return { ok: false, kind: 'token', sure: true, message: 'Google rejected the saved YouTube sign-in (' + cleanText_(body.error || 'error ' + code, 60) + '). Create a new token for this channel.' };
}

function youtubeError_(resp, sureWhenServer) {
  const status = resp.getResponseCode();
  let e = {};
  try { e = (JSON.parse(resp.getContentText()) || {}).error || {}; } catch (x) { e = {}; }
  const reason = e.errors && e.errors[0] && e.errors[0].reason ? String(e.errors[0].reason) : '';
  const msg = cleanText_((e.message || 'YouTube answered with HTTP ' + status + '.') + (reason ? ' (' + reason + ')' : ''), 300);
  if (status >= 500) return { ok: false, kind: 'server', sure: !!sureWhenServer, message: msg };
  if (status === 401) return { ok: false, kind: 'token', sure: true, message: msg };
  if (status === 429 || ['quotaExceeded', 'uploadLimitExceeded', 'rateLimitExceeded', 'dailyLimitExceeded'].indexOf(reason) !== -1) return { ok: false, kind: 'rate', sure: true, message: msg };
  if (status === 403) return { ok: false, kind: 'permission', sure: true, message: msg };
  return { ok: false, kind: 'rejected', sure: true, message: msg };
}

function youtubeCheck_(a) {
  const t = youtubeAccessToken_(a);
  if (!t.ok) return t;
  let resp;
  try {
    resp = UrlFetchApp.fetch('https://www.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true', { method: 'get', headers: { Authorization: 'Bearer ' + t.token }, muteHttpExceptions: true });
  } catch (e) {
    return { ok: false, kind: 'network', sure: true, message: 'Could not reach YouTube.' };
  }
  if (resp.getResponseCode() !== 200) return youtubeError_(resp, true);
  let body = {};
  try { body = JSON.parse(resp.getContentText()); } catch (e) { body = {}; }
  const ch = (body.items || []).filter(function (c) { return String(c.id) === String(a.external_id); })[0];
  if (!ch) return { ok: false, kind: 'rejected', message: 'The Google account behind this token does not own the channel ' + a.external_id + '.' };
  return { ok: true, name: cleanText_(ch.snippet && ch.snippet.title, 80) };
}

function youtubePublish_(a, d) {
  const item = readAll_('content_items').filter(function (r) { return r.id === d.item_id; })[0];
  let file;
  try { file = DriveApp.getFileById(item.drive_file_id); } catch (e) { return { ok: false, kind: 'rejected', sure: true, message: 'Could not open the video in Google Drive. Was it moved or deleted?' }; }
  const size = file.getSize();
  const mime = file.getMimeType();
  if (!(size > 0) || size > MAX_VIDEO_BYTES) return { ok: false, kind: 'rejected', sure: true, message: 'The video size is not acceptable for automatic upload.' };
  const t = youtubeAccessToken_(a);
  if (!t.ok) return t;

  const tags = String(d.hashtags || '').split(/\s+/).filter(Boolean).map(function (x) { return x.replace(/^#/, ''); });
  const keywords = [];
  let used = 0;
  tags.forEach(function (x) { if (used + x.length + 1 <= 400) { keywords.push(x); used += x.length + 1; } });
  const strip = function (x) { return String(x).replace(/[<>]/g, ''); };
  const meta = {
    snippet: { title: strip(d.title).slice(0, 100), description: strip(d.caption + (tags.length ? '\n\n' + tags.map(function (x) { return '#' + x; }).join(' ') : '')), tags: keywords, categoryId: CONFIG.YOUTUBE_CATEGORY },
    status: { privacyStatus: CONFIG.YOUTUBE_PRIVACY, selfDeclaredMadeForKids: CONFIG.YOUTUBE_MADE_FOR_KIDS },
  };
  // 1. open an upload session (nothing exists on YouTube yet, so any failure here is safe to retry)
  let start;
  try {
    start = UrlFetchApp.fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
      method: 'post', muteHttpExceptions: true, contentType: 'application/json; charset=UTF-8', payload: JSON.stringify(meta),
      headers: { Authorization: 'Bearer ' + t.token, 'X-Upload-Content-Length': String(size), 'X-Upload-Content-Type': mime },
    });
  } catch (e) {
    return { ok: false, kind: 'transient', sure: true, message: 'Could not reach YouTube to start the upload.' };
  }
  if (start.getResponseCode() !== 200) return youtubeError_(start, true);
  const headers = start.getAllHeaders ? start.getAllHeaders() : start.getHeaders();
  const session = headers.Location || headers.location;
  if (!session) return { ok: false, kind: 'transient', sure: true, message: 'YouTube did not open an upload session.' };

  // 2. send the file in chunks. A video only exists once the LAST chunk is accepted, so a failure
  //    before that is safe to retry; a failure on the last chunk is "unknown".
  let offset = 0;
  while (offset < size) {
    const end = Math.min(offset + YT_CHUNK, size) - 1;
    const last = end === size - 1;
    let part;
    try {
      part = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + item.drive_file_id + '?alt=media', {
        method: 'get', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), Range: 'bytes=' + offset + '-' + end },
      });
    } catch (e) {
      return { ok: false, kind: 'transient', sure: true, message: 'Could not read the video from Google Drive.' };
    }
    if (part.getResponseCode() !== 200 && part.getResponseCode() !== 206) return { ok: false, kind: 'transient', sure: true, message: 'Google Drive did not return the video (HTTP ' + part.getResponseCode() + ').' };
    let resp;
    try {
      resp = UrlFetchApp.fetch(session, {
        method: 'put', muteHttpExceptions: true, contentType: mime, payload: part.getContent(),
        headers: { 'Content-Range': 'bytes ' + offset + '-' + end + '/' + size },
      });
    } catch (e) {
      return { ok: false, kind: 'transient', sure: !last, message: last ? 'The connection dropped while finishing the upload.' : 'The connection dropped during the upload.' };
    }
    const code = resp.getResponseCode();
    if (!last) {
      if (code !== 308) return youtubeError_(resp, true);
      const h = resp.getAllHeaders ? resp.getAllHeaders() : resp.getHeaders();
      const range = h.Range || h.range;
      const upto = range ? parseInt(String(range).split('-')[1], 10) : end;
      offset = isNaN(upto) ? end + 1 : upto + 1;
      continue;
    }
    if (code === 200 || code === 201) {
      let body = {};
      try { body = JSON.parse(resp.getContentText()); } catch (e) { body = {}; }
      if (!body.id) return { ok: false, kind: 'server', sure: false, message: 'YouTube did not confirm the video.' };
      return { ok: true, postId: String(body.id), url: 'https://www.youtube.com/watch?v=' + body.id };
    }
    return youtubeError_(resp, false);
  }
  return { ok: false, kind: 'server', sure: false, message: 'The upload ended without a confirmation from YouTube.' };
}

/* --- analytics (official numbers only; anything a platform does not give is left empty = "unavailable") --- */

const METRICS = { MAX_AGE_MS: 30 * 86400000, MIN_GAP_MS: 5 * 3600000, PER_RUN: 30 };

function facebookMetrics_(a, postId) {
  const r = graphRequest_('get', '/' + encodeURIComponent(postId) + '?fields=reactions.summary(true).limit(0),comments.summary(true).limit(0),shares', a, null);
  if (!r.ok) return r;
  const b = r.body || {};
  const n = function (x) { return x === undefined || x === null ? '' : Number(x); };
  return {
    ok: true, views: '', // Facebook does not give a simple view count for a post through this call
    likes: n(b.reactions && b.reactions.summary && b.reactions.summary.total_count),
    comments: n(b.comments && b.comments.summary && b.comments.summary.total_count),
    shares: b.shares && b.shares.count !== undefined ? Number(b.shares.count) : 0,
  };
}

function youtubeMetrics_(a, postId) {
  const t = youtubeAccessToken_(a);
  if (!t.ok) return t;
  let resp;
  try {
    resp = UrlFetchApp.fetch('https://www.googleapis.com/youtube/v3/videos?part=statistics&id=' + encodeURIComponent(postId), { method: 'get', headers: { Authorization: 'Bearer ' + t.token }, muteHttpExceptions: true });
  } catch (e) {
    return { ok: false, message: 'Could not reach YouTube.' };
  }
  if (resp.getResponseCode() !== 200) return youtubeError_(resp, true);
  let body = {};
  try { body = JSON.parse(resp.getContentText()); } catch (e) { body = {}; }
  const st = body.items && body.items[0] && body.items[0].statistics;
  if (!st) return { ok: false, message: 'YouTube has no statistics for this video yet.' };
  const n = function (x) { return x === undefined ? '' : Number(x); }; // hidden counts stay empty
  return { ok: true, views: n(st.viewCount), likes: n(st.likeCount), comments: n(st.commentCount), shares: '' };
}

function fetchMetrics_(force) {
  const now = Date.now();
  const drafts = readAll_('drafts').filter(function (d) {
    return d.publish_status === 'published' && d.published_at && now - new Date(d.published_at).getTime() < METRICS.MAX_AGE_MS;
  });
  const existing = {};
  readAll_('metrics').forEach(function (m) { existing[m.id] = m; });
  const accounts = readAll_('accounts');
  const logs = readAll_('publish_log');
  let done = 0;
  drafts.sort(function (a, b) {
    const fa = existing[a.id] ? existing[a.id].fetched_at : '', fb = existing[b.id] ? existing[b.id].fetched_at : '';
    return fa < fb ? -1 : fa > fb ? 1 : 0; // never-fetched first, then the stalest
  });
  for (let i = 0; i < drafts.length && done < METRICS.PER_RUN; i++) {
    const d = drafts[i];
    const old = existing[d.id];
    if (old && !force && now - new Date(old.fetched_at).getTime() < METRICS.MIN_GAP_MS) continue;
    if (old && force && now - new Date(old.fetched_at).getTime() < 60000) continue; // at most once a minute per post
    const log = logs.filter(function (l) { return l.draft_id === d.id && l.status === 'published' && l.post_id; })[0];
    const acc = accounts.filter(function (x) { return x.brand_id === d.brand_id && x.platform === d.platform; })[0];
    const conn = CONNECTORS[d.platform];
    if (!log || !acc || !conn || !conn.metrics) continue; // posts marked as published by hand have no id to look up
    const r = conn.metrics(acc, log.post_id);
    done++;
    const row = old || { id: d.id, brand_id: d.brand_id, platform: d.platform, post_id: log.post_id, views: '', likes: '', comments: '', shares: '', fetched_at: '', error: '' };
    row.fetched_at = new Date().toISOString();
    if (r.ok) {
      row.views = r.views; row.likes = r.likes; row.comments = r.comments; row.shares = r.shares; row.error = '';
    } else {
      row.error = cleanText_(r.message, 200);
    }
    if (old) updateRow_('metrics', row); else appendRows_('metrics', [row]);
  }
  return { fetched: done };
}

function analyticsFor_(p) {
  const brandId = p && p.brandId && p.brandId !== 'all' ? String(p.brandId) : '';
  const mById = {};
  readAll_('metrics').forEach(function (m) { mById[m.id] = m; });
  const num = function (v) { return v === '' || v === undefined ? null : Number(v); };
  const posts = readAll_('drafts').filter(function (d) {
    return d.publish_status === 'published' && (!brandId || d.brand_id === brandId);
  }).sort(function (a, b) { return a.published_at < b.published_at ? 1 : -1; }).map(function (d) {
    const m = mById[d.id];
    return {
      draftId: d.id, brandId: d.brand_id, platform: d.platform, topic: d.topic, postUrl: d.post_url, publishedAt: d.published_at,
      views: m ? num(m.views) : null, likes: m ? num(m.likes) : null, comments: m ? num(m.comments) : null, shares: m ? num(m.shares) : null,
      fetchedAt: m ? m.fetched_at : '', error: m ? m.error : '',
    };
  });
  const sum = function (k) {
    const vals = posts.map(function (x) { return x[k]; }).filter(function (v) { return v !== null; });
    return vals.length ? vals.reduce(function (a, b) { return a + b; }, 0) : null; // null = no platform gave this number
  };
  return { posts: posts, totals: { posts: posts.length, views: sum('views'), likes: sum('likes'), comments: sum('comments'), shares: sum('shares') } };
}

/* --- notifications --- */

function notify_(kind, title, body, brandId, draftId) {
  try {
    appendRows_('notifications', [{
      id: 'note_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12), kind: kind, title: cleanText_(title, 120), body: cleanText_(body, 400),
      brand_id: brandId || '', draft_id: draftId || '', created_at: new Date().toISOString(), is_read: '',
    }]);
    const rows = readAll_('notifications');
    if (rows.length > 200) {
      const drop = rows.slice(0, rows.length - 200).map(function (r) { return r.id; });
      deleteRows_('notifications', function (r) { return drop.indexOf(r.id) !== -1; });
    }
    if (CONFIG.EMAIL_NOTIFICATIONS && typeof MailApp !== 'undefined' && MailApp.getRemainingDailyQuota() > 5) {
      MailApp.sendEmail(CONFIG.ALLOWED_EMAIL, 'BrandPilot: ' + title, body);
    }
  } catch (e) {
    console.error('notify failed: ' + String(e && e.message));
  }
}

function listNotifications_() {
  const all = readAll_('notifications');
  return {
    unread: all.filter(function (r) { return !r.is_read; }).length,
    items: all.slice().reverse().slice(0, 60).map(function (r) {
      return { id: r.id, kind: r.kind, title: r.title, body: r.body, brandId: r.brand_id, draftId: r.draft_id, createdAt: r.created_at, read: !!r.is_read };
    }),
  };
}

function markNotificationsRead_() {
  readAll_('notifications').filter(function (r) { return !r.is_read; }).forEach(function (r) { r.is_read = '1'; updateRow_('notifications', r); });
  return listNotifications_();
}

/* --- automation switch and status --- */

function automationOn_() {
  return PropertiesService.getScriptProperties().getProperty('AUTOMATION') === 'on';
}

function automationState_() {
  const props = PropertiesService.getScriptProperties();
  const drafts = readAll_('drafts');
  return {
    enabled: automationOn_(),
    autoDraft: autoDraftOn_(),
    lastRun: props.getProperty('LAST_PUBLISH_RUN') || '',
    waiting: drafts.filter(function (d) { return d.approval_status === 'approved' && RETRY_STATES.indexOf(d.publish_status) !== -1; }).length,
    needsAttention: drafts.filter(function (d) { return ['failed', 'uncertain', 'missed', 'blocked'].indexOf(d.publish_status) !== -1; }).length,
    publishedCount: drafts.filter(function (d) { return d.publish_status === 'published'; }).length,
  };
}

function setAutomation_(p) {
  PropertiesService.getScriptProperties().setProperty('AUTOMATION', p.enabled === true ? 'on' : 'off');
  return automationState_();
}

/* --- automatic draft preparation (detect content -> AI prepares -> Approval Center) --- */
// New files in a BRAND folder get AI drafts for that brand's connected platforms. Drafts always start
// "pending": this code can never approve or publish anything. Files in the Inbox are never touched.

const AUTO_DRAFT_PER_RUN = 2;

function autoDraftOn_() {
  return PropertiesService.getScriptProperties().getProperty('AUTO_DRAFT') === 'on';
}

function setAutoDraft_(p) {
  PropertiesService.getScriptProperties().setProperty('AUTO_DRAFT', p.enabled === true ? 'on' : 'off');
  return automationState_();
}

function topicFromFile_(name) {
  const base = String(name).replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return 'New content: ' + (base || 'untitled');
}

function autoDraft_() {
  if (!autoDraftOn_()) return { prepared: 0 };
  if (!PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY')) return { prepared: 0 };
  const brands = readAll_('brands');
  const accounts = readAll_('accounts');
  const candidates = readAll_('content_items').filter(function (i) {
    return i.process_status === 'new' && i.brand_id && i.brand_id !== 'unassigned' && ['video', 'image', 'text'].indexOf(i.kind) !== -1;
  }).sort(function (a, b) { return a.created_at < b.created_at ? -1 : 1; });
  let prepared = 0;
  for (let i = 0; i < candidates.length && prepared < AUTO_DRAFT_PER_RUN; i++) {
    if (!quotaState_().available) break;
    const item = candidates[i];
    const brand = brands.filter(function (b) { return b.id === item.brand_id; })[0];
    if (!brand || brand.status === 'paused') continue;
    const platforms = accounts.filter(function (a) {
      return a.brand_id === brand.id && a.status === 'connected' && PLATFORMS[a.platform] && (!MEDIA_KINDS[a.platform] || MEDIA_KINDS[a.platform] === item.kind);
    }).map(function (a) { return a.platform; });
    if (!platforms.length) continue; // nothing connected that could use this file: leave it for later
    item.process_status = 'drafted'; // marked first, so a crash can never make duplicates
    item.note = 'Drafts prepared automatically.';
    item.updated_at = new Date().toISOString();
    updateRow_('content_items', item);
    try {
      generateDrafts_({ brandId: brand.id, topic: topicFromFile_(item.name), platforms: platforms, itemId: item.id });
      prepared++;
      notify_('drafts', 'New drafts to approve', brand.name + ': drafts for "' + item.name + '" are ready (' + platforms.join(', ') + '). Open Approvals.', brand.id, '');
    } catch (e) {
      item.process_status = 'new';
      item.note = 'Could not prepare drafts: ' + String(e.userMessage || 'error');
      updateRow_('content_items', item);
      break;
    }
  }
  return { prepared: prepared };
}

/* --- the publisher --- */

function logRows_(draftId) {
  return readAll_('publish_log').filter(function (l) { return l.draft_id === draftId; });
}

function setPublish_(d, status, error, extra) {
  d.publish_status = status;
  d.publish_error = error || '';
  Object.keys(extra || {}).forEach(function (k) { d[k] = extra[k]; });
  d.updated_at = new Date().toISOString();
  updateRow_('drafts', d);
}

// Anything "started" for more than 10 minutes had an unknown outcome: never retry it by itself.
function markStuck_() {
  const now = Date.now();
  readAll_('publish_log').filter(function (l) {
    return l.status === 'started' && now - new Date(l.started_at).getTime() > PUBLISH.STUCK_MS;
  }).forEach(function (l) {
    l.status = 'uncertain';
    l.error = 'The result was never recorded.';
    l.finished_at = new Date().toISOString();
    updateRow_('publish_log', l);
    const d = readAll_('drafts').filter(function (x) { return x.id === l.draft_id; })[0];
    if (d && d.publish_status !== 'published') {
      setPublish_(d, 'uncertain', 'We could not confirm whether this was posted. Check the Page, then tell BrandPilot what happened.');
      notify_('attention', 'Check this post', 'We could not confirm whether a ' + d.platform + ' post went out. Open Approvals to resolve it.', d.brand_id, d.id);
    }
  });
}

function dueTime_(d) {
  return d.scheduled_for || d.decided_at || d.updated_at;
}

function publishDue_() {
  if (!automationOn_()) return { ran: false };
  const props = PropertiesService.getScriptProperties();
  const start = Date.now();
  props.setProperty('LAST_PUBLISH_RUN', new Date().toISOString());
  markStuck_();
  const now = Date.now();
  const due = readAll_('drafts').filter(function (d) {
    return d.approval_status === 'approved' && d.status === 'ready' && RETRY_STATES.indexOf(d.publish_status) !== -1 &&
      new Date(dueTime_(d)).getTime() <= now && (!d.next_attempt_at || new Date(d.next_attempt_at).getTime() <= now);
  }).sort(function (a, b) { return new Date(dueTime_(a)) - new Date(dueTime_(b)); });
  let attempted = 0;
  let uploaded = false; // only one video upload per run: uploads are slow and a run has 6 minutes
  for (let i = 0; i < due.length; i++) {
    if (attempted >= PUBLISH.PER_RUN || Date.now() - start > PUBLISH.BUDGET_MS) break;
    if (MEDIA_KINDS[due[i].platform] && uploaded) continue;
    if (processDraft_(due[i], false)) {
      attempted++;
      if (MEDIA_KINDS[due[i].platform]) uploaded = true;
    }
  }
  return { ran: true, attempted: attempted };
}

// Returns true when a post was actually sent to a platform.
function processDraft_(d, manual) {
  const brand = readAll_('brands').filter(function (b) { return b.id === d.brand_id; })[0];
  if (!brand || brand.status === 'paused') return false; // paused brands never publish

  if (!d.approved_hash || contentHash_(d) !== d.approved_hash) {
    setPublish_(d, 'blocked', 'The text changed after it was approved. Approve it again.');
    notify_('attention', 'Post blocked', 'A ' + d.platform + ' post for ' + brand.name + ' changed after approval, so it was not published.', d.brand_id, d.id);
    return false;
  }
  const conn = CONNECTORS[d.platform];
  if (!conn) {
    if (d.publish_status !== 'unsupported') setPublish_(d, 'unsupported', 'Automatic posting for ' + d.platform + ' is not available yet. Post this one by hand.');
    return false;
  }
  if (!manual && Date.now() - new Date(dueTime_(d)).getTime() > PUBLISH.GRACE_MS) {
    setPublish_(d, 'missed', 'This post was more than a day late, so it was not published automatically. Use Publish now if you still want it.');
    notify_('attention', 'Post missed', 'A ' + d.platform + ' post for ' + brand.name + ' was not published in time.', d.brand_id, d.id);
    return false;
  }
  const mediaIssue = mediaProblem_(d);
  if (mediaIssue) {
    setPublish_(d, 'blocked', mediaIssue + ' Fix it, then approve the post again.');
    notify_('attention', 'Post blocked', brand.name + ' (' + d.platform + '): ' + mediaIssue, d.brand_id, d.id);
    return false;
  }
  const account = readAll_('accounts').filter(function (a) { return a.brand_id === d.brand_id && a.platform === d.platform; })[0];
  if (!account || account.brand_id !== d.brand_id || account.platform !== d.platform) {
    if (d.publish_status !== 'no_account') setPublish_(d, 'no_account', 'No ' + conn.label + ' is connected to ' + brand.name + ' yet.');
    return false;
  }
  if (account.status !== 'connected') {
    const msg = 'The ' + conn.label + ' for ' + brand.name + ' is not connected. Open Social accounts and check the connection.';
    if (d.publish_error !== msg || d.publish_status !== 'no_account') setPublish_(d, 'no_account', msg);
    return false;
  }

  // Duplicate protection: look at every earlier attempt for this exact post.
  const logs = logRows_(d.id);
  const done = logs.filter(function (l) { return l.status === 'published'; })[0];
  if (done) {
    setPublish_(d, 'published', '', { published_at: done.finished_at, post_url: done.post_url });
    return false;
  }
  if (logs.some(function (l) { return l.status === 'started' || l.status === 'uncertain'; })) {
    if (d.publish_status !== 'uncertain') setPublish_(d, 'uncertain', 'We could not confirm whether this was posted. Check the Page, then tell BrandPilot what happened.');
    return false;
  }

  const attempts = (Number(d.publish_attempts) || 0) + 1;
  const logId = 'log_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  appendRows_('publish_log', [{
    id: logId, draft_id: d.id, account_id: account.id, brand_id: d.brand_id, platform: d.platform, status: 'started', started_at: new Date().toISOString(),
  }]);
  setPublish_(d, 'publishing', '', { publish_attempts: attempts, next_attempt_at: '' });
  if (typeof SpreadsheetApp.flush === 'function') SpreadsheetApp.flush();

  const res = conn.publish(account, d);
  const log = readAll_('publish_log').filter(function (l) { return l.id === logId; })[0];
  log.finished_at = new Date().toISOString();
  if (res.ok) {
    log.status = 'published'; log.post_id = res.postId; log.post_url = res.url;
    updateRow_('publish_log', log);
    setPublish_(d, 'published', '', { published_at: log.finished_at, post_url: res.url, next_attempt_at: '' });
    notify_('published', 'Published to ' + conn.label, brand.name + ': your ' + d.platform + ' post is live. ' + res.url, d.brand_id, d.id);
    return true;
  }
  log.error = res.message;
  if (!res.sure) {
    log.status = 'uncertain';
    updateRow_('publish_log', log);
    setPublish_(d, 'uncertain', 'We could not confirm whether this was posted (' + res.message + '). Check the Page, then tell BrandPilot what happened.');
    notify_('attention', 'Check this post', 'A ' + d.platform + ' post for ' + brand.name + ' may or may not have gone out. Open Approvals to resolve it.', d.brand_id, d.id);
    return true;
  }
  log.status = 'failed';
  updateRow_('publish_log', log);
  if ((res.kind === 'rate' || res.kind === 'transient') && attempts < PUBLISH.MAX_ATTEMPTS) {
    setPublish_(d, 'retry', res.message, { next_attempt_at: new Date(Date.now() + attempts * 15 * 60000).toISOString() });
    return true;
  }
  if (res.kind === 'token' || res.kind === 'missing_token') {
    account.status = 'needs_reconnect';
    account.last_error = res.message;
    account.updated_at = log.finished_at;
    updateRow_('accounts', account);
  }
  setPublish_(d, 'failed', res.message);
  notify_('failed', 'Publishing failed', brand.name + ' (' + d.platform + '): ' + res.message, d.brand_id, d.id);
  return true;
}

function publishNow_(p) {
  const d = readAll_('drafts').filter(function (r) { return r.id === p.id; })[0];
  if (!d) throw err_('not_found', 'That draft no longer exists.');
  if (d.approval_status !== 'approved' || d.status !== 'ready') throw err_('invalid', 'Only approved posts can be published.');
  if (['published', 'publishing', 'uncertain', 'blocked'].indexOf(d.publish_status) !== -1) {
    throw err_('invalid', d.publish_status === 'published' ? 'This post is already published.' : 'This post cannot be published right now. Open its details.');
  }
  d.publish_attempts = '';
  d.next_attempt_at = '';
  const brand = readAll_('brands').filter(function (b) { return b.id === d.brand_id; })[0];
  if (brand && brand.status === 'paused') throw err_('invalid', 'This brand is paused. Set it to active first.');
  processDraft_(d, true);
  return publicDraft_(readAll_('drafts').filter(function (r) { return r.id === d.id; })[0]);
}

// For a post whose outcome is unknown. The owner looks at the Page and tells us what happened.
function resolveUncertain_(p) {
  const d = readAll_('drafts').filter(function (r) { return r.id === p.id; })[0];
  if (!d) throw err_('not_found', 'That draft no longer exists.');
  if (d.publish_status !== 'uncertain') throw err_('invalid', 'This post does not need checking.');
  const outcome = String(p.outcome || '');
  if (['posted', 'not_posted'].indexOf(outcome) === -1) throw err_('invalid', 'Unknown choice.');
  const now = new Date().toISOString();
  logRows_(d.id).filter(function (l) { return l.status === 'started' || l.status === 'uncertain'; }).forEach(function (l) {
    l.status = outcome === 'posted' ? 'published' : 'abandoned';
    l.finished_at = now;
    updateRow_('publish_log', l);
  });
  if (outcome === 'posted') {
    setPublish_(d, 'published', '', { published_at: now, post_url: '', next_attempt_at: '' });
  } else {
    // Back in the queue: the next publishing run (or Publish now) will try again.
    setPublish_(d, 'no_account', 'Waiting for the next publishing run.', { publish_attempts: '', next_attempt_at: '' });
  }
  return publicDraft_(readAll_('drafts').filter(function (r) { return r.id === d.id; })[0]);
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
