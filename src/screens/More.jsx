import { useState } from 'react';
import { moreItems } from '../data/placeholder.js';
import Library from './Library.jsx';
import Settings from './Settings.jsx';

export default function More({ brands, brandId, reloadBrands }) {
  const [openId, setOpenId] = useState(null);
  const open = moreItems.find((m) => m.id === openId);

  if (open && (open.id === 'library' || open.id === 'settings')) {
    return (
      <>
        <button className="back" onClick={() => setOpenId(null)}>Back</button>
        {open.id === 'library' ? <Library brands={brands} brandId={brandId} /> : <Settings brands={brands} reloadBrands={reloadBrands} />}
      </>
    );
  }

  if (open) {
    return (
      <>
        <button className="back" onClick={() => setOpenId(null)}>Back</button>
        <h1>{open.title}</h1>
        <p className="phase">Built in Phase {open.phase}</p>
        <div className="card">{open.text}</div>
      </>
    );
  }

  return (
    <>
      <h1>More</h1>
      <p className="sub">Every area of the app has a place. Each one is built in its own phase.</p>
      {moreItems.map((m) => (
        <button key={m.id} className="link" onClick={() => setOpenId(m.id)}>
          <div className="row"><span className="title">{m.title}</span><span className="phase">Phase {m.phase}</span></div>
        </button>
      ))}
    </>
  );
}
