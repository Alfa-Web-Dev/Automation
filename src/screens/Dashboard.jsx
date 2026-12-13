import Avatar from '../components/Avatar.jsx';
import { useEffect, useState } from 'react';
import QuotaCard from '../components/QuotaCard.jsx';
import { listDrafts } from '../data/draftRepo.js';

export default function Dashboard({ brands, loaded, brandId, refresh, onAddBrand }) {
  const [drafts, setDrafts] = useState([]);
  useEffect(() => {
    listDrafts(brandId).then(setDrafts).catch(() => setDrafts([]));
  }, [brandId, refresh]);
  const ready = drafts.filter((d) => d.status === 'ready');
  const awaiting = ready.filter((d) => d.approval === 'pending').length;
  const approved = ready.filter((d) => d.approval === 'approved').length;
  const shown = brandId === 'all' ? brands : brands.filter((b) => b.id === brandId);
  const title = brandId === 'all' ? 'All brands' : shown[0]?.name || '';

  return (
    <>
      <h1>Dashboard</h1>
      <p className="sub">{title}</p>

      {loaded && brands.length === 0 && (
        <div className="card empty-card">
          <div className="title">Welcome to BrandPilot</div>
          <div className="meta">Start by adding the first website you want to promote.</div>
          <button className="btn" onClick={onAddBrand}>Add your first brand</button>
        </div>
      )}

      <div className="grid">
        <div className="card stat"><div className="n">{awaiting}</div><div className="l">Awaiting approval</div></div>
        <div className="card stat"><div className="n">{approved}</div><div className="l">Approved</div></div>
        <div className="card stat"><div className="n">0</div><div className="l">Failed</div></div>
        <div className="card stat"><div className="n">0</div><div className="l">Published</div></div>
      </div>

      {shown.length > 0 && (
        <>
          <div className="section">{shown.length === 1 ? 'Brand' : 'Brands'}</div>
          {shown.map((b) => (
            <div className="card brand-card" key={b.id}>
              <Avatar brand={b} />
              <div className="grow">
                <div className="title">{b.name}</div>
                <div className="meta">{b.niche || b.url.replace(/^https?:\/\//, '')}</div>
              </div>
              <span className={'chip ' + (b.status === 'paused' ? 'pending' : 'approved')}>{b.status === 'paused' ? 'Paused' : 'Active'}</span>
            </div>
          ))}
        </>
      )}

      <div className="section">Free usage</div>
      <QuotaCard refresh={refresh} />

      <div className="section">System</div>
      <div className="card">
        <div className="row"><span className="title">Cloud automation</span><span className="chip">Not set up</span></div>
        <div className="meta">Scheduling and publishing run in the cloud from Phase 7.</div>
      </div>
    </>
  );
}
