import { useEffect, useState } from 'react';
import { getQuota } from '../data/draftRepo.js';
import { cloudEnabled } from '../auth.js';

const when = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });

// Shows how much of the FREE AI allowance is used. `refresh` changes to re-read it.
export default function QuotaCard({ refresh }) {
  const [q, setQ] = useState(null);
  const [problem, setProblem] = useState('');
  const [again, setAgain] = useState(0);

  useEffect(() => {
    if (!cloudEnabled()) return;
    let live = true;
    getQuota().then((r) => live && (setQ(r), setProblem(''))).catch((e) => live && setProblem(e.message));
    return () => { live = false; };
  }, [refresh, again]);

  if (!cloudEnabled()) {
    return (
      <div className="card">
        <div className="row"><span className="title">AI free tier</span><span className="chip">Template mode</span></div>
        <div className="meta">Real AI needs the Google connection. Until then, drafts come from simple templates. Nothing switches to a paid service.</div>
      </div>
    );
  }
  if (problem) return <div className="card"><div className="row"><span className="title">AI free tier</span><span className="chip rejected">Unavailable</span></div><div className="meta">{problem} <button className="linkbtn" onClick={() => setAgain((n) => n + 1)}>Try again</button></div></div>;
  if (!q) return <div className="card"><div className="meta">Checking free AI usage</div></div>;

  const pct = q.limit ? Math.min(100, Math.round((q.used / q.limit) * 100)) : 100;
  const state = !q.keyConfigured ? ['No key', 'pending'] : q.blocked ? ['Quota used up', 'rejected'] : !q.available ? ['Daily limit reached', 'rejected'] : ['Available', 'approved'];
  return (
    <div className="card">
      <div className="row"><span className="title">AI free tier</span><span className={'chip ' + state[1]}>{state[0]}</span></div>
      <div className="meter" role="img" aria-label={`${q.used} of ${q.limit} AI requests used today`}><div style={{ width: pct + '%' }} /></div>
      <div className="meta">{q.used} of {q.limit} requests used today. Resets about {when(q.resetsAt)}.</div>
      {!q.keyConfigured && <div className="meta">Add your free Gemini key in the backend to turn AI on.</div>}
      {(q.blocked || !q.available) && q.keyConfigured && <div className="meta">New requests wait in a queue and run automatically after the reset. Nothing switches to a paid service.</div>}
    </div>
  );
}
