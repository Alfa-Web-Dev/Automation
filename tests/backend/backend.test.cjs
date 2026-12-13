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
  assert.deepEqual(e.triggers.map((t) => t.getHandlerFunction()).sort(), ['aiQueueTrigger', 'analyticsTrigger', 'publishTrigger', 'scanTrigger']);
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
t('nothing in the AI flow can publish or approve', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../../backend/Code.gs'), 'utf8');
  ['generateDrafts_', 'runRequest_', 'callGemini_', 'processAiQueue_', 'retryDraft_', 'buildPrompt_'].forEach((fn) => {
    const i = src.indexOf('function ' + fn + '('); const body = src.slice(i, src.indexOf('\nfunction ', i + 10));
    assert.ok(!/graph\.facebook|googleapis\.com\/(youtube|upload)|approval_status\s*=\s*'approved'|publishDue_|processDraft_|CONNECTORS/.test(body), fn + ' must not publish or approve');
  });
});

// ---------- approval center ----------
const setA = (e, id, decision, extra) => call(e, 'approvals.set', Object.assign({ id, decision }, extra));
const hourLater = () => new Date(Date.now() + 3600000).toISOString();
const addVideo = (e, brandId, o = {}) => {
  const f = e.addFile(Object.values(e.folders)[0].id, 'clip.mp4', 'video/mp4', o.size || 3 * 1048576);
  const h = e.sheets.content_items.rows[0]; const now = new Date().toISOString();
  const rec = { id: 'item_' + f.id, brand_id: brandId, drive_file_id: f.id, name: 'clip.mp4', mime_type: o.mime || 'video/mp4', kind: o.kind || 'video', size_bytes: o.size || 3 * 1048576, process_status: 'new', created_at: now, updated_at: now };
  e.sheets.content_items.rows.push(h.map((k) => (rec[k] === undefined ? '' : rec[k]))); return rec;
};
const readyDrafts = () => { const e = ai(); const a = mk(e, {}).data; const d = gen(e, a.id).data; const v = addVideo(e, a.id); const yt0 = d.find((x) => x.platform === 'youtube'); call(e, 'drafts.setMedia', { id: yt0.id, itemId: v.id }); const yt = call(e, 'drafts.list', {}).data.find((x) => x.id === yt0.id); return { e, a, d, yt, ig: d.find((x) => x.platform === 'instagram'), fb: d.find((x) => x.platform === 'facebook'), video: v }; };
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


// ---------- publishing ----------
const PAGE = '123456789', TOKEN = 'EAAB-secret-token-value';
const fbOk = (c) => (String(c.url).includes('?fields=') ? { code: 200, body: { id: PAGE, name: 'Tools Hub Page' } } : { code: 200, body: { id: PAGE + '_555' } });
const posts = (e) => e.fbCalls.filter((c) => c.o.method === 'post');
// A brand with a connected Facebook Page and one approved Facebook draft.
const pubReady = (opts = {}) => {
  const r = readyDrafts(); const { e, a, fb } = r;
  e.setFb(fbOk);
  const acc = call(e, 'accounts.save', { brandId: a.id, platform: 'facebook', externalId: PAGE }).data;
  if (opts.token !== false) e.props[acc.tokenName] = TOKEN;
  if (opts.check !== false) call(e, 'accounts.check', { id: acc.id });
  if (opts.approve !== false) { const x = setA(e, fb.id, 'approved', opts.when ? { scheduledFor: opts.when } : {}); assert.equal(x.ok, true, JSON.stringify(x)); }
  if (opts.on !== false) call(e, 'automation.set', { enabled: true });
  return Object.assign(r, { acc });
};
const dState = (e, id) => call(e, 'drafts.list', {}).data.find((x) => x.id === id);

