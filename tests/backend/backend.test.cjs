const vm = require('vm'), fs = require('fs'), assert = require('assert');
const code = fs.readFileSync(require('path').join(__dirname, '../../backend/Code.gs'), 'utf8');

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('PASS ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n   ' + e.message); } };

const { makeEnv } = require('./mockgoogle.cjs');

const call = (e, action, payload, token = 'tok') => e.post({ token, action, payload });

// ---------- security ----------
t('unconfigured backend refuses everything', () => {
  const e = makeEnv();
  const raw = fs.readFileSync(require('path').join(__dirname, '../../backend/Code.gs'), 'utf8');
  const vmctx = vm.createContext({ console, UrlFetchApp: {}, ContentService: { MimeType: { JSON: 'j' }, createTextOutput: (s) => ({ text: s, setMimeType() { return this; } }) } });
  vm.runInContext(raw, vmctx);
  const r = JSON.parse(vmctx.doPost({ postData: { contents: JSON.stringify({ token: 'x', action: 'ping' }) } }).text);
  assert.equal(r.ok, false); assert.equal(r.error.code, 'not_configured');
});
t('missing token rejected', () => { const e = makeEnv(); e.ctx.setup(); const r = e.post({ action: 'ping' }); assert.equal(r.ok, false); assert.equal(r.error.code, 'auth'); });
t('invalid token rejected (Google says 400)', () => { const e = makeEnv(); e.ctx.setup(); e.setToken(null); const r = call(e, 'ping'); assert.equal(r.error.code, 'auth'); });
t('token for a different app rejected', () => { const e = makeEnv(); e.ctx.setup(); e.goodToken(); e.setToken({ aud: 'other', email: 'owner@example.com', email_verified: 'true', exp: String(Date.now() / 1000 + 100) }); assert.equal(call(e, 'ping').error.code, 'auth'); });
t('other person\'s Google account rejected', () => { const e = makeEnv(); e.ctx.setup(); e.setToken({ aud: 'client-123', email: 'stranger@example.com', email_verified: 'true', exp: String(Date.now() / 1000 + 100) }); assert.equal(call(e, 'ping').error.code, 'forbidden'); });
t('unverified email rejected', () => { const e = makeEnv(); e.ctx.setup(); e.setToken({ aud: 'client-123', email: 'owner@example.com', email_verified: 'false', exp: String(Date.now() / 1000 + 100) }); assert.equal(call(e, 'ping').error.code, 'auth'); });
t('expired token rejected', () => { const e = makeEnv(); e.ctx.setup(); e.setToken({ aud: 'client-123', email: 'owner@example.com', email_verified: 'true', exp: String(Date.now() / 1000 - 10) }); assert.equal(call(e, 'ping').error.code, 'auth'); });
t('owner accepted (email compared case-insensitively) and cached', () => {
  const e = makeEnv(); e.ctx.setup(); e.goodToken();
  assert.equal(call(e, 'ping').ok, true); assert.equal(call(e, 'ping').ok, true);
  assert.equal(e.fetchCount(), 1, 'second call should hit the cache');
});
t('unknown action rejected', () => { const e = makeEnv(); e.ctx.setup(); e.goodToken(); assert.equal(call(e, 'nope').error.code, 'bad_request'); });
t('internal errors do not leak details', () => {
  const e = makeEnv(); e.goodToken();   // setup NOT run -> sheets missing
  const r = call(e, 'brands.list'); assert.equal(r.ok, false); assert.ok(!/at |Error:/.test(r.error.message));
});

// ---------- setup ----------
t('setup creates tables, folders and one of each trigger, and is safe to run twice', () => {
  const e = makeEnv(); e.ctx.setup(); e.ctx.setup();
  assert.ok(e.sheets.brands && e.sheets.content_items);
  assert.equal(e.sheets.brands.rows[0][0], 'id');
  assert.deepEqual(e.triggers.map((t) => t.getHandlerFunction()).sort(), ['aiQueueTrigger', 'scanTrigger']);
  assert.equal(Object.values(e.folders).filter((f) => f.name === 'BrandPilot').length, 1);
});

