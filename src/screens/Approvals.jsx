import { approvals, brands } from '../data/placeholder.js';

export default function Approvals({ brandId }) {
  const items = approvals.filter((a) => brandId === 'all' || a.brandId === brandId);
  return (
    <>
      <h1>Approval Center</h1>
      <p className="sub">Nothing is published until you approve it, platform by platform.</p>
      <div className="banner">Sample posts. The real approval flow is Phase 5.</div>
      {items.length === 0 && <div className="empty">Nothing waiting for this brand.</div>}
      {items.map((a) => (
        <div className="card" key={a.id}>
          <div className="title">{a.title}</div>
          <div className="meta">{brands.find((b) => b.id === a.brandId)?.name}</div>
          <div className="chips">
            {a.platforms.map((p) => (
              <span key={p.name} className={'chip ' + p.status}>{p.name}: {p.status}</span>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