t('publisher: new routes need a valid sign-in', () => {
  const e = ready();
  ['accounts.list', 'accounts.save', 'automation.get', 'automation.set', 'publish.now', 'notifications.list'].forEach((a) => assert.equal(e.post({ action: a, payload: {} }).error.code, 'auth'));
});
t('publisher: accounts - only supported platforms, valid id, one per brand and platform', () => {
  const { e, a } = readyDrafts();
  assert.match(call(e, 'accounts.save', { brandId: a.id, platform: 'instagram', externalId: PAGE }).error.message, /not available yet/);
  assert.match(call(e, 'accounts.save', { brandId: a.id, platform: 'youtube', externalId: PAGE }).error.message, /channel ID/);
  assert.match(call(e, 'accounts.save', { brandId: a.id, platform: 'facebook', externalId: 'abc' }).error.message, /digits/);
  assert.equal(call(e, 'accounts.save', { brandId: 'nope', platform: 'facebook', externalId: PAGE }).error.code, 'not_found');
  assert.equal(call(e, 'accounts.save', { brandId: a.id, platform: 'facebook', externalId: PAGE }).ok, true);
  assert.match(call(e, 'accounts.save', { brandId: a.id, platform: 'facebook', externalId: '987654321' }).error.message, /already has/);
});
t('publisher: ONE account can never belong to two brands', () => {
  const { e, a } = readyDrafts(); const b = mk(e, { name: 'Other Brand', url: 'other.com' }).data;
  assert.equal(call(e, 'accounts.save', { brandId: a.id, platform: 'facebook', externalId: PAGE }).ok, true);
  const r = call(e, 'accounts.save', { brandId: b.id, platform: 'facebook', externalId: PAGE });
  assert.equal(r.ok, false); assert.match(r.error.message, /different brand/);
});
t('publisher: token is never returned, never stored in the sheet, never in a URL', () => {
  const { e, acc, fb } = pubReady(); e.ctx.publishTrigger();
  const dump = JSON.stringify(call(e, 'accounts.list', {}).data) + JSON.stringify(call(e, 'drafts.list', {}).data) + JSON.stringify(call(e, 'notifications.list', {}).data);
  assert.ok(!dump.includes(TOKEN));
  assert.ok(!JSON.stringify(e.sheets).includes(TOKEN));
  const listed = call(e, 'accounts.list', {}).data[0]; assert.equal(listed.hasToken, true); assert.match(listed.tokenName, /^TOKEN_ACCT_/);
  e.fbCalls.forEach((c) => { assert.ok(!String(c.url).includes(TOKEN)); assert.equal(c.o.headers.Authorization, 'Bearer ' + TOKEN); assert.ok(!JSON.stringify(c.o.payload || {}).includes(TOKEN)); });
});
t('publisher: check connection - missing token, wrong token, good token', () => {
  const { e, a } = readyDrafts(); e.setFb(fbOk);
  const acc = call(e, 'accounts.save', { brandId: a.id, platform: 'facebook', externalId: PAGE }).data;
  let r = call(e, 'accounts.check', { id: acc.id }).data; assert.equal(r.status, 'needs_reconnect'); assert.match(r.lastError, /TOKEN_ACCT_/); assert.equal(e.fbCalls.length, 0);
  e.props[acc.tokenName] = TOKEN; e.setFb(() => ({ code: 400, body: { error: { code: 190, message: 'Invalid OAuth access token ' + TOKEN } } }));
  r = call(e, 'accounts.check', { id: acc.id }).data; assert.equal(r.status, 'needs_reconnect'); assert.ok(!r.lastError.includes(TOKEN), 'token scrubbed from messages');
  e.setFb(fbOk); r = call(e, 'accounts.check', { id: acc.id }).data; assert.equal(r.status, 'connected'); assert.equal(r.displayName, 'Tools Hub Page');
  e.setFb(() => ({ code: 200, body: { id: '555555555', name: 'Someone Else' } }));
  r = call(e, 'accounts.check', { id: acc.id }).data; assert.equal(r.status, 'connected', 'a failed re-check does not disconnect a working account'); assert.match(r.lastError, /different Page/);
});
t('publisher: automation is OFF by default and nothing is posted while off', () => {
  const { e } = pubReady({ on: false }); assert.equal(call(e, 'automation.get', {}).data.enabled, false);
  e.ctx.publishTrigger(); assert.equal(posts(e).length, 0);
  call(e, 'automation.set', { enabled: true }); e.ctx.publishTrigger(); assert.equal(posts(e).length, 1);
  call(e, 'automation.set', { enabled: false }); assert.equal(call(e, 'automation.get', {}).data.enabled, false);
});
t('publisher: an approved post is published ONCE, with the right text, to the right Page, and recorded', () => {
  const { e, fb } = pubReady(); e.ctx.publishTrigger(); e.advance(600000); e.ctx.publishTrigger(); e.ctx.publishTrigger();
  assert.equal(posts(e).length, 1, 'exactly one request');
  const c = posts(e)[0]; assert.match(c.url, new RegExp('/v25\\.0/' + PAGE + '/feed$')); assert.ok(String(c.o.payload.message).startsWith(fb.caption));
  const d = dState(e, fb.id); assert.equal(d.publishStatus, 'published'); assert.equal(d.postUrl, 'https://www.facebook.com/' + PAGE + '_555'); assert.ok(d.publishedAt);
  const log = e.sheets.publish_log.rows.slice(1); assert.equal(log.length, 1); assert.equal(log[0][e.sheets.publish_log.rows[0].indexOf('status')], 'published');
  const n = call(e, 'notifications.list', {}).data; assert.equal(n.items[0].kind, 'published'); assert.equal(n.unread, 1);
  assert.equal(e.mails.length, 1); assert.equal(e.mails[0].to, 'Owner@Example.com'); assert.ok(!e.mails[0].body.includes(TOKEN));
  assert.equal(call(e, 'notifications.read', {}).data.unread, 0);
});
t('publisher: hashtags are appended with #', () => {
  const { e, fb } = pubReady(); e.ctx.publishTrigger(); const m = String(posts(e)[0].o.payload.message);
  if (fb.hashtags.length) assert.ok(fb.hashtags.every((h) => m.includes(h.charAt(0) === '#' ? h : '#' + h)));
});
t('publisher: a future schedule waits, then publishes when the time comes', () => {
  const { e, fb } = pubReady({ when: new Date(Date.now() + 3600000).toISOString() });
  e.ctx.publishTrigger(); assert.equal(posts(e).length, 0); e.advance(1800000); e.ctx.publishTrigger(); assert.equal(posts(e).length, 0);
  e.advance(1900000); e.ctx.publishTrigger(); assert.equal(posts(e).length, 1); assert.equal(dState(e, fb.id).publishStatus, 'published');
});
t('publisher: pending and rejected drafts are never published', () => {
  const { e, yt, ig, fb } = pubReady({ approve: false });
  setA(e, ig.id, 'rejected', { note: 'no' }); e.ctx.publishTrigger(); assert.equal(posts(e).length, 0);
  setA(e, fb.id, 'approved'); setA(e, fb.id, 'pending'); e.ctx.publishTrigger(); assert.equal(posts(e).length, 0);
});
t('publisher: a changed approved draft is blocked, not published', () => {
  const { e, fb } = pubReady(); const i = e.sheets.drafts.rows.findIndex((x) => x[0] === fb.id); const col = e.sheets.drafts.rows[0].indexOf('caption');
  e.sheets.drafts.rows[i][col] = 'Sneaky edit after approval'; e.ctx.publishTrigger();
  assert.equal(posts(e).length, 0); const d = dState(e, fb.id); assert.equal(d.publishStatus, 'blocked'); assert.match(d.publishError, /changed after/);
  assert.equal(call(e, 'publish.now', { id: fb.id }).error.code, 'invalid');
});
t('publisher: editing after approval resets it, so it is not published', () => {
  const { e, fb } = pubReady({ on: false }); call(e, 'drafts.update', { id: fb.id, caption: 'New text', title: '', hashtags: [] });
  call(e, 'automation.set', { enabled: true }); e.ctx.publishTrigger(); assert.equal(posts(e).length, 0); assert.equal(dState(e, fb.id).approval, 'pending');
});
t('publisher: BRAND ISOLATION - brand B never posts through brand A\'s Page', () => {
  const r = pubReady({ approve: false }); const { e } = r; const b = mk(e, { name: 'Other Brand', url: 'other.com' }).data;
  const dB = gen(e, b.id).data.find((x) => x.platform === 'facebook'); assert.ok(dB, 'brand B has a facebook draft');
  assert.equal(setA(e, dB.id, 'approved').ok, true); e.ctx.publishTrigger();
  assert.equal(posts(e).length, 0, 'nothing posted for B'); assert.equal(dState(e, dB.id).publishStatus, 'no_account');
  assert.ok(e.fbCalls.every((c) => !String(c.url).includes('/' + PAGE + '/feed')), 'A\'s Page untouched');
});
t('publisher: a paused brand does not publish', () => {
  const { e, a } = pubReady(); call(e, 'brands.save', { id: a.id, name: a.name, url: a.url, status: 'paused' });
  e.ctx.publishTrigger(); assert.equal(posts(e).length, 0);
});
t('publisher: no account / not connected means it waits, then publishes after connecting', () => {
  const { e, fb, acc } = pubReady({ check: false }); e.ctx.publishTrigger(); assert.equal(posts(e).length, 0); assert.equal(dState(e, fb.id).publishStatus, 'no_account');
  call(e, 'accounts.check', { id: acc.id }); e.ctx.publishTrigger(); assert.equal(posts(e).length, 1); assert.equal(dState(e, fb.id).publishStatus, 'published');
});
t('publisher: Instagram is marked "not available yet", never attempted', () => {
  const { e, ig } = pubReady({ approve: false }); setA(e, ig.id, 'approved'); e.ctx.publishTrigger();
  assert.equal(posts(e).length, 0); assert.equal(dState(e, ig.id).publishStatus, 'unsupported');
});
t('publisher: crash safety - an unfinished attempt is never repeated', () => {
  const { e, fb, acc, a } = pubReady();
  appendLog(e, { draft_id: fb.id, account_id: acc.id, brand_id: a.id, status: 'started' });
  e.ctx.publishTrigger(); assert.equal(posts(e).length, 0); assert.equal(dState(e, fb.id).publishStatus, 'uncertain');
  e.advance(86400000 * 3); e.ctx.publishTrigger(); assert.equal(posts(e).length, 0, 'still not retried days later');
});
t('publisher: a "started" attempt older than 10 minutes becomes uncertain and notifies', () => {
  const { e, fb, acc, a } = pubReady({ on: false }); appendLog(e, { draft_id: fb.id, account_id: acc.id, brand_id: a.id, status: 'started', started_at: new Date().toISOString() });
  call(e, 'automation.set', { enabled: true }); e.advance(11 * 60000); e.ctx.publishTrigger();
  assert.equal(dState(e, fb.id).publishStatus, 'uncertain'); assert.equal(posts(e).length, 0); assert.ok(call(e, 'notifications.list', {}).data.items.some((n) => n.kind === 'attention'));
});
t('publisher: network cut during posting -> uncertain, never retried automatically', () => {
  const { e, fb } = pubReady(); e.setFb((c) => { throw new Error('timeout'); });
  e.ctx.publishTrigger(); assert.equal(dState(e, fb.id).publishStatus, 'uncertain'); assert.equal(posts(e).length, 1);
  e.setFb(fbOk); e.advance(3600000); e.ctx.publishTrigger(); e.ctx.publishTrigger(); assert.equal(posts(e).length, 1, 'no second post');
  assert.equal(call(e, 'publish.now', { id: fb.id }).error.code, 'invalid');
});
t('publisher: server error (5xx) or reply without a post id -> uncertain', () => {
  let r = pubReady(); r.e.setFb((c) => ({ code: 503, body: 'oops' })); r.e.ctx.publishTrigger(); assert.equal(dState(r.e, r.fb.id).publishStatus, 'uncertain');
  r = pubReady(); r.e.setFb((c) => ({ code: 200, body: {} })); r.e.ctx.publishTrigger(); assert.equal(dState(r.e, r.fb.id).publishStatus, 'uncertain');
});
t('publisher: resolving an uncertain post - "it was posted" never posts again', () => {
  const { e, fb } = pubReady(); e.setFb(() => { throw new Error('x'); }); e.ctx.publishTrigger(); e.setFb(fbOk);
  const r = call(e, 'publish.resolve', { id: fb.id, outcome: 'posted' }); assert.equal(r.data.publishStatus, 'published'); e.ctx.publishTrigger(); assert.equal(posts(e).length, 1);
});
t('publisher: resolving an uncertain post - "it was not posted" lets it go out once', () => {
  const { e, fb } = pubReady(); e.setFb(() => { throw new Error('x'); }); e.ctx.publishTrigger(); e.setFb(fbOk);
  assert.equal(call(e, 'publish.resolve', { id: fb.id, outcome: 'maybe' }).error.code, 'invalid');
  call(e, 'publish.resolve', { id: fb.id, outcome: 'not_posted' }); e.ctx.publishTrigger(); e.ctx.publishTrigger();
  assert.equal(posts(e).length, 2); assert.equal(dState(e, fb.id).publishStatus, 'published');
  assert.equal(call(e, 'publish.resolve', { id: fb.id, outcome: 'posted' }).error.code, 'invalid');
});
t('publisher: rate limit -> retried later with a wait, at most 3 tries, then failed', () => {
  const { e, fb } = pubReady(); e.setFb(() => ({ code: 400, body: { error: { code: 4, message: 'Too many calls' } } }));
  e.ctx.publishTrigger(); let d = dState(e, fb.id); assert.equal(d.publishStatus, 'retry'); assert.ok(d.nextAttemptAt);
  e.ctx.publishTrigger(); assert.equal(posts(e).length, 1, 'waits for next_attempt_at');
  e.advance(16 * 60000); e.ctx.publishTrigger(); assert.equal(posts(e).length, 2);
  e.advance(31 * 60000); e.ctx.publishTrigger(); assert.equal(posts(e).length, 3); d = dState(e, fb.id); assert.equal(d.publishStatus, 'failed');
  e.advance(86400000); e.ctx.publishTrigger(); assert.equal(posts(e).length, 3, 'no more automatic tries');
  e.setFb(fbOk); assert.equal(call(e, 'publish.now', { id: fb.id }).data.publishStatus, 'published'); assert.equal(posts(e).length, 4);
});
t('publisher: expired token -> failed, account needs reconnecting, owner notified, no retry', () => {
  const { e, fb, acc } = pubReady(); e.setFb(() => ({ code: 400, body: { error: { code: 190, message: 'Session expired' } } }));
  e.ctx.publishTrigger(); e.advance(3600000); e.ctx.publishTrigger(); assert.equal(posts(e).length, 1);
  assert.equal(dState(e, fb.id).publishStatus, 'failed'); assert.equal(call(e, 'accounts.list', {}).data[0].status, 'needs_reconnect');
  assert.ok(call(e, 'notifications.list', {}).data.items.some((n) => n.kind === 'failed'));
});
t('publisher: permission error -> failed with Facebook\'s reason, no retry', () => {
  const { e, fb } = pubReady(); e.setFb(() => ({ code: 403, body: { error: { code: 200, message: 'Permissions error' } } }));
  e.ctx.publishTrigger(); e.ctx.publishTrigger(); assert.equal(posts(e).length, 1); const d = dState(e, fb.id); assert.equal(d.publishStatus, 'failed'); assert.equal(d.publishError, 'Permissions error');
});
t('publisher: more than a day late -> "missed", not published automatically; Publish now still works', () => {
  const { e, fb } = pubReady({ on: false }); e.advance(2 * 86400000); call(e, 'automation.set', { enabled: true });
  e.ctx.publishTrigger(); assert.equal(posts(e).length, 0); assert.equal(dState(e, fb.id).publishStatus, 'missed');
  assert.equal(call(e, 'publish.now', { id: fb.id }).data.publishStatus, 'published'); assert.equal(posts(e).length, 1);
});
t('publisher: Publish now needs an approved post and respects the safety checks', () => {
  const { e, fb, ig } = pubReady({ on: false, when: new Date(Date.now() + 86400000).toISOString() });
  assert.equal(call(e, 'publish.now', { id: ig.id }).error.code, 'invalid');
  assert.equal(call(e, 'publish.now', { id: fb.id }).data.publishStatus, 'published'); assert.equal(posts(e).length, 1, 'works even while automation is off and before the schedule');
  assert.equal(call(e, 'publish.now', { id: fb.id }).error.code, 'invalid'); assert.equal(posts(e).length, 1);
});
t('publisher: a published post cannot be edited, un-approved, re-approved or double-published', () => {
  const { e, fb } = pubReady(); e.ctx.publishTrigger();
  assert.equal(call(e, 'drafts.update', { id: fb.id, caption: 'x', title: '', hashtags: [] }).error.code, 'invalid');
  assert.equal(setA(e, fb.id, 'pending').error.code, 'invalid'); assert.equal(setA(e, fb.id, 'approved').error.code, 'invalid');
  e.ctx.publishTrigger(); assert.equal(posts(e).length, 1);
});
t('publisher: if the log says published but the draft row was not updated, it is repaired, not re-posted', () => {
  const { e, fb, acc, a } = pubReady(); appendLog(e, { draft_id: fb.id, account_id: acc.id, brand_id: a.id, status: 'published', post_url: 'https://www.facebook.com/9_9', finished_at: new Date().toISOString() });
  e.ctx.publishTrigger(); assert.equal(posts(e).length, 0); assert.equal(dState(e, fb.id).publishStatus, 'published');
});
t('publisher: a failing email does not break publishing', () => {
  const { e, fb } = pubReady(); e.ctx.MailApp.sendEmail = () => { throw new Error('mail down'); };
  e.ctx.publishTrigger(); assert.equal(dState(e, fb.id).publishStatus, 'published');
});
t('publisher: busy lock skips the run quietly', () => {
  const { e } = pubReady(); e.setLock(true); e.ctx.publishTrigger(); assert.equal(posts(e).length, 0);
});
t('publisher: deleting an account removes its token; deleting a brand removes its accounts and tokens', () => {
  const { e, a, acc } = pubReady({ approve: false }); assert.ok(e.props[acc.tokenName]);
  call(e, 'brands.delete', { id: a.id }); assert.equal(e.props[acc.tokenName], undefined); assert.equal(call(e, 'accounts.list', {}).data.length, 0);
  const r2 = pubReady({ approve: false }); call(r2.e, 'accounts.delete', { id: r2.acc.id }); assert.equal(r2.e.props[r2.acc.tokenName], undefined);
});
t('publisher: never more than the per-run limit in one run', () => {
  const { e, fb, a } = pubReady({ approve: false });
  for (let i = 0; i < 11; i++) { const r = mkApprovedFb(e, a.id, i); }
  e.ctx.publishTrigger(); assert.equal(posts(e).length, 8); e.ctx.publishTrigger(); assert.equal(posts(e).length, 11);
});