// ---------- brands ----------
const ready = () => { const e = makeEnv(); e.ctx.setup(); e.goodToken(); return e; };
const mk = (e, o) => call(e, 'brands.save', Object.assign({ name: 'Tools Hub', url: 'toolshub.com' }, o));

t('create brand makes a Drive folder and stores a row', () => {
  const e = ready(); const r = mk(e, {});
  assert.equal(r.ok, true); assert.match(r.data.id, /^brand_/); assert.equal(r.data.url, 'https://toolshub.com');
  assert.equal(e.folders[r.data.driveFolderId].name, 'Tools Hub');
  assert.equal(call(e, 'brands.list').data.length, 1);
});
t('brand validation: name, url, logo, long description', () => {
  const e = ready();
  assert.equal(mk(e, { name: ' ' }).error.code, 'invalid');
  assert.equal(mk(e, { url: 'notaurl' }).error.code, 'invalid');
  assert.equal(mk(e, { logo: 'javascript:alert(1)' }).error.code, 'invalid');
  assert.equal(mk(e, { logo: 'data:image/png;base64,' + 'A'.repeat(46000) }).error.code, 'invalid');
  assert.equal(mk(e, { description: 'x'.repeat(501) }).error.code, 'invalid');
  assert.equal(call(e, 'brands.list').data.length, 0);
});
t('good logo accepted', () => { const e = ready(); assert.equal(mk(e, { logo: 'data:image/webp;base64,AAAA' }).ok, true); });
t('duplicate name rejected case-insensitively; editing own name allowed', () => {
  const e = ready(); const a = mk(e, {}); assert.equal(mk(e, { name: 'tools hub', url: 'a.com' }).ok, false);
  assert.equal(call(e, 'brands.save', { id: a.data.id, name: 'TOOLS HUB', url: 'toolshub.com' }).ok, true);
});
t('edit renames the Drive folder and keeps the folder id', () => {
  const e = ready(); const a = mk(e, {});
  const r = call(e, 'brands.save', { id: a.data.id, name: 'Tools Hub Pro', url: 'toolshub.com', status: 'paused' });
  assert.equal(r.data.status, 'paused'); assert.equal(r.data.driveFolderId, a.data.driveFolderId);
  assert.equal(e.folders[a.data.driveFolderId].name, 'Tools Hub Pro');
});
t('editing a missing brand fails cleanly', () => { const e = ready(); assert.equal(call(e, 'brands.save', { id: 'brand_x', name: 'A', url: 'a.com' }).error.code, 'not_found'); });
t('values starting with = are stored as text, not formulas', () => { const e = ready(); mk(e, { name: '=1+1', url: 'a.com' }); assert.equal(call(e, 'brands.list').data[0].name, '=1+1'); });
t('busy lock gives a friendly error', () => { const e = ready(); e.setLock(true); assert.equal(mk(e, {}).error.code, 'busy'); });

