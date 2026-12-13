import { useCallback, useEffect, useState } from 'react';
import { aiMode, generateDrafts, listDrafts, removeDraft, retryDrafts, updateDraft } from '../data/draftRepo.js';
import { cloudEnabled } from '../auth.js';
import { cloudContent } from '../data/cloudRepo.js';
import { PLATFORMS, PLATFORM_IDS } from '../data/platforms.js';
import QuotaCard from '../components/QuotaCard.jsx';

export default function Studio({ brands, brandId }) {
  const cloud = cloudEnabled();
  const usable = brands.filter((b) => b.status !== 'paused');
  const [target, setTarget] = useState(brandId !== 'all' ? brandId : usable[0]?.id || '');
  const [topic, setTopic] = useState('');
  const [platforms, setPlatforms] = useState(PLATFORM_IDS);
  const [itemId, setItemId] = useState('');
  const [files, setFiles] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    try {
      setDrafts(await listDrafts(brandId));
      setTick((n) => n + 1);
    } catch (e) {
      setError(e.message);
    }
  }, [brandId]);

  useEffect(() => { load(); }, [load]);

  // Files of the chosen brand, so a post can be tied to an uploaded file.
  useEffect(() => {
    setItemId('');
    if (!cloud || !target) return setFiles([]);
    cloudContent.list(target).then(setFiles).catch(() => setFiles([]));
  }, [cloud, target]);

  // While drafts wait for free quota, look again every 30 seconds.
  const waiting = drafts.some((d) => d.status === 'queued');
  useEffect(() => {
    if (!waiting || !cloud) return;
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [waiting, cloud, load]);

  const togglePlatform = (p) => setPlatforms(platforms.includes(p) ? platforms.filter((x) => x !== p) : [...platforms, p]);
  const brand = brands.find((b) => b.id === target);

  async function generate(e) {
    e.preventDefault();
    setError('');
    if (!brand) return setError('Choose a brand first.');
    setBusy(true);
    try {
      await generateDrafts({ brand, topic, platforms, itemId });
      setTopic('');
      await load();
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  if (brands.length === 0) {
    return (
      <>
        <h1>AI Content Studio</h1>
        <div className="card empty-card"><div className="title">Add a brand first</div><div className="meta">Drafts are written for one brand at a time. Add your first website in the Brands tab.</div></div>
      </>
    );
  }

  return (
    <>
      <h1>AI Content Studio</h1>
      <p className="sub">Prepare a different post for each platform. Nothing is published from here.</p>
      <QuotaCard refresh={tick} />

      <form className="card studio-form" onSubmit={generate}>
        <label className="field">
          <span>Brand</span>
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            {usable.length === 0 && <option value="">All brands are paused</option>}
            {usable.map((b) => (<option key={b.id} value={b.id}>{b.name}</option>))}
          </select>
        </label>
        <label className="field">
          <span>What is the post about?</span>
          <textarea value={topic} onChange={(e) => setTopic(e.target.value)} rows={3} maxLength={1000} placeholder="For example: a short tutorial on compressing images for a faster website" />
        </label>
        {cloud && files.length > 0 && (
          <label className="field">
            <span>Attach a file from this brand (optional)</span>
            <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">No file</option>
              {files.map((f) => (<option key={f.id} value={f.id}>{f.name}</option>))}
            </select>
          </label>
        )}
        <div className="field">
          <span>Platforms</span>
          <div className="checks">
            {PLATFORM_IDS.map((p) => (
              <label key={p} className="check"><input type="checkbox" checked={platforms.includes(p)} onChange={() => togglePlatform(p)} />{PLATFORMS[p].label}</label>
            ))}
          </div>
        </div>
        <div className="meta">{aiMode() === 'ai' ? 'One free AI request writes all chosen platforms. The AI sees only the details of this brand, your idea above and the file name if you attach one. It never sees file contents.' : 'Template mode: drafts are built from your brand details, not AI.'}</div>
        {error && <div className="error-box">{error}</div>}
        <button className="btn" type="submit" disabled={busy || !target}>{busy ? 'Preparing' : 'Prepare drafts'}</button>
      </form>

      <div className="section">Drafts</div>
      {drafts.length === 0 && <div className="card empty-card"><div className="title">No drafts yet</div><div className="meta">Describe a post above and tap Prepare drafts.</div></div>}
      {drafts.map((d) => (
        <DraftCard key={d.id} draft={d} brandName={brands.find((b) => b.id === d.brandId)?.name || 'Unknown brand'} cloud={cloud} onChanged={load} />
      ))}
    </>
  );
}

function DraftCard({ draft: d, brandName, cloud, onChanged }) {
  const lim = PLATFORMS[d.platform];
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState({ title: d.title, caption: d.caption, hashtags: d.hashtags.join(' '), notes: d.notes || '' });
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);

  async function run(fn) {
    setProblem('');
    try {
      await fn();
      await onChanged();
      return true;
    } catch (e) {
      setProblem(e.message);
      return false;
    }
  }

  const copy = async () => {
    const text = [d.title, d.caption, d.hashtags.join(' ')].filter(Boolean).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setProblem('Could not copy. Select the text and copy it by hand.');
    }
  };

  return (
    <div className="card draft">
      <div className="row">
        <span className="title">{lim.label}</span>
        <span className="chips-inline">
          {d.status === 'queued' && <span className="chip pending">Waiting for free quota</span>}
          {d.status === 'failed' && <span className="chip rejected">Failed</span>}
          {d.status === 'ready' && <span className="chip">{d.source === 'template' ? 'Template draft' : 'AI draft'}</span>}
          {d.status === 'ready' && <span className="chip pending">Pending approval</span>}
        </span>
      </div>
      <div className="meta">{brandName} · {d.topic}</div>

      {d.status === 'queued' && <div className="meta">{d.error || 'This will be prepared automatically when free quota is available.'}</div>}
      {d.status === 'failed' && (
        <>
          <div className="meta err-text">{d.error}</div>
          {cloud && <button className="btn secondary small" onClick={() => run(() => retryDrafts({ requestId: d.requestId }))}>Try again</button>}
        </>
      )}

      {d.status === 'ready' && !editing && (
        <>
          {d.title && <div className="draft-title">{d.title}</div>}
          <div className="draft-text">{d.caption}</div>
          {d.hashtags.length > 0 && <div className="meta tags">{d.hashtags.join(' ')}</div>}
          {d.notes && <div className="meta notes">{d.notes}</div>}
          <div className="actions inline">
            <button className="btn secondary small" onClick={() => { setV({ title: d.title, caption: d.caption, hashtags: d.hashtags.join(' '), notes: d.notes || '' }); setEditing(true); }}>Edit</button>
            <button className="btn secondary small" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
            <button className="btn danger small" onClick={() => window.confirm('Delete this draft?') && run(() => removeDraft(d.id))}>Delete</button>
          </div>
        </>
      )}

      {d.status === 'ready' && editing && (
        <form onSubmit={async (e) => { e.preventDefault(); if (await run(() => updateDraft(d, v))) setEditing(false); }}>
          {lim.title > 0 && (
            <label className="field"><span>Title ({v.title.length}/{lim.title})</span><input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></label>
          )}
          <label className="field"><span>{lim.captionLabel} ({v.caption.length}/{lim.caption})</span><textarea rows={6} value={v.caption} onChange={(e) => setV({ ...v, caption: e.target.value })} /></label>
          <label className="field"><span>Hashtags (up to {lim.hashtags})</span><input value={v.hashtags} onChange={(e) => setV({ ...v, hashtags: e.target.value })} /></label>
          <label className="field"><span>Notes for you (not published)</span><textarea rows={3} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></label>
          <div className="actions inline">
            <button className="btn small" type="submit">Save</button>
            <button className="btn ghost small" type="button" onClick={() => { setEditing(false); setProblem(''); }}>Cancel</button>
          </div>
          <div className="meta">Saving an edit means the post must be approved again.</div>
        </form>
      )}
      {problem && <div className="error-box">{problem}</div>}
    </div>
  );
}
