import Avatar from '../components/Avatar.jsx';
import { useEffect, useState } from 'react';
import QuotaCard from '../components/QuotaCard.jsx';
import { listDrafts } from '../data/draftRepo.js';
import { cloudEnabled } from '../auth.js';
import { getAutomation } from '../data/publishRepo.js';

export default function Dashboard({ brands, loaded, brandId, refresh, onAddBrand }) {
  const [drafts, setDrafts] = useState([]);
  useEffect(() => {
    listDrafts(brandId).then(setDrafts).catch(() => setDrafts([]));
  }, [brandId, refresh]);
  const [auto, setAuto] = useState(null);
  const [autoError, setAutoError] = useState(false);
  useEffect(() => {
    if (!cloudEnabled()) return;
    setAutoError(false);
    getAutomation().then(setAuto).catch(() => setAutoError(true));
  }, [refresh]);
  const ready = drafts.filter((d) => d.status === 'ready');
  const awaiting = ready.filter((d) => d.approval === 'pending').length;
  const approvedAll = ready.filter((d) => d.approval === 'approved');
  const published = approvedAll.filter((d) => d.publishStatus === 'published').length;
  const failed = approvedAll.filter((d) => ['failed', 'uncertain', 'missed', 'blocked'].includes(d.publishStatus)).length;
  const approved = approvedAll.length - published;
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
        <div className="card stat"><div className="n">{approved}</div><div className="l">Approved, waiting</div></div>
        <div className="card stat"><div className="n">{failed}</div><div className="l">Need attention</div></div>
        <div className="card stat"><div className="n">{published}</div><div className="l">Published</div></div>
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
        {!cloudEnabled() && (
          <>
            <div className="row"><span className="title">Cloud automation</span><span className="chip">Not set up</span></div>
            <div className="meta">Automatic posting runs in the cloud. It is switched on after the Google backend is connected (last step).</div>
          </>
        )}
        {cloudEnabled() && !auto && !autoError && <div className="meta">Checking automation...</div>}
        {cloudEnabled() && autoError && <div className="meta">Could not load the automation status.</div>}
        {cloudEnabled() && auto && (
          <>
            <div className="row"><span className="title">Automatic publishing</span><span className={'chip ' + (auto.enabled ? 'approved' : 'pending')}>{auto.enabled ? 'ON' : 'OFF'}</span></div>
            <div className="meta">{auto.enabled ? 'Approved posts go out by themselves at their time.' : 'Off. Open More, Social accounts to turn it on.'} Waiting: {auto.waiting}.</div>
          </>
        )}
      </div>
    </>
  );
}