// ---------- content ----------
t('scan: brand-folder files belong to the brand; inbox files are NEVER guessed', () => {
  const e = ready(); const a = mk(e, {}); const b = mk(e, { name: 'Study Zone', url: 'study.org' });
  e.addFile(a.data.driveFolderId, 'promo.mp4', 'video/mp4', 1000);
  e.addFile(b.data.driveFolderId, 'tips.png', 'image/png', 50);
  e.addFile(e.props.INBOX_FOLDER_ID, 'mystery.mp4', 'video/mp4', 9);
  const s = call(e, 'content.scan', {}); assert.equal(s.data.added, 3);
  const all = call(e, 'content.list', {}).data;
  const by = (n) => all.find((x) => x.name === n);
  assert.equal(by('promo.mp4').brandId, a.data.id); assert.equal(by('promo.mp4').status, 'new'); assert.equal(by('promo.mp4').kind, 'video');
  assert.equal(by('tips.png').brandId, b.data.id);
  assert.equal(by('mystery.mp4').brandId, 'unassigned'); assert.equal(by('mystery.mp4').status, 'needs_brand');
});
t('scan twice does not duplicate records', () => {
  const e = ready(); const a = mk(e, {}); e.addFile(a.data.driveFolderId, 'x.png', 'image/png', 1);
  call(e, 'content.scan', {}); assert.equal(call(e, 'content.scan', {}).data.added, 0); assert.equal(call(e, 'content.list', {}).data.length, 1);
});
t('list filters by brand (isolation)', () => {
  const e = ready(); const a = mk(e, {}); const b = mk(e, { name: 'Study Zone', url: 'study.org' });
  e.addFile(a.data.driveFolderId, 'a.png', 'image/png', 1); e.addFile(b.data.driveFolderId, 'b.png', 'image/png', 1);
  call(e, 'content.scan', {});
  assert.deepEqual(call(e, 'content.list', { brandId: a.data.id }).data.map((x) => x.name), ['a.png']);
});
t('assign moves the file into the brand folder and updates the record', () => {
  const e = ready(); const a = mk(e, {}); const f = e.addFile(e.props.INBOX_FOLDER_ID, 'm.mp4', 'video/mp4', 1);
  call(e, 'content.scan', {}); const item = call(e, 'content.list', {}).data[0];
  const r = call(e, 'content.assign', { itemId: item.id, brandId: a.data.id });
  assert.equal(r.ok, true); assert.equal(r.data.brandId, a.data.id); assert.equal(r.data.status, 'new'); assert.equal(f.parent, a.data.driveFolderId);
  assert.equal(call(e, 'content.assign', { itemId: item.id, brandId: a.data.id }).error.code, 'invalid', 'cannot reassign an owned file');
});
t('assign to unknown brand or unknown item fails', () => {
  const e = ready(); e.addFile(e.props.INBOX_FOLDER_ID, 'm.mp4', 'video/mp4', 1); call(e, 'content.scan', {});
  const item = call(e, 'content.list', {}).data[0];
  assert.equal(call(e, 'content.assign', { itemId: item.id, brandId: 'nope' }).error.code, 'invalid');
  assert.equal(call(e, 'content.assign', { itemId: 'item_x', brandId: 'nope' }).error.code, 'not_found');
});
t('deleting a brand removes its records but leaves Drive files alone and other brands intact', () => {
  const e = ready(); const a = mk(e, {}); const b = mk(e, { name: 'Study Zone', url: 'study.org' });
  const f = e.addFile(a.data.driveFolderId, 'a.png', 'image/png', 1); e.addFile(b.data.driveFolderId, 'b.png', 'image/png', 1);
  call(e, 'content.scan', {});
  assert.equal(call(e, 'brands.delete', { id: a.data.id }).ok, true);
  assert.deepEqual(call(e, 'brands.list').data.map((x) => x.name), ['Study Zone']);
  assert.deepEqual(call(e, 'content.list', {}).data.map((x) => x.name), ['b.png']);
  assert.ok(e.files[f.id], 'file still exists in Drive');
  assert.equal(call(e, 'brands.delete', { id: a.data.id }).error.code, 'not_found');
});
t('scanTrigger works with no brands and skips when locked', () => {
  const e = ready(); e.addFile(e.props.INBOX_FOLDER_ID, 'm.mp4', 'video/mp4', 1);
  e.setLock(true); e.ctx.scanTrigger(); assert.equal(call(e, 'content.list', {}).data.length, 0);
  e.setLock(false); e.ctx.scanTrigger(); assert.equal(call(e, 'content.list', {}).data.length, 1);
});