function appendLog(e, o) {
  const h = e.sheets.publish_log.rows[0]; const row = h.map((k) => (o[k] !== undefined ? o[k] : k === 'id' ? 'log_t' + Math.random() : k === 'started_at' ? new Date().toISOString() : ''));
  e.sheets.publish_log.rows.push(row);
}
function mkApprovedFb(e, brandId, i) {
  const h = e.sheets.drafts.rows[0]; const id = 'draft_bulk' + i; const now = new Date().toISOString();
  const o = { id, request_id: 'req_bulk', brand_id: brandId, topic: 't', platform: 'facebook', title: '', caption: 'Bulk post ' + i, hashtags: '', status: 'ready', approval_status: 'approved', created_at: now, updated_at: now, decided_at: now };
  o.approved_hash = e.ctx.contentHash_(o);
  e.sheets.drafts.rows.push(h.map((k) => (o[k] === undefined ? '' : o[k])));
}



// ---------- YouTube ----------
const CHANNEL = 'UC' + 'a'.repeat(22), RTOKEN = '1//refresh-token-secret', CSECRET = 'client-secret-value';
const ytReady = (opts = {}) => {
  const r = readyDrafts(); const { e, a, yt } = r;
  e.props.YT_CLIENT_ID = 'yt-client'; e.props.YT_CLIENT_SECRET = CSECRET;
  const acc = call(e, 'accounts.save', { brandId: a.id, platform: 'youtube', externalId: CHANNEL }).data;
  e.props[acc.tokenName] = RTOKEN;
  if (opts.check !== false) call(e, 'accounts.check', { id: acc.id });
  if (opts.approve !== false) { const x = setA(e, yt.id, 'approved'); assert.equal(x.ok, true, JSON.stringify(x)); }
  call(e, 'automation.set', { enabled: true });
  return Object.assign(r, { acc });
};
const puts = (e) => e.extCalls.filter((c) => c.o.method === 'put');
const sessions = (e) => e.extCalls.filter((c) => String(c.url).includes('upload/youtube/v3/videos'));

