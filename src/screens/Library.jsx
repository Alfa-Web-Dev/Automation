import { useCallback, useEffect, useState } from 'react';
import { cloudEnabled } from '../auth.js';
import { cloudContent } from '../data/cloudRepo.js';

const size = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

export default function Library({ brands, brandId }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState({});

  const load = useCallback(async () => {
    try {
      setItems(await cloudContent.list(brandId));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [brandId]);

  useEffect(() => {
    if (cloudEnabled()) load();
  }, [load]);

  if (!cloudEnabled()) {
    return (
      <>
        <h1>Content Library</h1>
        <div className="card empty-card">
          <div className="title">Connect Google first</div>
          <div className="meta">The library reads files from your Google Drive. Finish the Google setup, then your files appear here.</div>
        </div>
      </>
    );
  }

  const nameOf = (id) => brands.find((b) => b.id === id)?.name || 'Unknown brand';

  async function scan() {
    setBusy(true);
    setNote('');
    try {
      const r = await cloudContent.scan();
      setNote(r.added ? `Found ${r.added} new file${r.added === 1 ? '' : 's'}.` : 'No new files.');
      await load();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  async function assign(item) {
    const target = pick[item.id];
    if (!target) return;
    try {
      await cloudContent.assign(item.id, target);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  const waiting = (items || []).filter((i) => i.brandId === 'unassigned');
  const owned = (items || []).filter((i) => i.brandId !== 'unassigned');

  return (
    <>
      <div className="row">
        <h1>Content Library</h1>
        <button className="btn small" onClick={scan} disabled={busy}>{busy ? 'Scanning' : 'Scan now'}</button>
      </div>
      <p className="sub">Files from your Google Drive. New files are found automatically every 10 minutes.</p>
      {note && <div className="banner">{note}</div>}
      {error && <div className="error-box">{error}</div>}

      {items && items.length === 0 && (
        <div className="card empty-card">
          <div className="title">No files yet</div>
          <div className="meta">In Google Drive, open the BrandPilot folder. Put a file in a brand's folder and it belongs to that brand. Put it in "Inbox - unassigned" and you choose the brand here.</div>
        </div>
      )}

      {waiting.length > 0 && (
        <>
          <div className="section">Needs a brand ({waiting.length})</div>
          {waiting.map((i) => (
            <div className="card" key={i.id}>
              <div className="title">{i.name}</div>
              <div className="meta">{i.kind} · {size(i.sizeBytes)}</div>
              <div className="assign">
                <select aria-label={'Brand for ' + i.name} value={pick[i.id] || ''} onChange={(e) => setPick({ ...pick, [i.id]: e.target.value })}>
                  <option value="">Choose brand</option>
                  {brands.map((b) => (<option key={b.id} value={b.id}>{b.name}</option>))}
                </select>
                <button className="btn small" disabled={!pick[i.id]} onClick={() => assign(i)}>Assign</button>
              </div>
            </div>
          ))}
        </>
      )}

      {owned.length > 0 && <div className="section">Files</div>}
      {owned.map((i) => (
        <div className="card" key={i.id}>
          <div className="row"><span className="title grow">{i.name}</span><span className="chip">{i.kind}</span></div>
          <div className="meta">{nameOf(i.brandId)} · {size(i.sizeBytes)} · {{ new: 'New', drafted: 'Drafts prepared', needs_brand: 'Needs a brand' }[i.status] || i.status}</div>
          <a className="meta" href={i.url} target="_blank" rel="noopener noreferrer">Open in Drive</a>
        </div>
      ))}
    </>
  );
}