// ---------- AI studio ----------
const reply = (o) => ({ code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });
const GOOD = {
  youtube: { title: 'Compress images online in seconds with Tools Hub and keep every detail sharp for the web today', description: 'Learn how to shrink images.\n\nTry it free.', hashtags: ['#ImageTools', 'compress!', 'Web Speed', 'ImageTools'], thumbnailIdea: 'Before and after sizes', scriptOutline: 'Hook, demo, call to action' },
  instagram: { caption: 'Smaller images, same quality.', hashtags: ['compress', 'webperf'], thumbnailIdea: 'Split screen' },
  facebook: { post: 'Need lighter images for your site? Tools Hub can help.', hashtags: ['tools'] },
};
const ai = (opts) => { const e = makeEnv(opts); e.ctx.setup(); e.goodToken(); e.props.GEMINI_API_KEY = 'secret-key'; e.setGemini(() => reply(GOOD)); return e; };
const gen = (e, brandId, extra) => call(e, 'ai.generate', Object.assign({ brandId, topic: 'Image compressor tutorial' }, extra));

t('generate makes one draft per platform from ONE AI call and stays unapproved', () => {
  const e = ai(); const a = mk(e, {}).data;
  const r = gen(e, a.id); assert.equal(r.ok, true); assert.equal(r.data.length, 3);
  assert.equal(e.geminiCalls.length, 1, 'one call for three platforms');
  assert.ok(r.data.every((d) => d.status === 'ready' && d.approval === 'pending' && d.source === 'ai'));
  const yt = r.data.find((d) => d.platform === 'youtube'), ig = r.data.find((d) => d.platform === 'instagram'), fb = r.data.find((d) => d.platform === 'facebook');
  assert.ok(yt.title.length <= 100 && yt.title.length > 0);
  assert.deepEqual(yt.hashtags, ['#ImageTools', '#compress', '#WebSpeed']);
  assert.ok(yt.caption.endsWith('https://toolshub.com') && fb.caption.endsWith('https://toolshub.com'));
  assert.ok(!ig.caption.includes('toolshub.com'));
  assert.notEqual(ig.caption, fb.caption);
  assert.match(yt.notes, /Thumbnail idea: Before and after sizes/);
});
t('API key travels in a header, never in the URL or the prompt', () => {
  const e = ai(); const a = mk(e, {}).data; gen(e, a.id);
  const c = e.geminiCalls[0]; assert.ok(!c.url.includes('secret-key')); assert.equal(c.o.headers['x-goog-api-key'], 'secret-key'); assert.ok(!c.o.payload.includes('secret-key'));
});
t('prompt contains only the chosen brand, never another brand', () => {
  const e = ai(); const a = mk(e, { description: 'Alpha compresses images' }).data; mk(e, { name: 'Study Zone', url: 'study.org', description: 'Zebra flashcards' });
  gen(e, a.id); const p = e.geminiCalls[0].o.payload;
  assert.ok(p.includes('Alpha compresses images') && !p.includes('Zebra') && !p.includes('Study Zone'));
});
t('prompt forbids invented claims and urls', () => { const e = ai(); const a = mk(e, {}).data; gen(e, a.id); const p = e.geminiCalls[0].o.payload; assert.match(p, /Do not invent/); assert.match(p, /Do not include any web address/); });
t('generate needs the key, a topic, an active brand and valid platforms', () => {
  const e = ai(); const a = mk(e, {}).data;
  assert.equal(call(e, 'ai.generate', { brandId: a.id, topic: 'x' }).error.code, 'invalid');
  assert.equal(call(e, 'ai.generate', { brandId: 'nope', topic: 'hello world' }).error.code, 'invalid');
  assert.equal(gen(e, a.id, { platforms: ['tiktok'] }).error.code, 'invalid');
  call(e, 'brands.save', { id: a.id, name: 'Tools Hub', url: 'toolshub.com', status: 'paused' });
  assert.match(gen(e, a.id).error.message, /paused/);
  delete e.props.GEMINI_API_KEY; call(e, 'brands.save', { id: a.id, name: 'Tools Hub', url: 'toolshub.com', status: 'active' });
  assert.equal(gen(e, a.id).error.code, 'not_configured');
  assert.equal(e.geminiCalls.length, 0, 'no AI call without a valid request');
});
t('a file from another brand cannot be attached', () => {
  const e = ai(); const a = mk(e, {}).data; const b = mk(e, { name: 'Study Zone', url: 'study.org' }).data;
  e.addFile(b.driveFolderId, 'b.png', 'image/png', 1); call(e, 'content.scan', {});
  const item = call(e, 'content.list', { brandId: b.id }).data[0];
  assert.equal(gen(e, a.id, { itemId: item.id }).error.code, 'invalid');
  assert.equal(gen(e, b.id, { itemId: item.id }).ok, true); assert.match(e.geminiCalls[0].o.payload, /b\.png/);
});
t('daily limit: calls stop at the limit and requests wait in the queue (no extra AI call)', () => {
  const e = ai({ dailyLimit: 2 }); const a = mk(e, {}).data;
  gen(e, a.id); gen(e, a.id);
  const third = gen(e, a.id);
  assert.equal(third.ok, true); assert.ok(third.data.every((d) => d.status === 'queued'));
  assert.equal(e.geminiCalls.length, 2, 'third request made NO AI call');
  const q = call(e, 'ai.quota').data; assert.equal(q.used, 2); assert.equal(q.remaining, 0); assert.equal(q.available, false);
});
t('Google 429 blocks further calls until reset and keeps the request queued', () => {
  const e = ai(); const a = mk(e, {}).data; e.setGemini(() => ({ code: 429, body: '{}' }));
  const r = gen(e, a.id); assert.ok(r.data.every((d) => d.status === 'queued' && /quota/i.test(d.error)));
  const q = call(e, 'ai.quota').data; assert.equal(q.blocked, true); assert.equal(q.available, false); assert.ok(new Date(q.resetsAt) > new Date());
  const n = e.geminiCalls.length; gen(e, a.id); assert.equal(e.geminiCalls.length, n, 'no more calls while blocked');
});
t('queue resumes automatically after the quota is available again', () => {
  const e = ai(); const a = mk(e, {}).data; e.setGemini(() => ({ code: 429, body: '{}' })); gen(e, a.id);
  delete e.props.AI_BLOCKED_UNTIL; e.setGemini(() => reply(GOOD));
  e.ctx.aiQueueTrigger();
  const list = call(e, 'drafts.list', {}).data; assert.equal(list.length, 3); assert.ok(list.every((d) => d.status === 'ready'));
});
t('queue never exceeds the limit while draining', () => {
  const e = ai({ dailyLimit: 1 }); const a = mk(e, {}).data; gen(e, a.id); gen(e, a.id); gen(e, a.id);
  e.ctx.aiQueueTrigger(); assert.equal(e.geminiCalls.length, 1);
});
t('queue trigger skips when the server is busy', () => {
  const e = ai(); const a = mk(e, {}).data; e.setGemini(() => ({ code: 429, body: '{}' })); gen(e, a.id); delete e.props.AI_BLOCKED_UNTIL; e.setGemini(() => reply(GOOD));
  e.setLock(true); e.ctx.aiQueueTrigger(); assert.equal(e.geminiCalls.length, 1);
});
t('bad key / refused request fails clearly and does not loop', () => {
  const e = ai(); const a = mk(e, {}).data; e.setGemini(() => ({ code: 403, body: '{}' }));
  const r = gen(e, a.id); assert.ok(r.data.every((d) => d.status === 'failed' && /GEMINI_API_KEY/.test(d.error)));
  e.ctx.aiQueueTrigger(); assert.equal(e.geminiCalls.length, 1, 'failed drafts are not retried automatically');
});
t('temporary AI outage keeps the request queued for a later try', () => {
  const e = ai(); const a = mk(e, {}).data; e.setGemini(() => ({ code: 503, body: '{}' }));
  const r = gen(e, a.id); assert.ok(r.data.every((d) => d.status === 'queued'));
});
t('unreadable AI reply marks the drafts failed; retrying one platform leaves the others alone', () => {
  const e = ai(); const a = mk(e, {}).data; e.setGemini(() => ({ code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }) }));
  const r = gen(e, a.id); assert.ok(r.data.every((d) => d.status === 'failed'));
  e.setGemini(() => reply(GOOD)); const again = call(e, 'ai.retry', { id: r.data[0].id });
  assert.equal(again.ok, true); assert.equal(again.data.length, 1); assert.equal(again.data[0].status, 'ready');
  const list = call(e, 'drafts.list', {}).data; assert.equal(list.filter((d) => d.status === 'ready').length, 1); assert.equal(list.filter((d) => d.status === 'failed').length, 2);
});
t('retrying a whole request regenerates all its failed platforms with one AI call', () => {
  const e = ai(); const a = mk(e, {}).data; e.setGemini(() => ({ code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }) }));
  const r = gen(e, a.id); const calls = e.geminiCalls.length; e.setGemini(() => reply(GOOD));
  const again = call(e, 'ai.retry', { requestId: r.data[0].requestId });
  assert.equal(again.data.length, 3); assert.ok(again.data.every((d) => d.status === 'ready')); assert.equal(e.geminiCalls.length, calls + 1);
});
t('incomplete reply for one platform fails only that platform', () => {
  const e = ai(); const a = mk(e, {}).data; e.setGemini(() => reply({ youtube: GOOD.youtube, instagram: GOOD.instagram }));
  const r = gen(e, a.id); const by = (p) => r.data.find((d) => d.platform === p);
  assert.equal(by('youtube').status, 'ready'); assert.equal(by('facebook').status, 'failed');
});
t('retry refuses drafts that are not failed', () => { const e = ai(); const a = mk(e, {}).data; const r = gen(e, a.id); assert.equal(call(e, 'ai.retry', { id: r.data[0].id }).error.code, 'invalid'); });
t('markdown fences around JSON are tolerated', () => {
  const e = ai(); const a = mk(e, {}).data; e.setGemini(() => ({ code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: '```json\n' + JSON.stringify(GOOD) + '\n```' }] } }] }) }));
  assert.ok(gen(e, a.id).data.every((d) => d.status === 'ready'));
});
t('editing a draft validates limits and resets approval to pending', () => {
  const e = ai(); const a = mk(e, {}).data; const r = gen(e, a.id).data; const yt = r.find((d) => d.platform === 'youtube');
  assert.equal(call(e, 'drafts.update', { id: yt.id, title: 'x'.repeat(101), caption: 'ok' }).error.code, 'invalid');
  assert.equal(call(e, 'drafts.update', { id: yt.id, title: 'Fine', caption: '' }).error.code, 'invalid');
  // simulate an approved draft (Phase 5 will set this)
  const row = e.sheets.drafts.rows.findIndex((x) => x[0] === yt.id); e.sheets.drafts.rows[row][11] = 'approved';
  const u = call(e, 'drafts.update', { id: yt.id, title: 'New title', caption: 'New text', hashtags: '#a #b' });
  assert.equal(u.ok, true); assert.equal(u.data.approval, 'pending'); assert.deepEqual(u.data.hashtags, ['#a', '#b']);
});
t('queued drafts cannot be edited', () => { const e = ai({ dailyLimit: 0 }); const a = mk(e, {}).data; const r = gen(e, a.id).data; assert.equal(call(e, 'drafts.update', { id: r[0].id, title: 'x', caption: 'y' }).error.code, 'invalid'); });
t('drafts are listed per brand and removed with their brand', () => {
  const e = ai(); const a = mk(e, {}).data; const b = mk(e, { name: 'Study Zone', url: 'study.org' }).data; gen(e, a.id); gen(e, b.id);
  assert.equal(call(e, 'drafts.list', { brandId: a.id }).data.length, 3); assert.equal(call(e, 'drafts.list', {}).data.length, 6);
  call(e, 'brands.delete', { id: a.id }); assert.deepEqual([...new Set(call(e, 'drafts.list', {}).data.map((d) => d.brandId))], [b.id]);
});
t('single draft can be deleted', () => { const e = ai(); const a = mk(e, {}).data; const r = gen(e, a.id).data; assert.equal(call(e, 'drafts.delete', { id: r[0].id }).ok, true); assert.equal(call(e, 'drafts.list', {}).data.length, 2); assert.equal(call(e, 'drafts.delete', { id: r[0].id }).error.code, 'not_found'); });
t('quota report says whether the key is set and the next reset', () => { const e = ai(); const q = call(e, 'ai.quota').data; assert.equal(q.keyConfigured, true); assert.equal(q.limit, 40); assert.ok(new Date(q.resetsAt) > new Date() && new Date(q.resetsAt) - new Date() <= 25 * 3600000); });
t('nothing in the AI flow can publish', () => { const src = require('fs').readFileSync(require('path').join(__dirname, '../../backend/Code.gs'), 'utf8'); assert.ok(!/googleapis\.com\/(youtube|upload)|graph\.facebook/.test(src)); });