t('youtube: a video post cannot be approved without a valid video of its own brand', () => {
  const { e, a, d, video } = readyDrafts(); const yt = d.find((x) => x.platform === 'youtube');
  const fresh = call(e, 'ai.generate', { brandId: a.id, topic: 'Another' }).data.find((x) => x.platform === 'youtube');
  assert.match(setA(e, fresh.id, 'approved').error.message, /Choose a video/);
  const b = mk(e, { name: 'Other', url: 'other.com' }).data; const foreign = addVideo(e, b.id);
  assert.match(call(e, 'drafts.setMedia', { id: fresh.id, itemId: foreign.id }).error.message, /different brand/);
  const img = addVideo(e, a.id, { kind: 'image', mime: 'image/png' }); assert.match(call(e, 'drafts.setMedia', { id: fresh.id, itemId: img.id }).error.message, /video file/);
  const big = addVideo(e, a.id, { size: 101 * 1048576 }); assert.match(call(e, 'drafts.setMedia', { id: fresh.id, itemId: big.id }).error.message, /larger than/);
  assert.equal(call(e, 'drafts.setMedia', { id: fresh.id, itemId: 'nope' }).error.code, 'not_found');
  assert.equal(call(e, 'drafts.setMedia', { id: yt.id, itemId: video.id }).ok, true);
});
t('youtube: media can only be set on platforms that use it, and resets approval', () => {
  const { e, fb, yt, video } = readyDrafts(); assert.match(call(e, 'drafts.setMedia', { id: fb.id, itemId: video.id }).error.message, /does not use/);
  setA(e, yt.id, 'approved'); const v2 = addVideo(e, readyBrand(e)); const r = call(e, 'drafts.setMedia', { id: yt.id, itemId: v2.id });
  assert.equal(r.data.approval, 'pending'); assert.equal(rowOf(e, yt.id).approved_hash, '');
});
function readyBrand(e) { return call(e, 'brands.list', {}).data[0].id; }
t('youtube: swapping the video after approval is caught (the file is part of the approval lock)', () => {
  const { e, yt, a } = ytReady(); const v2 = addVideo(e, a.id); const i = e.sheets.drafts.rows.findIndex((x) => x[0] === yt.id); e.sheets.drafts.rows[i][e.sheets.drafts.rows[0].indexOf('item_id')] = v2.id;
  e.ctx.publishTrigger(); assert.equal(sessions(e).length, 0); assert.equal(dState(e, yt.id).publishStatus, 'blocked');
});
t('youtube: check connection verifies the channel; wrong channel or missing secrets are reported', () => {
  const r = readyDrafts(); const { e, a } = r;
  const acc = call(e, 'accounts.save', { brandId: a.id, platform: 'youtube', externalId: CHANNEL }).data;
  let x = call(e, 'accounts.check', { id: acc.id }).data; assert.equal(x.status, 'needs_reconnect'); assert.match(x.lastError, /YT_CLIENT_ID/);
  e.props.YT_CLIENT_ID = 'c'; e.props.YT_CLIENT_SECRET = CSECRET; x = call(e, 'accounts.check', { id: acc.id }).data; assert.match(x.lastError, /TOKEN_ACCT_/);
  e.props[acc.tokenName] = RTOKEN; x = call(e, 'accounts.check', { id: acc.id }).data; assert.equal(x.status, 'connected'); assert.equal(x.displayName, 'Tools Hub Channel');
  e.setExt((c) => (String(c.url).includes('/youtube/v3/channels') ? { code: 200, body: { items: [{ id: 'UC' + 'b'.repeat(22), snippet: { title: 'x' } }] } } : { code: 200, body: { access_token: 't' } }));
  x = call(e, 'accounts.check', { id: acc.id }).data; assert.match(x.lastError, /does not own the channel/);
});
t('youtube: approved video is uploaded once, from the brand\'s own Drive file, with the approved text', () => {
  const { e, yt } = ytReady(); e.ctx.publishTrigger(); e.ctx.publishTrigger();
  assert.equal(sessions(e).length, 1); const start = sessions(e)[0]; const meta = JSON.parse(start.o.payload);
  assert.equal(meta.snippet.title, yt.title); assert.ok(meta.snippet.description.includes(yt.caption)); assert.equal(meta.status.privacyStatus, 'public'); assert.equal(meta.status.selfDeclaredMadeForKids, false);
  assert.equal(start.o.headers['X-Upload-Content-Length'], String(3 * 1048576)); assert.equal(start.o.headers.Authorization, 'Bearer ya29.fake');
  const d = dState(e, yt.id); assert.equal(d.publishStatus, 'published'); assert.equal(d.postUrl, 'https://www.youtube.com/watch?v=vid_abc');
  assert.equal(puts(e).length, 1); assert.equal(puts(e)[0].o.headers['Content-Range'], 'bytes 0-' + (3 * 1048576 - 1) + '/' + 3 * 1048576);
  assert.equal(e.extCalls.find((c) => String(c.url).includes('/drive/v3/files/')).o.headers.Authorization, 'Bearer drive-oauth-token');
});
t('youtube: secrets never reach the sheet, the app, notifications or URLs', () => {
  const { e, yt } = ytReady(); e.ctx.publishTrigger();
  const dump = JSON.stringify(e.sheets) + JSON.stringify(call(e, 'accounts.list', {}).data) + JSON.stringify(call(e, 'drafts.list', {}).data) + JSON.stringify(call(e, 'notifications.list', {}).data) + JSON.stringify(e.mails);
  [RTOKEN, CSECRET, 'ya29.fake'].forEach((x) => assert.ok(!dump.includes(x), x));
  e.extCalls.forEach((c) => [RTOKEN, CSECRET, 'ya29.fake'].forEach((x) => assert.ok(!String(c.url).includes(x))));
});
t('youtube: a big video is sent in 8 MB chunks, contiguous, finishing with the last one', () => {
  const { e, a, yt } = ytReady({ approve: false }); const v = addVideo(e, a.id, { size: 20 * 1048576 }); call(e, 'drafts.setMedia', { id: yt.id, itemId: v.id }); setA(e, yt.id, 'approved');
  e.ctx.publishTrigger(); const ranges = puts(e).map((c) => c.o.headers['Content-Range']); const T = 20 * 1048576, C = 8 * 1048576;
  assert.deepEqual(ranges, ['bytes 0-' + (C - 1) + '/' + T, 'bytes ' + C + '-' + (2 * C - 1) + '/' + T, 'bytes ' + 2 * C + '-' + (T - 1) + '/' + T]);
  assert.equal(dState(e, yt.id).publishStatus, 'published');
});
t('youtube: failing before the LAST chunk is safe to retry (no video can exist yet)', () => {
  const { e, a, yt } = ytReady({ approve: false }); const v = addVideo(e, a.id, { size: 20 * 1048576 }); call(e, 'drafts.setMedia', { id: yt.id, itemId: v.id }); setA(e, yt.id, 'approved');
  let n = 0; const base = e.extCalls; e.setExt((c) => { const u = String(c.url); if (c.o.method === 'put' && ++n === 2) throw new Error('dropped'); return e.defaultExt(c); });
  e.ctx.publishTrigger(); let d = dState(e, yt.id); assert.equal(d.publishStatus, 'retry'); assert.equal(e.sheets.publish_log.rows[1][5], 'failed');
  e.setExt(null); e.advance(16 * 60000); e.ctx.publishTrigger(); assert.equal(dState(e, yt.id).publishStatus, 'published'); assert.equal(sessions(e).length, 2);
});
t('youtube: an unclear result on the LAST chunk becomes "uncertain" and is never repeated', () => {
  const { e, yt } = ytReady(); e.setExt((c) => { if (c.o.method === 'put') throw new Error('dropped'); return e.defaultExt(c); });
  e.ctx.publishTrigger(); assert.equal(dState(e, yt.id).publishStatus, 'uncertain'); e.setExt(null); e.advance(86400000); e.ctx.publishTrigger(); e.ctx.publishTrigger();
  assert.equal(sessions(e).length, 1, 'no second upload');
  let r = ytReady(); r.e.setExt((c) => (c.o.method === 'put' ? { code: 503, body: 'x' } : r.e.defaultExt(c))); r.e.ctx.publishTrigger(); assert.equal(dState(r.e, r.yt.id).publishStatus, 'uncertain');
});
t('youtube: daily upload limit -> retried later; bad refresh token -> failed + needs reconnecting', () => {
  let r = ytReady(); r.e.setExt((c) => (String(c.url).includes('upload/youtube') ? { code: 403, body: { error: { message: 'limit', errors: [{ reason: 'uploadLimitExceeded' }] } } } : r.e.defaultExt(c)));
  r.e.ctx.publishTrigger(); const d = dState(r.e, r.yt.id); assert.equal(d.publishStatus, 'retry'); assert.ok(d.nextAttemptAt);
  r = ytReady(); r.e.setExt((c) => (String(c.url).includes('oauth2') ? { code: 400, body: { error: 'invalid_grant' } } : r.e.defaultExt(c)));
  r.e.ctx.publishTrigger(); assert.equal(dState(r.e, r.yt.id).publishStatus, 'failed'); assert.match(dState(r.e, r.yt.id).publishError, /invalid_grant/); assert.equal(call(r.e, 'accounts.list', {}).data[0].status, 'needs_reconnect'); assert.equal(sessions(r.e).length, 0);
});
t('youtube: a video deleted from Drive fails clearly without uploading', () => {
  const { e, yt, video } = ytReady(); delete e.files[video.drive_file_id]; e.ctx.publishTrigger();
  assert.equal(sessions(e).length, 0); assert.match(dState(e, yt.id).publishError, /Google Drive/); assert.equal(dState(e, yt.id).publishStatus, 'failed');
});
t('youtube: only one video upload per run; the next one goes in the next run', () => {
  const { e, a, yt } = ytReady(); const v = addVideo(e, a.id);
  const h = e.sheets.drafts.rows[0]; const now = new Date().toISOString(); const o = { id: 'draft_y2', request_id: 'req_y2', brand_id: a.id, item_id: v.id, topic: 't', platform: 'youtube', title: 'Second video', caption: 'Second caption text', hashtags: '', status: 'ready', approval_status: 'approved', created_at: now, updated_at: now, decided_at: now };
  o.approved_hash = e.ctx.contentHash_(o); e.sheets.drafts.rows.push(h.map((k) => (o[k] === undefined ? '' : o[k])));
  e.ctx.publishTrigger(); assert.equal(sessions(e).length, 1); e.ctx.publishTrigger(); assert.equal(sessions(e).length, 2);
});
t('youtube: its own brand\'s channel is used; another brand without a channel never borrows it', () => {
  const { e, a } = ytReady(); const b = mk(e, { name: 'Other', url: 'other.com' }).data; const v = addVideo(e, b.id);
  const h = e.sheets.drafts.rows[0]; const now = new Date().toISOString(); const o = { id: 'draft_b', request_id: 'req_b', brand_id: b.id, item_id: v.id, topic: 't', platform: 'youtube', title: 'B video', caption: 'B caption text', hashtags: '', status: 'ready', approval_status: 'approved', created_at: now, updated_at: now, decided_at: now };
  o.approved_hash = e.ctx.contentHash_(o); e.sheets.drafts.rows.push(h.map((k) => (o[k] === undefined ? '' : o[k])));
  e.ctx.publishTrigger(); e.ctx.publishTrigger(); assert.equal(dState(e, 'draft_b').publishStatus, 'no_account'); assert.equal(sessions(e).length, 1);
});



