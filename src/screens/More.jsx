import { useState } from 'react';
import { moreItems } from '../data/placeholder.js';
import Accounts from './Accounts.jsx';
import Analytics from './Analytics.jsx';
import Notifications from './Notifications.jsx';
import Library from './Library.jsx';
import Settings from './Settings.jsx';
import Studio from './Studio.jsx';

export default function More({ brands, brandId, reloadBrands }) {
  const [openId, setOpenId] = useState(null);
  const open = moreItems.find((m) => m.id === openId);

  if (open && ['library', 'settings', 'studio', 'accounts', 'notifications', 'analytics'].includes(open.id)) {
    return (
      <>
        <button className="back" onClick={() => setOpenId(null)}>Back</button>
        {open.id === 'library' && <Library brands={brands} brandId={brandId} />}
        {open.id === 'settings' && <Settings brands={brands} reloadBrands={reloadBrands} />}
        {open.id === 'accounts' && <Accounts brands={brands} brandId={brandId} />}
        {open.id === 'analytics' && <Analytics brands={brands} brandId={brandId} />}
        {open.id === 'notifications' && <Notifications />}
        {open.id === 'studio' && <Studio brands={brands} brandId={brandId} />}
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
