import { useEffect, useState } from 'react';
import { listDrafts } from '../data/draftRepo.js';
import { PLATFORMS } from '../data/platforms.js';
import { publishInfo } from '../data/publishRepo.js';
import { cloudEnabled } from '../auth.js';

const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const timeOf = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function dayLabel(d, today) {
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - today) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' });
}

export default function Calendar({ brands, brandId }) {
  const [drafts, setDrafts] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    listDrafts(brandId).then((d) => { setDrafts(d); setError(''); }).catch((e) => setError(e.message));
  }, [brandId]);

  const approved = (drafts || []).filter((d) => d.status === 'ready' && d.approval === 'approved');
  const when = (d) => new Date(d.publishStatus === 'published' && d.publishedAt ? d.publishedAt : d.scheduledFor || d.decidedAt);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const horizon = today.getTime() + 15 * 86400000;
  const inRange = approved.filter((d) => when(d).getTime() >= today.getTime() - 7 * 86400000 && when(d).getTime() < horizon);
  const sorted = [...inRange].sort((a, b) => when(a) - when(b));
  const groups = [];
  sorted.forEach((d) => {
    const w = when(d);
    const k = dayKey(w);
    let g = groups.find((x) => x.k === k);
    if (!g) groups.push((g = { k, date: w, items: [] }));
    g.items.push(d);
  });

  // 7-day strip: how many posts are planned for each day.
  const strip = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(today.getTime() + i * 86400000);
    return { day, n: approved.filter((d) => dayKey(when(d)) === dayKey(day) && d.publishStatus !== 'published').length };
  });
  const brandName = (id) => brands.find((b) => b.id === id)?.name || '';

  return (
    <>
      <h1>Content Calendar</h1>
      <p className="sub">Approved posts by day. Your phone does not need to be on.</p>
      {error && <div className="error-box">{error}</div>}
      <div className="week">
        {strip.map(({ day, n }) => (
          <div className={'day' + (n ? ' has' : '')} key={day.toISOString()}>
            <div>{day.toLocaleDateString([], { weekday: 'short' })}</div>
            <strong>{n}</strong>
          </div>
        ))}
      </div>
      {drafts && groups.length === 0 && (
        <div className="card empty-card">
          <div className="title">No approved posts yet</div>
          <div className="meta">Approve a draft in the Approval Center and it appears here with its time.</div>
        </div>
      )}
      {groups.map((g) => (
        <section className="group" key={g.k}>
          <div className="group-head"><div className="title">{dayLabel(g.date, today)}</div></div>
          {g.items.map((d) => {
            const pub = publishInfo(d);
            return (
              <div className="card cal-item" key={d.id}>
                <div className="row">
                  <span className="title">{PLATFORMS[d.platform].label}</span>
                  {cloudEnabled() ? <span className={'chip ' + pub.tone}>{pub.label}</span> : <span className="chip approved">Approved</span>}
                </div>
                <div className="meta">{timeOf(when(d).toISOString())} · {brandName(d.brandId)} · {d.topic}</div>
                {!d.scheduledFor && d.publishStatus !== 'published' && <div className="meta">No time chosen: goes out as soon as possible.</div>}
                {d.postUrl && <a href={d.postUrl} target="_blank" rel="noreferrer">View the post</a>}
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}
