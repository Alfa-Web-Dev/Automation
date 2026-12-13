// Decides where drafts live: Google (real AI, free quota) or this device (templates).
import { cloudEnabled } from '../auth.js';
import { cloudAi } from './cloudRepo.js';
import * as local from './localDraftRepo.js';
import { parseHashtags, PLATFORMS } from './platforms.js';

export const aiMode = () => (cloudEnabled() ? 'ai' : 'template');

export const listDrafts = (brandId) => (cloudEnabled() ? cloudAi.list(brandId) : local.listDrafts(brandId));

export const generateDrafts = ({ brand, topic, platforms, itemId }) =>
  cloudEnabled()
    ? cloudAi.generate({ brandId: brand.id, topic, platforms, itemId: itemId || undefined })
    : local.generateDrafts({ brand, topic, platforms });

export function updateDraft(draft, v) {
  if (!cloudEnabled()) return local.updateDraft(draft.id, v);
  return cloudAi.update(draft.id, {
    title: v.title,
    caption: v.caption,
    hashtags: parseHashtags(v.hashtags, PLATFORMS[draft.platform].hashtags),
    notes: v.notes,
  });
}

export const removeDraft = (id) => (cloudEnabled() ? cloudAi.remove(id) : local.removeDraft(id));
export const retryDrafts = (p) => cloudAi.retry(p);
export const getQuota = () => (cloudEnabled() ? cloudAi.quota() : Promise.resolve(null));

// decision: 'approved' | 'rejected' | 'pending'. Only this function can approve a post.
export const setApproval = (draft, brand, { decision, note, scheduledFor }) =>
  cloudEnabled()
    ? cloudAi.approve({ id: draft.id, decision, note, scheduledFor: scheduledFor || undefined })
    : local.setApproval(draft.id, { decision, note, scheduledFor }, brand);
