import { useState } from 'react';
import { cloudEnabled, getSession, signOut } from '../auth.js';
import { readLocalBrands } from '../data/localBrandRepo.js';
import { cloudBrands } from '../data/cloudRepo.js';

const MIGRATED_KEY = 'brandpilot.migrated';

function isMigrated() {
  try {
    return localStorage.getItem(MIGRATED_KEY) === '1';
  } catch {
    return false;
  }
}

export default function Settings({ brands, reloadBrands }) {
  const cloud = cloudEnabled();
  const session = cloud ? getSession() : null;
  const [local] = useState(() => (cloud && !isMigrated() ? readLocalBrands() : []));
  const [report, setReport] = useState([]);
  const [busy, setBusy] = useState(false);

  async function upload() {
    setBusy(true);
    const lines = [];
    const have = new Set(brands.map((b) => b.name.toLowerCase()));
    let failed = 0;
    for (const b of local) {
      if (have.has(b.name.toLowerCase())) {
        lines.push(`${b.name}: already in Google, skipped.`);
        continue;
      }
      try {
        const { id, createdAt, updatedAt, ...rest } = b; // the server issues its own id
        await cloudBrands.save(rest);
        lines.push(`${b.name}: uploaded.`);
      } catch (e) {
        failed++;
        lines.push(`${b.name}: not uploaded. ${e.message}`);
      }
    }
    if (!failed) {
      try {
        localStorage.setItem(MIGRATED_KEY, '1');
      } catch {
        /* the offer simply shows again */
      }
    }
    setReport(lines);
    await reloadBrands();
    setBusy(false);
  }

  return (
    <>
      <h1>Settings</h1>
      <div className="section">Storage</div>
      <div className="card">
        <div className="row"><span className="title">{cloud ? 'Google Sheets and Drive' : 'This device only'}</span><span className={'chip ' + (cloud ? 'approved' : 'pending')}>{cloud ? 'Connected' : 'Local mode'}</span></div>
        <div className="meta">{cloud ? 'Your brands and files are stored in your own Google account.' : 'Brands are saved on this phone only. Finish the Google setup to store them in the cloud.'}</div>
      </div>

      {cloud && (
        <>
          <div className="section">Account</div>
          <div className="card">
            <div className="title">{session?.email || 'Signed in'}</div>
            <button className="btn secondary small" onClick={() => signOut()}>Sign out</button>
          </div>
        </>
      )}

      {local.length > 0 && (
        <>
          <div className="section">Brands on this device</div>
          <div className="card">
            <div className="meta">{local.length} brand{local.length === 1 ? ' is' : 's are'} saved only on this phone. Upload {local.length === 1 ? 'it' : 'them'} to Google so nothing is lost.</div>
            <button className="btn small" disabled={busy} onClick={upload}>{busy ? 'Uploading' : 'Upload to Google'}</button>
            {report.map((l) => (<div className="meta" key={l}>{l}</div>))}
          </div>
        </>
      )}

      <div className="section">About</div>
      <div className="card"><div className="meta">BrandPilot, Phase 3. No API keys or secrets are stored in this app.</div></div>
    </>
  );
}
