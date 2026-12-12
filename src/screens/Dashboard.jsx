import { approvals, scheduled, failures, brands } from '../data/placeholder.js';

const inBrand = (brandId) => (item) => brandId === 'all' || item.brandId === brandId;

export default function Dashboard({ brandId }) {
  const pending = approvals
    .filter(inBrand(brandId))
    .filter((a) => a.platforms.some((p) => p.status === 'pending')).length;
  const scheduledCount = scheduled.filter(inBrand(brandId)).length;
  const failed = failures.filter(inBrand(brandId)).length;
  const brandName = brandId === 'all' ? 'All brands' : brands.find((b) => b.id === brandId)?.name;

  return (
    <>
      <h1>Dashboard</h1>
      <p className="sub">{brandName}</p>
      <div className="banner">Sample data only. Real brands and posts arrive in the next phases.</div>

      <div className="grid">
        <div className="card stat"><div className="n">{pending}</div><div className="l">Awaiting approval</div></div>
        <div className="card stat"><div className="n">{scheduledCount}</div><div className="l">Scheduled</div></div>
        <div className="card stat"><div className="n">{failed}</div><div className="l">Failed</div></div>
        <div className="card stat"><div className="n">0</div><div className="l">Published</div></div>
      </div>

      <div className="section">Free usage</div>
      <div className="card">
        <div className="row"><span className="title">AI free tier</span><span className="chip">Not connected</span></div>
        <div className="meta">Usage counters appear once the AI Studio is connected (Phase 4). When a free limit is reached, work waits in a queue. Nothing switches to a paid service.</div>
      </div>

      <div className="section">System</div>
      <div className="card">
        <div className="row"><span className="title">Cloud automation</span><span className="chip">Not set up</span></div>
        <div className="meta">Scheduling and publishing run in the cloud from Phase 7.</div>
      </div>
    </>
  );
}
