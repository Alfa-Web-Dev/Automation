import { useCallback, useEffect, useState } from 'react';
import { listDrafts, setApproval, updateDraft } from '../data/draftRepo.js';
import { PLATFORMS } from '../data/platforms.js';
import { draftProblem, checkSchedule, reviewHints } from '../data/approvalRules.js';
import PostPreview from '../components/PostPreview.jsx';
import DraftEditor from '../components/DraftEditor.jsx';

const SEGMENTS = [
  { id: 'pending', label: 'Pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
];

const fmt = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

// datetime-local wants "YYYY-MM-DDTHH:mm" in the phone's own time zone.
function localInput(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}

export default function Approvals({ brands, brandId }) {
  const [drafts, setDrafts] = useState(null);
  const [error, setError] = useState('');
  const [segment, setSegment] = useState('pending');

  const load = useCallback(async () => {
    try {
      setDrafts(await listDrafts(brandId));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [brandId]);

  useEffect(() => { load(); }, [load]);

  const ready = (drafts || []).filter((d) => d.status === 'ready');
  const preparing = (drafts || []).filter((d) => d.status === 'queued').length;
  const counts = Object.fromEntries(SEGMENTS.map((s) => [s.id, ready.filter((d) => d.approval === s.id).length]));
  const shown = ready.filter((d) => d.approval === segment);

  // Group the platform versions of one idea together.
  const groups = [];
  shown.forEach((d) => {
    let g = groups.find((x) => x.requestId === d.requestId);
    if (!g) groups.push((g = { requestId: d.requestId, topic: d.topic, brandId: d.brandId, items: [] }));
    g.items.push(d);
  });

  return (
    <>
      <h1>Approval Center</h1>
      <p className="sub">Nothing is published until you approve it, one platform at a time.</p>
      {error && <div className="error-box">{error} <button className="linkbtn" onClick={load}>Try again</button></div>}

      <div className="segments" role="tablist">
        {SEGMENTS.map((s) => (
          <button key={s.id} role="tab" aria-selected={segment === s.id} className={'seg' + (segment === s.id ? ' on' : '')} onClick={() => setSegment(s.id)}>
            {s.label} ({counts[s.id]})
          </button>
        ))}
      </div>

      {preparing > 0 && <div className="banner">{preparing} draft{preparing === 1 ? ' is' : 's are'} still being prepared. They appear here when finished.</div>}

      {drafts && shown.length === 0 && (
        <div className="card empty-card">
          <div className="title">{segment === 'pending' ? 'Nothing waiting for approval' : segment === 'approved' ? 'No approved posts' : 'No rejected posts'}</div>
          <div className="meta">{segment === 'pending' ? 'Prepare drafts in the AI Content Studio (More tab) and they appear here.' : 'They show up here after you review a draft.'}</div>
        </div>
      )}

      {groups.map((g) => {
        const brand = brands.find((b) => b.id === g.brandId);
        return (
          <section key={g.requestId} className="group">
            <div className="group-head">
              <div className="title">{g.topic}</div>
              <div className="meta">{brand?.name || 'Unknown brand'}</div>
            </div>
            {g.items.map((d) => (
              <ReviewCard key={d.id} draft={d} brand={brand} onChanged={load} />
            ))}
          </section>
        );
      })}
    </>
  );
}

function ReviewCard({ draft: d, brand, onChanged }) {
  const [panel, setPanel] = useState(''); // '' | 'approve' | 'reject' | 'edit'
  const [when, setWhen] = useState('');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const lim = PLATFORMS[d.platform];
  const blocking = draftProblem(d);
  const hints = reviewHints(d);

  async function decide(decision, extra = {}) {
    setBusy(true);
    setProblem('');
    try {
      await setApproval(d, brand, { decision, ...extra });
      setPanel('');
      await onChanged();
    } catch (e) {
      setProblem(e.message);
    }
    setBusy(false);
  }

  function confirmApprove() {
    const iso = when ? new Date(when).toISOString() : '';
    const bad = checkSchedule(iso);
    if (bad) return setProblem(bad);
    decide('approved', { scheduledFor: iso });
  }

  const chip = d.approval === 'approved' ? ['Approved', 'approved'] : d.approval === 'rejected' ? ['Rejected', 'rejected'] : ['Pending', 'pending'];

  return (
    <div className="card review">
      <div className="row">
        <span className="title">{lim.label}</span>
        <span className="chips-inline">
          <span className="chip">{d.source === 'template' ? 'Template draft' : 'AI draft'}</span>
          <span className={'chip ' + chip[1]}>{chip[0]}</span>
        </span>
      </div>

      {panel !== 'edit' && <PostPreview draft={d} brand={brand} />}

      {panel !== 'edit' && d.approval === 'pending' && (blocking || hints.length > 0) && (
        <ul className="hints">
          {blocking && <li className="stop">{blocking} Edit the draft before approving.</li>}
          {hints.map((h) => (<li key={h}>{h}</li>))}
        </ul>
      )}

      {d.approval === 'approved' && panel !== 'edit' && (
        <div className="meta ok">Approved {fmt(d.decidedAt)}. {d.scheduledFor ? `Planned for ${fmt(d.scheduledFor)}.` : 'No publish time chosen yet.'} It waits safely until publishing is switched on.</div>
      )}
      {d.approval === 'rejected' && panel !== 'edit' && (
        <div className="meta">Rejected {fmt(d.decidedAt)}.{d.reviewNote ? ` Reason: ${d.reviewNote}` : ''}</div>
      )}

      {panel === '' && (
        <div className="actions inline">
          {d.approval === 'pending' && (
            <>
              <button className="btn small" disabled={!!blocking} onClick={() => { setProblem(''); setPanel('approve'); }}>Approve</button>
              <button className="btn danger small" onClick={() => { setProblem(''); setPanel('reject'); }}>Reject</button>
            </>
          )}
          {d.approval === 'approved' && (
            <>
              <button className="btn secondary small" onClick={() => { setProblem(''); setWhen(d.scheduledFor ? localInput(new Date(d.scheduledFor)) : ''); setPanel('approve'); }}>Change time</button>
              <button className="btn secondary small" disabled={busy} onClick={() => decide('pending')}>Undo approval</button>
            </>
          )}
          {d.approval === 'rejected' && <button className="btn secondary small" disabled={busy} onClick={() => decide('pending')}>Review again</button>}
          <button className="btn ghost small" onClick={() => { setProblem(''); setPanel('edit'); }}>Edit</button>
        </div>
      )}

      {panel === 'approve' && (
        <div className="panel">
          <label className="field">
            <span>Publish at (optional)</span>
            <input type="datetime-local" value={when} min={localInput(new Date(Date.now() + 60000))} onChange={(e) => setWhen(e.target.value)} />
          </label>
          <div className="meta">Approving does not publish anything now. The post waits until publishing is switched on in a later phase, then goes out at this time.</div>
          <div className="actions inline">
            <button className="btn small" disabled={busy} onClick={confirmApprove}>Confirm approval</button>
            <button className="btn ghost small" onClick={() => { setPanel(''); setProblem(''); }}>Cancel</button>
          </div>
        </div>
      )}

      {panel === 'reject' && (
        <div className="panel">
          <label className="field"><span>Reason (optional)</span><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="For example: tone is off" /></label>
          <div className="actions inline">
            <button className="btn danger small" disabled={busy} onClick={() => decide('rejected', { note })}>Confirm rejection</button>
            <button className="btn ghost small" onClick={() => { setPanel(''); setProblem(''); }}>Cancel</button>
          </div>
        </div>
      )}

      {panel === 'edit' && (
        <DraftEditor
          draft={d}
          warning={d.approval === 'approved' ? 'This post is approved. Saving an edit removes the approval, so you must approve it again.' : undefined}
          onSave={async (v) => { await updateDraft(d, v); setPanel(''); await onChanged(); }}
          onCancel={() => setPanel('')}
        />
      )}

      {problem && <div className="error-box">{problem}</div>}
    </div>
  );
}
