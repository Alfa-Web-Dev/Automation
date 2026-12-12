// Pure helpers: no browser or React needed, so they are easy to test.

export function normalizeUrl(input) {
  let s = (input || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  return s;
}

// Returns { errors, clean }. errors is empty when the values are valid.
export function validateBrand(values, existing = [], editingId = null) {
  const errors = {};
  const name = (values.name || '').trim();
  const url = normalizeUrl(values.url);

  if (!name) errors.name = 'Enter the website name.';
  else if (name.length > 60) errors.name = 'Keep the name under 60 characters.';
  else if (existing.some((b) => b.id !== editingId && b.name.toLowerCase() === name.toLowerCase())) {
    errors.name = 'Another brand already uses this name.';
  }

  if (!url) errors.url = 'Enter the website address.';
  else {
    try {
      const u = new URL(url);
      if (!u.hostname.includes('.')) errors.url = 'This does not look like a website address.';
    } catch {
      errors.url = 'This does not look like a website address.';
    }
  }

  const description = (values.description || '').trim();
  if (description.length > 500) errors.description = 'Keep the description under 500 characters.';

  const clean = {
    name,
    url,
    niche: (values.niche || '').trim(),
    audience: (values.audience || '').trim(),
    description,
    logo: values.logo || '',
    status: values.status === 'paused' ? 'paused' : 'active',
  };
  return { errors, clean };
}
