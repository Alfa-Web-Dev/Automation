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
};

const VERSION = '0.5.0';
const LIMITS = { name: 60, description: 500, logo: 45000 }; // a Sheets cell holds at most 50,000 characters
const SCAN_BUDGET_MS = 240000; // stop scanning after 4 minutes; Apps Script stops at 6

const TABLES = {
  brands: ['id', 'name', 'url', 'niche', 'audience', 'description', 'logo', 'status', 'drive_folder_id', 'created_at', 'updated_at'],
  drafts: ['id', 'request_id', 'brand_id', 'item_id', 'topic', 'platform', 'title', 'caption', 'hashtags', 'notes', 'status', 'approval_status', 'source', 'error', 'created_at', 'updated_at', 'decided_at', 'review_note', 'scheduled_for', 'approved_hash'],
  quota_usage: ['id', 'period', 'used', 'updated_at'],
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

  Logger.log('Setup complete. Drive folder "BrandPilot" is ready. The 10-minute file scan and AI queue are on.');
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
    case 'drafts.list':
      return listDrafts_(p);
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
  d.updated_at = new Date().toISOString();
  updateRow_('drafts', d);
  return publicDraft_(d);
}

function deleteDraft_(p) {
  if (!readAll_('drafts').some(function (r) { return r.id === p.id; })) throw err_('not_found', 'That draft no longer exists.');
  deleteRows_('drafts', function (r) { return r.id === p.id; });
  return { deleted: p.id };
}

/* ---------- approval center ---------- */
// The ONLY way a draft becomes approved. AI code never sets this. The publisher (a later phase)
// must publish only drafts that are approved AND whose content still matches approved_hash.

function contentHash_(d) {
  const text = [d.platform, d.title, d.caption, d.hashtags].join('\u0001');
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

  const now = new Date();
  d.approval_status = decision;
  d.decided_at = decision === 'pending' ? '' : now.toISOString();
  d.review_note = decision === 'rejected' ? cleanText_(p.note, 300) : '';
  d.scheduled_for = '';
  d.approved_hash = '';

  if (decision === 'approved') {
    const brand = readAll_('brands').filter(function (b) { return b.id === d.brand_id; })[0];
    if (!brand) throw err_('invalid', 'The brand no longer exists.');
    if (brand.status === 'paused') throw err_('invalid', 'This brand is paused. Set it to active before approving posts.');
    const problem = draftProblem_(d);
    if (problem) throw err_('invalid', problem + ' Edit the draft first.');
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
