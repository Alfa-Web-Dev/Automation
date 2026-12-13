import { useState } from 'react';
import { PLATFORMS } from '../data/platforms.js';

// Edit form for one draft. onSave(values) may throw; the message is shown to the user.
export default function DraftEditor({ draft: d, onSave, onCancel, warning }) {
  const lim = PLATFORMS[d.platform];
  const [v, setV] = useState({ title: d.title, caption: d.caption, hashtags: d.hashtags.join(' '), notes: d.notes || '' });
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setProblem('');
    try {
      await onSave(v);
    } catch (err) {
      setProblem(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      {lim.title > 0 && (
        <label className="field"><span>Title ({v.title.length}/{lim.title})</span><input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></label>
      )}
      <label className="field"><span>{lim.captionLabel} ({v.caption.length}/{lim.caption})</span><textarea rows={6} value={v.caption} onChange={(e) => setV({ ...v, caption: e.target.value })} /></label>
      <label className="field"><span>Hashtags (up to {lim.hashtags})</span><input value={v.hashtags} onChange={(e) => setV({ ...v, hashtags: e.target.value })} /></label>
      <label className="field"><span>Notes for you (not published)</span><textarea rows={3} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></label>
      {problem && <div className="error-box">{problem}</div>}
      <div className="actions inline">
        <button className="btn small" type="submit" disabled={busy}>Save</button>
        <button className="btn ghost small" type="button" onClick={onCancel}>Cancel</button>
      </div>
      <div className="meta">{warning || 'Saving an edit means the post must be approved again.'}</div>
    </form>
  );
}
