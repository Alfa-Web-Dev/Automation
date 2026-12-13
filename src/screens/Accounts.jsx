import { useCallback, useEffect, useState } from 'react';
import { cloudEnabled } from '../auth.js';
import {
  checkAccount, getAutomation, listAccounts, removeAccount, saveAccount, setAutomation,
} from '../data/publishRepo.js';

const GUIDE = 'https://github.com/Alfa-Web-Dev/Automation/blob/main/docs/phase-6-facebook-setup.md';
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'never');

export default function Accounts({ brands, brandId }) {
  const [accounts, setAccounts] = useState(null);
  const [auto, setAuto] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [a, s] = await Promise.all([listAccounts(), getAutomation()]);
      setAccounts(a);
      setAuto(s);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { if (cloudEnabled()) load(); }, [load]);

  if (!cloudEnabled()) {
    return (
      <>
        <h1>Social accounts</h1>
        <div className="card empty-card">
          <div className="title">Needs the Google backend</div>
          <div className="meta">Automatic posting runs in the cloud, so it needs the Google backend. That setup is the last step. Until then you can prepare and approve posts here.</div>
        </div>
      </>
    );
  }

  const shown = brandId === 'all' ? brands : brands.filter((b) => b.id === brandId);
  return (
    <>
      <h1>Social accounts</h1>
      <p className="sub">Each brand posts only to its own accounts.</p>
      {error && <div className="error-box">{error} <button className="linkbtn" onClick={load}>Try again</button></div>}
      <AutomationCard auto={auto} onChange={setAuto} />
      {shown.length === 0 && <div className="card">Add a brand first (Brands tab).</div>}
      {shown.map((b) => (
        <section className="group" key={b.id}>
          <div className="group-head"><div className="title">{b.name}</div></div>
          <FacebookRow brand={b} account={(accounts || []).find((a) => a.brandId === b.id && a.platform === 'facebook')} loaded={!!accounts} onChanged={load} />
          <div className="card soon">
            <div className="row"><span className="title">Instagram and YouTube</span><span className="chip">Next</span></div>
            <div className="meta">These need an image or video for every post, so they come after the media step. Their drafts can still be approved.</div>
          </div>
        </section>
      ))}
    </>
  );
}

function AutomationCard({ auto, onChange }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function set(enabled) {
    setBusy(true);
    setProblem('');
    try {
      onChange(await setAutomation(enabled));
      setConfirm(false);
    } catch (e) {
      setProblem(e.message);
    }
    setBusy(false);
  }
  if (!auto) return <div className="card">Loading automation status...</div>;
  return (
    <div className="card" data-testid="automation-card">
      <div className="row">
        <span className="title">Automatic publishing</span>
        <span className={'chip ' + (auto.enabled ? 'approved' : 'pending')}>{auto.enabled ? 'ON' : 'OFF'}</span>
      </div>
      <div className="meta">
        {auto.enabled
          ? 'The cloud checks every 5 minutes and publishes approved posts at their time, even when your phone is off.'
          : 'Off. Approved posts wait and nothing is published by itself.'}
      </div>
      <div className="meta">Last check: {when(auto.lastRun)}. Waiting: {auto.waiting}. Need attention: {auto.needsAttention}. Published: {auto.publishedCount}.</div>
      {!auto.enabled && !confirm && <button className="btn" onClick={() => setConfirm(true)}>Turn on</button>}
      {!auto.enabled && confirm && (
        <div className="panel">
          <div className="meta">Approved posts that are due will be published right away to the connected accounts of their own brand. Posts you have not approved are never published.</div>
          <div className="actions inline">
            <button className="btn small" disabled={busy} onClick={() => set(true)}>Yes, turn on</button>
            <button className="btn ghost small" onClick={() => setConfirm(false)}>Cancel</button>
          </div>
        </div>
      )}
      {auto.enabled && <button className="btn secondary" disabled={busy} onClick={() => set(false)}>Turn off (emergency stop)</button>}
      {problem && <div className="error-box">{problem}</div>}
    </div>
  );
}

function FacebookRow({ brand, account, loaded, onChanged }) {
  const [pageId, setPageId] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);

  async function run(fn) {
    setBusy(true);
    setProblem('');
    try {
      await fn();
      await onChanged();
    } catch (e) {
      setProblem(e.message);
    }
    setBusy(false);
  }

  const tone = account?.status === 'connected' ? 'approved' : account?.status === 'needs_reconnect' ? 'rejected' : 'pending';
  const text = account?.status === 'connected' ? 'Connected' : account?.status === 'needs_reconnect' ? 'Needs reconnecting' : 'Not checked yet';

  return (
    <div className="card">
      <div className="row">
        <span className="title">Facebook Page</span>
        {account && <span className={'chip ' + tone}>{text}</span>}
      </div>

      {!account && loaded && (
        <>
          <div className="meta">Enter the numeric ID of this brand's Facebook Page. <a href={GUIDE} target="_blank" rel="noreferrer">Step-by-step guide</a></div>
          <label className="field"><span>Page ID</span><input inputMode="numeric" value={pageId} onChange={(e) => setPageId(e.target.value.trim())} placeholder="For example 123456789012345" /></label>
          <button className="btn small" disabled={busy || !pageId} onClick={() => run(async () => { await saveAccount({ brandId: brand.id, platform: 'facebook', externalId: pageId }); setPageId(''); })}>Add Page</button>
        </>
      )}

      {account && (
        <>
          <div className="meta">{account.displayName || 'Page'} (ID {account.externalId}). Last check: {when(account.lastCheckedAt)}.</div>
          {!account.hasToken && (
            <div className="meta warn-text">
              The access token is missing. In Apps Script, open Project Settings, add the script property <code>{account.tokenName}</code> and paste the token as its value.
              <button className="linkbtn" onClick={() => { navigator.clipboard?.writeText(account.tokenName); setCopied(true); }}>{copied ? 'Copied' : 'Copy name'}</button>
            </div>
          )}
          {account.lastError && <div className="meta bad-text">{account.lastError}</div>}
          <div className="actions inline">
            <button className="btn secondary small" disabled={busy} onClick={() => run(() => checkAccount(account.id))}>Check connection</button>
            <button className="btn danger small" disabled={busy} onClick={() => { if (window.confirm('Remove this Page from ' + brand.name + '? Its saved token is deleted too.')) run(() => removeAccount(account.id)); }}>Remove</button>
          </div>
        </>
      )}
      {problem && <div className="error-box">{problem}</div>}
    </div>
  );
}
