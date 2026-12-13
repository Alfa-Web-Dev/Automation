// Limits mirror the backend, which enforces them again. Shown to the user while editing.
export const PLATFORMS = {
  youtube: { label: 'YouTube', title: 100, caption: 5000, hashtags: 15, captionLabel: 'Description', media: 'video' },
  instagram: { label: 'Instagram', title: 0, caption: 2200, hashtags: 30, captionLabel: 'Caption' },
  facebook: { label: 'Facebook', title: 0, caption: 5000, hashtags: 10, captionLabel: 'Post text' },
};

export const PLATFORM_IDS = Object.keys(PLATFORMS);

export function parseHashtags(input, max) {
  const out = [];
  String(input || '')
    .split(/[\s,]+/)
    .forEach((t) => {
      const word = t.replace(/[^\p{L}\p{N}_]/gu, '');
      const tag = word ? '#' + word.slice(0, 40) : '';
      if (tag && !out.includes(tag) && out.length < max) out.push(tag);
    });
  return out;
}

// Returns an error message, or '' when the edit is acceptable.
export function checkDraftEdit(platform, v) {
  const lim = PLATFORMS[platform];
  if (lim.title) {
    if (!v.title.trim()) return 'The title cannot be empty.';
    if (v.title.trim().length > lim.title) return `The title is too long. The limit is ${lim.title} characters.`;
  }
  if (!v.caption.trim()) return 'The text cannot be empty.';
  if (v.caption.trim().length > lim.caption) return `The text is too long for ${lim.label}. The limit is ${lim.caption} characters.`;
  return '';
}
