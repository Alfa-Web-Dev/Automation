import { useState } from 'react';
import { validateBrand } from '../data/validate.js';
import { fileToLogo } from '../components/imageUtil.js';
import Avatar from '../components/Avatar.jsx';

const NICHES = ['Online tools', 'Education', 'Blog', 'E-commerce', 'Entertainment', 'Finance', 'Health', 'Technology'];

export default function BrandForm({ brand, brands, onSave, onCancel }) {
  const [v, setV] = useState({
    name: brand?.name || '',
    url: brand?.url || '',
    niche: brand?.niche || '',
    audience: brand?.audience || '',
    description: brand?.description || '',
    logo: brand?.logo || '',
    status: brand?.status || 'active',
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');

  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });

  async function pickLogo(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setV({ ...v, logo: await fileToLogo(file) });
      setProblem('');
    } catch (err) {
      setProblem(err.message);
    }
  }

  async function submit(e) {
    e.preventDefault();
    const { errors: errs, clean } = validateBrand(v, brands, brand?.id);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      await onSave({ ...clean, ...(brand ? { id: brand.id } : {}) });
    } catch (err) {
      setProblem(err.message);
      setSaving(false);
    }
  }

  const preview = { name: v.name || '?', logo: v.logo };

  return (
    <form onSubmit={submit} noValidate>
      <button type="button" className="back" onClick={onCancel}>Cancel</button>
      <h1>{brand ? 'Edit brand' : 'Add a brand'}</h1>
      <p className="sub">One brand is one website with its own accounts, content and schedule.</p>

      <div className="logo-row">
        <Avatar brand={preview} size={64} />
        <div>
          <label className="btn secondary small">
            Choose logo
            <input type="file" accept="image/*" onChange={pickLogo} hidden />
          </label>
          {v.logo && (
            <button type="button" className="btn ghost small" onClick={() => setV({ ...v, logo: '' })}>Remove</button>
          )}
        </div>
      </div>

      <label className="field">
        <span>Website name</span>
        <input name="name" value={v.name} onChange={set('name')} maxLength={80} autoComplete="off" />
        {errors.name && <em className="err">{errors.name}</em>}
      </label>

      <label className="field">
        <span>Website address</span>
        <input name="url" value={v.url} onChange={set('url')} placeholder="example.com" inputMode="url" autoCapitalize="none" autoComplete="off" />
        {errors.url && <em className="err">{errors.url}</em>}
      </label>

      <label className="field">
        <span>Category or niche</span>
        <input name="niche" value={v.niche} onChange={set('niche')} list="niches" autoComplete="off" />
        <datalist id="niches">{NICHES.map((n) => <option key={n} value={n} />)}</datalist>
      </label>

      <label className="field">
        <span>Target audience</span>
        <input name="audience" value={v.audience} onChange={set('audience')} placeholder="Who is this website for?" autoComplete="off" />
      </label>

      <label className="field">
        <span>Description</span>
        <textarea name="description" value={v.description} onChange={set('description')} rows={4} placeholder="What does this website do? Keep it factual." />
        {errors.description && <em className="err">{errors.description}</em>}
      </label>

      <label className="field">
        <span>Status</span>
        <select name="status" value={v.status} onChange={set('status')}>
          <option value="active">Active</option>
          <option value="paused">Paused (no new content is prepared)</option>
        </select>
      </label>

      {problem && <div className="error-box">{problem}</div>}
      <button className="btn" type="submit" disabled={saving}>{saving ? 'Saving' : brand ? 'Save changes' : 'Add brand'}</button>
    </form>
  );
}
