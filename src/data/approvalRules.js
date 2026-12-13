// Rules for approving a post. The backend enforces the same rules again.
import { PLATFORMS } from './platforms.js';

// Problems that BLOCK approval. Returns '' when fine.
export function draftProblem(d) {
  const lim = PLATFORMS[d.platform];
  if (!lim) return 'Unknown platform.';
  if (lim.title && !String(d.title).trim()) return 'The title is empty.';
  if (lim.title && String(d.title).length > lim.title) return 'The title is too long.';
  if (!String(d.caption).trim()) return 'The text is empty.';
  if (String(d.caption).length > lim.caption) return `The text is too long for ${lim.label}.`;
  return '';
}

// Returns '' when the publish time is acceptable (or empty).
export function checkSchedule(iso, now = Date.now()) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 'The publish time is not valid.';
  if (t < now + 60000) return 'Pick a publish time in the future.';
  if (t > now + 366 * 86400000) return 'Pick a publish time within the next year.';
  return '';
}

// Advice that does NOT block approval. It helps you decide.
export function reviewHints(d) {
  const hints = [];
  const tags = d.hashtags.length;
  if (String(d.caption).trim().length < 20) hints.push('The text is very short.');
  if (tags === 0) hints.push('There are no hashtags.');
  if (d.platform === 'youtube' && tags > 3) hints.push('YouTube works best with up to 3 hashtags.');
  if (d.platform === 'instagram' && tags > 10) hints.push('More than 10 hashtags can look spammy.');
  if (d.platform === 'facebook' && tags > 3) hints.push('Facebook posts read better with up to 3 hashtags.');
  if (d.platform === 'instagram' && /https?:\/\//i.test(d.caption)) hints.push('Links in Instagram captions are not clickable.');
  return hints;
}
