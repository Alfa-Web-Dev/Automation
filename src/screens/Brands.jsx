import { useState } from 'react';
import Avatar from '../components/Avatar.jsx';
import BrandForm from './BrandForm.jsx';
import BrandDetail from './BrandDetail.jsx';
import { exportBackup } from '../data/brandRepo.js';

export default function Brands({ brands, loaded, save, remove }) {
  // view: { kind: 'list' } | { kind: 'detail', id } | { kind: 'form', id? }
  const [view, setView] = useState({ kind: 'list' });
  const [message, setMessage] = useState('');

  const current = view.id ? brands.find((b) => b.id === view.id) : null;

  async function handleSave(input) {
    const saved = await save(input);
    setView({ kind: 'detail', id: saved.id });
  }

  async function handleDelete(brand) {
    const ok = window.confirm(
      `Delete "${brand.name}"?\n\nThis removes the brand from this app. Files in Google Drive and posts on social media are not touched.`
    );
    if (!ok) return;
    try {
      await remove(brand.id);
      setView({ kind: 'list' });
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function downloadBackup() {
    const blob = new Blob([await exportBackup()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'brandpilot-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  if (view.kind === 'form') {
    return (
      <BrandForm
        brand={current}
        brands={brands}
        onSave={handleSave}
        onCancel={() => setView(current ? { kind: 'detail', id: current.id } : { kind: 'list' })}
      />
    );
  }

  if (view.kind === 'detail' && current) {
    return (
      <BrandDetail
        brand={current}
        onBack={() => setView({ kind: 'list' })}
        onEdit={() => setView({ kind: 'form', id: current.id })}
        onDelete={() => handleDelete(current)}
      />
    );
  }

  return (
    <>
      <div className="row">
        <h1>Brands</h1>
        <button className="btn small" onClick={() => setView({ kind: 'form' })}>Add brand</button>
      </div>
      <p className="sub">Each website has its own accounts, content and schedule. Nothing is shared between brands.</p>
      {message && <div className="error-box">{message}</div>}

      {loaded && brands.length === 0 && (
        <div className="card empty-card">
          <div className="title">No brands yet</div>
          <div className="meta">Add your first website to get started.</div>
          <button className="btn" onClick={() => setView({ kind: 'form' })}>Add your first brand</button>
        </div>
      )}

      {brands.map((b) => (
        <button key={b.id} className="link brand-card" onClick={() => setView({ kind: 'detail', id: b.id })}>
          <Avatar brand={b} />
          <div className="grow">
            <div className="title">{b.name}</div>
            <div className="meta">{[b.niche, b.url.replace(/^https?:\/\//, '')].filter(Boolean).join(' · ')}</div>
          </div>
          {b.status === 'paused' && <span className="chip pending">Paused</span>}
        </button>
      ))}

      {brands.length > 0 && (
        <>
          <div className="section">Backup</div>
          <div className="card">
            <div className="meta">Brands are saved on this device for now. Download a backup copy if you clear your browser data. Google Sheets storage arrives in Phase 3.</div>
            <button className="btn secondary small" onClick={downloadBackup}>Download backup</button>
          </div>
        </>
      )}
    </>
  );
}