// ---------- automatic draft preparation ----------
const adReady = (opts = {}) => {
  const e = ai(opts.env); const a = mk(e, {}).data; e.setFb(fbOk);
  if (opts.account !== false) { const acc = call(e, 'accounts.save', { brandId: a.id, platform: 'facebook', externalId: PAGE }).data; e.props[acc.tokenName] = TOKEN; call(e, 'accounts.check', { id: acc.id }); }
  if (opts.on !== false) call(e, 'autodraft.set', { enabled: true });
  return { e, a };
};
const itemRow = (e, id) => { const h = e.sheets.content_items.rows[0]; const r = e.sheets.content_items.rows.find((x) => x[0] === id); const o = {}; h.forEach((k, i) => { o[k] = r[i]; }); return o; };
const allDrafts = (e) => call(e, 'drafts.list', {}).data;

t('autodraft: OFF by default - new files are left alone and no AI call is made', () => {
  const { e, a } = adReady({ on: false }); addVideo(e, a.id); assert.equal(call(e, 'automation.get', {}).data.autoDraft, false);
  e.ctx.aiQueueTrigger(); assert.equal(allDrafts(e).length, 0); assert.equal(e.geminiCalls.length, 0);
});
t('autodraft: a new brand file gets drafts for the brand\'s connected platforms, all PENDING, once', () => {
  const { e, a } = adReady(); const v = addVideo(e, a.id); e.sheets.content_items.rows[1][e.sheets.content_items.rows[0].indexOf('name')] = 'my_launch-video.mp4';
  e.ctx.aiQueueTrigger(); e.ctx.aiQueueTrigger(); e.ctx.aiQueueTrigger();
  const d = allDrafts(e); assert.deepEqual(d.map((x) => x.platform), ['facebook']); assert.equal(d[0].approval, 'pending'); assert.equal(d[0].itemId, v.id); assert.equal(d[0].topic, 'New content: my launch video');
  assert.equal(d[0].status, 'ready'); assert.equal(itemRow(e, v.id).process_status, 'drafted'); assert.equal(e.geminiCalls.length, 1, 'one AI call');
  assert.ok(call(e, 'notifications.list', {}).data.items.some((n) => n.kind === 'drafts'));
  assert.ok(e.sheets.drafts.rows.slice(1).every((r) => r[e.sheets.drafts.rows[0].indexOf('approved_hash')] === ''));
});
t('autodraft: nothing connected -> no AI quota is spent and the file waits', () => {
  const { e, a } = adReady({ account: false }); const v = addVideo(e, a.id); e.ctx.aiQueueTrigger();
  assert.equal(e.geminiCalls.length, 0); assert.equal(itemRow(e, v.id).process_status, 'new');
});
t('autodraft: YouTube drafts only for video files; the video is attached already', () => {
  const { e, a } = adReady(); e.props.YT_CLIENT_ID = 'c'; e.props.YT_CLIENT_SECRET = 's';
  const acc = call(e, 'accounts.save', { brandId: a.id, platform: 'youtube', externalId: CHANNEL }).data; e.props[acc.tokenName] = RTOKEN; call(e, 'accounts.check', { id: acc.id });
  const img = addVideo(e, a.id, { kind: 'image', mime: 'image/png' }); e.ctx.aiQueueTrigger();
  assert.deepEqual(allDrafts(e).map((x) => x.platform), ['facebook']);
  const vid = addVideo(e, a.id); e.ctx.aiQueueTrigger(); const yt = allDrafts(e).find((x) => x.platform === 'youtube'); assert.ok(yt); assert.equal(yt.itemId, vid.id);
});
t('autodraft: Inbox files, paused brands and "other" files are never processed', () => {
  const { e, a } = adReady(); addVideo(e, 'unassigned'); addVideo(e, a.id, { kind: 'other', mime: 'application/zip' });
  e.ctx.aiQueueTrigger(); assert.equal(allDrafts(e).length, 0);
  addVideo(e, a.id); call(e, 'brands.save', { id: a.id, name: a.name, url: a.url, status: 'paused' }); e.ctx.aiQueueTrigger(); assert.equal(allDrafts(e).length, 0);
});
t('autodraft: respects the free AI quota and the per-run limit', () => {
  const { e, a } = adReady({ env: { dailyLimit: 1 } }); addVideo(e, a.id); addVideo(e, a.id); e.ctx.aiQueueTrigger();
  assert.equal(e.geminiCalls.length, 1, 'stops at the daily limit'); assert.equal(allDrafts(e).length, 1);
  const r = adReady(); for (let i = 0; i < 5; i++) addVideo(r.e, r.a.id); r.e.ctx.aiQueueTrigger(); assert.equal(r.e.geminiCalls.length, 2, 'two files per run');
});
t('autodraft: without a Gemini key nothing happens; a failing AI call puts the file back', () => {
  let r = adReady(); delete r.e.props.GEMINI_API_KEY; addVideo(r.e, r.a.id); r.e.ctx.aiQueueTrigger(); assert.equal(allDrafts(r.e).length, 0);
  r = adReady(); const v = addVideo(r.e, r.a.id); r.e.setGemini(() => ({ code: 400, body: '{}' })); r.e.ctx.aiQueueTrigger();
  assert.ok(allDrafts(r.e).every((x) => x.status !== 'ready' && x.approval === 'pending'));
});
t('autodraft: needs sign-in and can be switched off again', () => {
  const { e } = adReady(); assert.equal(e.post({ action: 'autodraft.set', payload: { enabled: false } }).error.code, 'auth');
  assert.equal(call(e, 'autodraft.set', { enabled: false }).data.autoDraft, false);
});
t('autodraft: the code path can never approve or publish', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../../backend/Code.gs'), 'utf8'); const i = src.indexOf('function autoDraft_('); const body = src.slice(i, src.indexOf('\n}\n', i));
  assert.ok(!/approval_status\s*=\s*'approved'|approved_hash\s*=|publishDue_|processDraft_|UrlFetchApp/.test(body));
});



