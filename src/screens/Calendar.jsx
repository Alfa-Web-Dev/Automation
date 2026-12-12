import { scheduled } from '../data/placeholder.js';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function Calendar({ brandId }) {
  const items = scheduled.filter((s) => brandId === 'all' || s.brandId === brandId);
  return (
    <>
      <h1>Content Calendar</h1>
      <p className="sub">Daily, weekly and monthly views arrive in Phase 7.</p>
      <div className="banner">Sample schedule only.</div>
      <div className="week">
        {DAYS.map((d) => (
          <div className="day" key={d}>{d}</div>
        ))}
      </div>
      {items.length === 0 && <div className="empty">No scheduled posts for this brand.</div>}
      {items.map((s) => (
        <div className="card" key={s.id}>
          <div className="row"><span className="title">{s.title}</span><span className="chip">{s.platform}</span></div>
          <div className="meta">{s.when}</div>
        </div>
      ))}
    </>
  );
}
