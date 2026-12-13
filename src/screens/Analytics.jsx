import { useCallback, useEffect, useState } from 'react';
import { cloudEnabled } from '../auth.js';
import { PLATFORMS } from '../data/platforms.js';
import { getAnalytics, refreshAnalytics } from '../data/publishRepo.js';

const show = (v) => (v === null || v === undefined ? 'n/a' : Number(v).toLocaleString());
const ago = (iso) => (iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'not yet');

export default function Analytics({ brands, brandId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getAnalytics(brandId));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [brandId]);
  useEffect(() => { if (cloudEnabled()) load(); }, [load]);

  async function refresh() {
    setBusy(true);
    try {
      setData(await refreshAnalytics(brandId));
      setError('');
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  if (!cloudEnabled()) {
    return (
      <>
        <h1>Analytics</h1>
        <div className="card empty-card"><div className="title">Needs the Google backend</div><div className="meta">Once posts are published, their official numbers appear here.</div></div>
      </>
    );
  }
  const t = data?.totals;
  const name = (id) => brands.find((b) => b.id === id)?.name || '';
  return (
    <>
      <h1>Analytics</h1>
      <p className="sub">Official numbers from each platform, updated every 6 hours. "n/a" means the platform does not provide that number.</p>
      {error && <div className="error-box">{error} <button className="linkbtn" onClick={load}>Try again</button></div>}
      {t && (
        <div className="grid">
          <div className="card stat"><div className="n">{show(t.posts)}</div><div className="l">Published posts</div></div>
          <div className="card stat"><div className="n">{show(t.views)}</div><div className="l">Views</div></div>
          <div className="card stat"><div className="n">{show(t.likes)}</div><div className="l">Likes</div></div>
          <div className="card stat"><div className="n">{show(t.comments)}</div><div className="l">Comments</div></div>
        </div>
      )}
      <button className="btn secondary small" disabled={busy} onClick={refresh} style={{ marginTop: 12 }}>{busy ? 'Updating...' : 'Update now'}</button>
      {data && data.posts.length === 0 && (
        <div className="card empty-card" style={{ marginTop: 12 }}><div className="title">No published posts yet</div><div className="meta">Numbers appear here after the first post goes out.</div></div>
      )}
      {data && data.posts.map((p) => (
        <div className="card" key={p.draftId} style={{ marginTop: 12 }}>
          <div className="row"><span className="title">{PLATFORMS[p.platform]?.label || p.platform}</span><span className="meta">{name(p.brandId)}</span></div>
          <div className="meta">{p.topic}</div>
          <div className="meta">Views {show(p.views)} · Likes {show(p.likes)} · Comments {show(p.comments)} · Shares {show(p.shares)}</div>
          <div className="meta">Numbers updated: {ago(p.fetchedAt)}{p.error ? ` (last update failed: ${p.error})` : ''}</div>
          {p.postUrl && <a href={p.postUrl} target="_blank" rel="noreferrer">View the post</a>}
        </div>
      ))}
    </>
  );
}
