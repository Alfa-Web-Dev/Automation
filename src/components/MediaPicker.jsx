import { useEffect, useState } from 'react';
import { cloudContent } from '../data/cloudRepo.js';
import { setMedia } from '../data/publishRepo.js';

// Lets the owner choose which Drive video a YouTube post uses. Only this brand's own files are listed.
export default function MediaPicker({ draft: d, locked, onChanged }) {
  const [items, setItems] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    cloudContent.list(d.brandId).then((all) => setItems(all.filter((i) => i.kind === 'video'))).catch((e) => setProblem(e.message));
  }, [d.brandId]);

  async function choose(itemId) {
    if (!itemId || itemId === d.itemId) return;
    if (d.approval === 'approved' && !window.confirm('Changing the video removes the approval. You will need to approve the post again. Continue?')) return;
    setBusy(true);
    setProblem('');
    try {
      await setMedia(d.id, itemId);
      await onChanged();
    } catch (e) {
      setProblem(e.message);
    }
    setBusy(false);
  }

  const current = (items || []).find((i) => i.id === d.itemId);
  return (
    <div className="media-picker">
      <label className="field">
        <span>Video from this brand's library{current ? '' : ' (required)'}</span>
        <select value={d.itemId || ''} disabled={busy || locked || !items} onChange={(e) => choose(e.target.value)} aria-label="Video">
          <option value="">{items ? (items.length ? 'Choose a video...' : 'No videos in the library yet') : 'Loading...'}</option>
          {(items || []).map((i) => (<option key={i.id} value={i.id}>{i.name} ({(i.sizeBytes / 1048576).toFixed(1)} MB)</option>))}
        </select>
      </label>
      {items && items.length === 0 && <div className="meta">Put a video file in this brand's Google Drive folder. It appears in the Content Library within 10 minutes.</div>}
      {problem && <div className="error-box">{problem}</div>}
    </div>
  );
}
