import Avatar from '../components/Avatar.jsx';

// Everything listed here belongs to this brand only. Each one is built in its own phase.
const SECTIONS = [
  { title: 'Social accounts', note: 'YouTube, Instagram and Facebook for this brand only', phase: 6 },
  { title: 'Content library', note: 'Drive folder and files for this brand', phase: 3, live: true },
  { title: 'Posting schedule', note: 'Days and times for this brand', phase: 7 },
  { title: 'Analytics', note: 'Official metrics for this brand', phase: 8 },
  { title: 'Publishing history', note: 'Every post and its result', phase: 7 },
];

export default function BrandDetail({ brand, onBack, onEdit, onDelete }) {
  return (
    <>
      <button className="back" onClick={onBack}>All brands</button>
      <div className="detail-head">
        <Avatar brand={brand} size={64} />
        <div>
          <h1>{brand.name}</h1>
          <a href={brand.url} target="_blank" rel="noopener noreferrer">{brand.url.replace(/^https?:\/\//, '')}</a>
        </div>
      </div>

      <div className="chips">
        <span className={'chip ' + (brand.status === 'paused' ? 'pending' : 'approved')}>{brand.status === 'paused' ? 'Paused' : 'Active'}</span>
        {brand.niche && <span className="chip">{brand.niche}</span>}
      </div>

      {brand.audience && (<><div className="section">Target audience</div><div className="card">{brand.audience}</div></>)}
      {brand.description && (<><div className="section">Description</div><div className="card">{brand.description}</div></>)}

      <div className="section">Belongs to this brand</div>
      {SECTIONS.map((s) => (
        <div className="card" key={s.title}>
          <div className="row"><span className="title">{s.title}</span><span className="phase">{s.live ? 'Live' : 'Phase ' + s.phase}</span></div>
          <div className="meta">{s.note}</div>
        </div>
      ))}

      {brand.driveFolderId && (
        <a className="btn secondary drive-link" href={'https://drive.google.com/drive/folders/' + brand.driveFolderId} target="_blank" rel="noopener noreferrer">Open this brand's Drive folder</a>
      )}

      <div className="actions">
        <button className="btn" onClick={onEdit}>Edit</button>
        <button className="btn danger" onClick={onDelete}>Delete</button>
      </div>
    </>
  );
}
