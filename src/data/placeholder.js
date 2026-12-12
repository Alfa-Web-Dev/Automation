// SAMPLE DATA ONLY. Phase 2 replaces this with real brands from the backend.
// Every record carries a brandId so brand data can never mix.

export const brands = [
  { id: 'b1', name: 'Sample Brand A', niche: 'Online tools', url: 'https://example.com' },
  { id: 'b2', name: 'Sample Brand B', niche: 'Education', url: 'https://example.org' },
];

export const approvals = [
  {
    id: 'a1',
    brandId: 'b1',
    title: 'Sample: image compressor promo',
    platforms: [
      { name: 'YouTube', status: 'pending' },
      { name: 'Instagram', status: 'pending' },
      { name: 'Facebook', status: 'approved' },
    ],
  },
  {
    id: 'a2',
    brandId: 'b2',
    title: 'Sample: study tips post',
    platforms: [
      { name: 'Instagram', status: 'pending' },
      { name: 'Facebook', status: 'rejected' },
    ],
  },
];

export const scheduled = [
  { id: 's1', brandId: 'b1', when: 'Mon 10:00', platform: 'Facebook', title: 'Sample scheduled post' },
  { id: 's2', brandId: 'b2', when: 'Wed 18:30', platform: 'Instagram', title: 'Sample scheduled post' },
];

export const failures = [{ id: 'f1', brandId: 'b2', platform: 'Instagram', reason: 'Sample failure (example only)' }];

// Items under the "More" tab. phase = the roadmap phase that builds it.
export const moreItems = [
  { id: 'accounts', title: 'Social Accounts', phase: 6, text: 'Connect YouTube, Instagram and Facebook for each brand through the official sign-in screens.' },
  { id: 'library', title: 'Content Library', phase: 3, text: 'Files detected in your Google Drive folders, with their processing status.' },
  { id: 'studio', title: 'AI Content Studio', phase: 4, text: 'Free-tier AI drafts a different caption, title and hashtag set for each platform.' },
  { id: 'queue', title: 'Publishing Queue', phase: 7, text: 'Approved posts waiting for their scheduled time, with retry for failures.' },
  { id: 'analytics', title: 'Analytics', phase: 8, text: 'Official platform metrics per brand. Metrics a platform does not provide are marked unavailable.' },
  { id: 'notifications', title: 'Notifications', phase: 7, text: 'Failed posts, expiring sign-ins and free-limit warnings.' },
  { id: 'health', title: 'System Health and Usage', phase: 7, text: 'Free-tier usage counters and the state of each connection.' },
  { id: 'settings', title: 'Settings', phase: 3, text: 'Google sign-in, app preferences and safety options.' },
];
