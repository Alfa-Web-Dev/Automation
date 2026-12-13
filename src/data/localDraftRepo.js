// Local mode: drafts saved on this device. Drafts here come from templates, not AI.
import { templateDrafts } from './templates.js';
import { checkDraftEdit, parseHashtags, PLATFORMS } from './platforms.js';
import { checkSchedule, draftProblem } from './approvalRules.js';

const KEY = 'brandpilot.drafts.v1';

function read() {
  try {
    const arr = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    throw new Error('Could not save. Browser storage may be full or blocked.');
  }
}

const uid = (p) => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export async function listDrafts(brandId) {
  return read()
    .filter((d) => !brandId || brandId === 'all' || d.brandId === brandId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function generateDrafts({ brand, topic, platforms }) {
  if (brand.status === 'paused') throw new Error('This brand is paused. Set it to active to prepare content.');
  if (topic.trim().length < 3) throw new Error('Describe what the post is about (at least a few words).');
  if (!platforms.length) throw new Error('Choose at least one platform.');
  const now = new Date().toISOString();
  const requestId = uid('req');
  const made = templateDrafts({ brand, topic: topic.trim(), platforms }).map((d) => ({
    id: uid('draft'), requestId, brandId: brand.id, itemId: '', topic: topic.trim(), ...d,
    status: 'ready', approval: 'pending', decidedAt: '', reviewNote: '', scheduledFor: '', source: 'template', error: '', createdAt: now, updatedAt: now,
  }));
  write([...read(), ...made]);
  return made;
}

export async function updateDraft(id, v) {
  const all = read();
  const d = all.find((x) => x.id === id);
  if (!d) throw new Error('That draft no longer exists.');
  const problem = checkDraftEdit(d.platform, v);
  if (problem) throw new Error(problem);
  Object.assign(d, {
    title: PLATFORMS[d.platform].title ? v.title.trim() : '',
    caption: v.caption.trim(),
    hashtags: parseHashtags(v.hashtags, PLATFORMS[d.platform].hashtags),
    notes: (v.notes || '').trim(),
    approval: 'pending', // an edited post must be approved again
    decidedAt: '',
    reviewNote: '',
    scheduledFor: '',
    updatedAt: new Date().toISOString(),
  });
  write(all);
  return d;
}

export async function removeDraft(id) {
  write(read().filter((d) => d.id !== id));
}

export function removeDraftsOfBrand(brandId) {
  try {
    write(read().filter((d) => d.brandId !== brandId));
  } catch {
    /* storage blocked: nothing to clean */
  }
}

// The ONLY way a local draft becomes approved. Mirrors the backend rules.
export async function setApproval(id, { decision, note, scheduledFor }, brand) {
  const all = read();
  const d = all.find((x) => x.id === id);
  if (!d) throw new Error('That draft no longer exists.');
  if (!['approved', 'rejected', 'pending'].includes(decision)) throw new Error('Unknown decision.');
  if (d.status !== 'ready') throw new Error('Only finished drafts can be reviewed.');
  let when = '';
  if (decision === 'approved') {
    if (!brand) throw new Error('The brand no longer exists.');
    if (brand.status === 'paused') throw new Error('This brand is paused. Set it to active before approving posts.');
    const problem = draftProblem(d);
    if (problem) throw new Error(problem + ' Edit the draft first.');
    const bad = checkSchedule(scheduledFor);
    if (bad) throw new Error(bad);
    when = scheduledFor ? new Date(scheduledFor).toISOString() : '';
  }
  Object.assign(d, {
    approval: decision,
    decidedAt: decision === 'pending' ? '' : new Date().toISOString(),
    reviewNote: decision === 'rejected' ? (note || '').trim().slice(0, 300) : '',
    scheduledFor: when,
    updatedAt: new Date().toISOString(),
  });
  write(all);
  return d;
}
