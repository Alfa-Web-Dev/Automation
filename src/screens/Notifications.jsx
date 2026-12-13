import { useCallback, useEffect, useState } from 'react';
import { cloudEnabled } from '../auth.js';
import { listNotifications, markNotificationsRead } from '../data/publishRepo.js';

const KIND = { published: ['Published', 'approved'], failed: ['Failed', 'rejected'], attention: ['Check', 'pending'] };

export default function Notifications() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setData(await listNotifications());
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { if (cloudEnabled()) load(); }, [load]);

  if (!cloudEnabled()) {
    return (
      <>
        <h1>Notifications</h1>
        <div className="card empty-card"><div className="title">Needs the Google backend</div><div className="meta">Published, failed and missed posts are listed here once the cloud is connected.</div></div>
      </>
    );
  }
  return (
    <>
      <h1>Notifications</h1>
      <p className="sub">Also sent to your Google email.</p>
      {error && <div className="error-box">{error} <button className="linkbtn" onClick={load}>Try again</button></div>}
      {data && data.items.length === 0 && <div className="card empty-card"><div className="title">Nothing yet</div><div className="meta">You will see published, failed and missed posts here.</div></div>}
      {data && data.unread > 0 && <button className="btn secondary small" onClick={async () => setData(await markNotificationsRead())}>Mark all as read ({data.unread})</button>}
      {data && data.items.map((n) => {
        const k = KIND[n.kind] || ['Info', ''];
        return (
          <div className="card" key={n.id} style={{ marginTop: 12 }}>
            <div className="row"><span className="title">{n.title}</span><span className={'chip ' + k[1]}>{k[0]}</span></div>
            <div className="meta">{n.body}</div>
            <div className="meta">{new Date(n.createdAt).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}{n.read ? '' : ' - new'}</div>
          </div>
        );
      })}
    </>
  );
}