// ---------- approval center ----------
const setA = (e, id, decision, extra) => call(e, 'approvals.set', Object.assign({ id, decision }, extra));
const hourLater = () => new Date(Date.now() + 3600000).toISOString();
const readyDrafts = () => { const e = ai(); const a = mk(e, {}).data; const d = gen(e, a.id).data; return { e, a, d, yt: d.find((x) => x.platform === 'youtube'), ig: d.find((x) => x.platform === 'instagram'), fb: d.find((x) => x.platform === 'facebook') }; };
const rowOf = (e, id) => { const r = e.sheets.drafts.rows.find((x) => x[0] === id); const h = e.sheets.drafts.rows[0]; const o = {}; h.forEach((k, i) => { o[k] = r[i]; }); return o; };

t('new drafts start pending, with no decision, schedule or approval lock', () => {
  const { e, d } = readyDrafts(); assert.ok(d.every((x) => x.approval === 'pending' && !x.decidedAt && !x.scheduledFor));
  d.forEach((x) => assert.equal(rowOf(e, x.id).approved_hash, ''));
});
t('approval is per platform: approving one leaves the others pending', () => {
  const { e, yt, ig, fb } = readyDrafts(); const r = setA(e, yt.id, 'approved');
  assert.equal(r.ok, true); assert.equal(r.data.approval, 'approved'); assert.ok(r.data.decidedAt);
  const list = call(e, 'drafts.list', {}).data; const by = (id) => list.find((x) => x.id === id).approval;
  assert.equal(by(yt.id), 'approved'); assert.equal(by(ig.id), 'pending'); assert.equal(by(fb.id), 'pending');
});
t('approving stores a content lock (hash) of exactly what was approved', () => {
  const { e, yt } = readyDrafts(); setA(e, yt.id, 'approved'); const row = rowOf(e, yt.id);
  assert.ok(row.approved_hash.length > 20); assert.equal(row.approved_hash, e.ctx.contentHash_(row));
  row.caption = 'Tampered text'; assert.notEqual(row.approved_hash, e.ctx.contentHash_(row), 'any change breaks the lock');
});
t('optional publish time is stored; past, invalid and far-future times are refused', () => {
  const { e, yt, ig, fb } = readyDrafts(); const when = hourLater();
  assert.equal(setA(e, yt.id, 'approved', { scheduledFor: when }).data.scheduledFor, when);
  assert.equal(setA(e, ig.id, 'approved', { scheduledFor: new Date(Date.now() - 1000).toISOString() }).error.code, 'invalid');
  assert.equal(setA(e, ig.id, 'approved', { scheduledFor: 'tomorrow-ish' }).error.code, 'invalid');
  assert.equal(setA(e, fb.id, 'approved', { scheduledFor: new Date(Date.now() + 400 * 86400000).toISOString() }).error.code, 'invalid');
  assert.equal(call(e, 'drafts.list', {}).data.find((x) => x.id === ig.id).approval, 'pending', 'a refused approval changes nothing');
});
t('reject keeps a short reason, clears any schedule and lock', () => {
  const { e, yt } = readyDrafts(); setA(e, yt.id, 'approved', { scheduledFor: hourLater() });
  const r = setA(e, yt.id, 'rejected', { note: 'Tone is off' }); assert.equal(r.data.approval, 'rejected'); assert.equal(r.data.reviewNote, 'Tone is off'); assert.equal(r.data.scheduledFor, '');
  assert.equal(rowOf(e, yt.id).approved_hash, '');
});
t('approved posts can be taken back to pending', () => {
  const { e, yt } = readyDrafts(); setA(e, yt.id, 'approved'); const r = setA(e, yt.id, 'pending');
  assert.equal(r.data.approval, 'pending'); assert.equal(r.data.decidedAt, ''); assert.equal(rowOf(e, yt.id).approved_hash, '');
});
t('editing an approved draft removes the approval, schedule and lock', () => {
  const { e, yt } = readyDrafts(); setA(e, yt.id, 'approved', { scheduledFor: hourLater() });
  const u = call(e, 'drafts.update', { id: yt.id, title: 'Changed title', caption: 'Changed text' });
  assert.equal(u.data.approval, 'pending'); assert.equal(u.data.scheduledFor, ''); assert.equal(rowOf(e, yt.id).approved_hash, '');
});
t('only finished drafts can be reviewed (not queued, not failed)', () => {
  const e = ai({ dailyLimit: 0 }); const a = mk(e, {}).data; const q = gen(e, a.id).data[0];
  assert.equal(setA(e, q.id, 'approved').error.code, 'invalid');
  const f = makeEnv(); f.ctx.setup(); f.goodToken(); f.props.GEMINI_API_KEY = 'k'; f.setGemini(() => ({ code: 403, body: '{}' }));
  const b = mk(f, {}).data; const failed = gen(f, b.id).data[0]; assert.equal(failed.status, 'failed'); assert.equal(setA(f, failed.id, 'approved').error.code, 'invalid');
});
t('a paused brand cannot get posts approved (but rejecting still works)', () => {
  const { e, a, yt, ig } = readyDrafts(); call(e, 'brands.save', { id: a.id, name: 'Tools Hub', url: 'toolshub.com', status: 'paused' });
  assert.match(setA(e, yt.id, 'approved').error.message, /paused/); assert.equal(setA(e, ig.id, 'rejected').ok, true);
});
t('a draft that breaks platform limits cannot be approved', () => {
  const { e, yt } = readyDrafts(); const i = e.sheets.drafts.rows.findIndex((x) => x[0] === yt.id); const col = e.sheets.drafts.rows[0].indexOf('title');
  e.sheets.drafts.rows[i][col] = 'x'.repeat(150); assert.match(setA(e, yt.id, 'approved').error.message, /too long/);
  e.sheets.drafts.rows[i][col] = ''; assert.match(setA(e, yt.id, 'approved').error.message, /empty/);
});
t('unknown decision / unknown draft are refused', () => { const { e, yt } = readyDrafts(); assert.equal(setA(e, yt.id, 'publish').error.code, 'invalid'); assert.equal(setA(e, 'draft_x', 'approved').error.code, 'not_found'); });
t('generating, retrying and the queue never create approvals', () => {
  const e = ai({ dailyLimit: 1 }); const a = mk(e, {}).data; gen(e, a.id); gen(e, a.id); e.sheets.quota_usage.rows.splice(1); e.ctx.aiQueueTrigger();
  assert.ok(call(e, 'drafts.list', {}).data.every((x) => x.approval === 'pending'));
  assert.ok(e.sheets.drafts.rows.slice(1).every((r) => r[e.sheets.drafts.rows[0].indexOf('approved_hash')] === ''));
});
t('approving needs a valid sign-in', () => { const { e, yt } = readyDrafts(); const r = e.post({ action: 'approvals.set', payload: { id: yt.id, decision: 'approved' } }); assert.equal(r.error.code, 'auth'); });

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
