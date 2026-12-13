// Template mode: simple, honest drafts built from the brand's own words. No AI is used.
// Each platform gets its own wording. Used only when Google is not connected.
import { PLATFORMS, parseHashtags } from './platforms.js';

function shorten(text, max) {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).trim();
}

export function templateDrafts({ brand, topic, platforms }) {
  const about = brand.description ? brand.description.trim() : '';
  const tags = (n) =>
    parseHashtags(
      [brand.name.replace(/\s+/g, ''), ...(brand.niche ? brand.niche.split(/\s+/) : [])].join(' '),
      n
    );
  const make = {
    youtube: () => ({
      title: shorten(`${topic} | ${brand.name}`, PLATFORMS.youtube.title),
      caption: `${topic}\n\n${about ? about + '\n\n' : ''}Visit ${brand.name}: ${brand.url}`,
      hashtags: tags(3),
      notes: 'Template draft. Add your own thumbnail and video script.',
    }),
    instagram: () => ({
      title: '',
      caption: `${topic}\n\n${about ? about + '\n\n' : ''}${brand.name}. Link in bio.`,
      hashtags: tags(5),
      notes: 'Template draft. Add your own image or video.',
    }),
    facebook: () => ({
      title: '',
      caption: `${topic}\n\nFind out more at ${brand.name}: ${brand.url}`,
      hashtags: tags(3),
      notes: '',
    }),
  };
  return platforms.filter((p) => make[p]).map((p) => ({ platform: p, ...make[p]() }));
}