// ---------- analytics ----------
const fbStats = (c) => (String(c.url).includes('reactions') ? { code: 200, body: { reactions: { summary: { total_count: 7 } }, comments: { summary: { total_count: 2 } }, shares: { count: 1 } } } : fbOk(c));
const metricRows = (e) => e.sheets.metrics.rows.slice(1);
const getA = (e, p = {}) => call(e, 'analytics.get', p).data;

t('analytics: needs sign-in; nothing is fetched for posts that are not published', () => {
  const { e } = pubReady({ on: false }); assert.equal(e.post({ action: 'analytics.get', payload: {} }).error.code, 'auth');
  e.ctx.analyticsTrigger(); assert.equal(e.fbCalls.filter((c) => String(c.url).includes('reactions')).length, 0); assert.equal(getA(e).posts.length, 0);
});
t('analytics: Facebook numbers are stored; a number the platform does not give stays "unavailable" (null), never 0', () => {
  const { e, fb } = pubReady(); e.ctx.publishTrigger(); e.setFb(fbStats); e.ctx.analyticsTrigger();
  const a = getA(e); assert.equal(a.posts.length, 1); const p = a.posts[0];
  assert.equal(p.likes, 7); assert.equal(p.comments, 2); assert.equal(p.shares, 1); assert.strictEqual(p.views, null);
  assert.equal(a.totals.likes, 7); assert.strictEqual(a.totals.views, null); assert.equal(a.totals.posts, 1);
  assert.ok(e.fbCalls.at(-1).o.headers.Authorization.startsWith('Bearer ') && !String(e.fbCalls.at(-1).url).includes(TOKEN));
});
t('analytics: not refetched within 5 hours; refetched later; "refresh" respects a 1-minute gap', () => {
  const { e } = pubReady(); e.ctx.publishTrigger(); e.setFb(fbStats); e.ctx.analyticsTrigger(); const n = () => e.fbCalls.filter((c) => String(c.url).includes('reactions')).length;
  e.ctx.analyticsTrigger(); assert.equal(n(), 1); e.advance(6 * 3600000); e.ctx.analyticsTrigger(); assert.equal(n(), 2);
  call(e, 'analytics.refresh', {}); assert.equal(n(), 2, 'too soon'); e.advance(2 * 60000); call(e, 'analytics.refresh', {}); assert.equal(n(), 3);
});
t('analytics: a failed fetch keeps the old numbers and records the reason', () => {
  const { e } = pubReady(); e.ctx.publishTrigger(); e.setFb(fbStats); e.ctx.analyticsTrigger(); e.advance(6 * 3600000);
  e.setFb(() => ({ code: 400, body: { error: { code: 190, message: 'expired ' + TOKEN } } })); e.ctx.analyticsTrigger();
  const p = getA(e).posts[0]; assert.equal(p.likes, 7); assert.match(p.error, /expired/); assert.ok(!p.error.includes(TOKEN));
});
t('analytics: YouTube statistics (hidden like counts stay unavailable)', () => {
  const { e, yt } = ytReady(); e.ctx.publishTrigger();
  e.setExt((c) => (String(c.url).includes('part=statistics') ? { code: 200, body: { items: [{ statistics: { viewCount: '120', commentCount: '3' } }] } } : e.defaultExt(c)));
  e.ctx.analyticsTrigger(); const p = getA(e).posts.find((x) => x.platform === 'youtube'); assert.equal(p.views, 120); assert.equal(p.comments, 3); assert.strictEqual(p.likes, null); assert.strictEqual(p.shares, null);
  assert.ok(e.extCalls.some((c) => String(c.url).includes('id=vid_abc')));
});
t('analytics: posts marked published by hand, and posts older than 30 days, are skipped', () => {
  const { e, fb } = pubReady(); e.setFb(() => { throw new Error('x'); }); e.ctx.publishTrigger(); e.setFb(fbStats);
  call(e, 'publish.resolve', { id: fb.id, outcome: 'posted' }); e.ctx.analyticsTrigger(); assert.equal(metricRows(e).length, 0);
  const r = pubReady(); r.e.ctx.publishTrigger(); r.e.advance(31 * 86400000); r.e.setFb(fbStats); r.e.ctx.analyticsTrigger(); assert.equal(metricRows(r.e).length, 0);
});
t('analytics: per-brand filter shows only that brand', () => {
  const { e, a } = pubReady(); e.ctx.publishTrigger(); const b = mk(e, { name: 'Other', url: 'other.com' }).data;
  assert.equal(getA(e, { brandId: a.id }).posts.length, 1); assert.equal(getA(e, { brandId: b.id }).posts.length, 0); assert.equal(getA(e, { brandId: 'all' }).posts.length, 1);
});


console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
