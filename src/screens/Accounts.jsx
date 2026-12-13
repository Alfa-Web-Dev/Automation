import { useCallback, useEffect, useState } from 'react';
import { cloudEnabled } from '../auth.js';
import {
  checkAccount, getAutomation, listAccounts, removeAccount, saveAccount, setAutoDraft, setAutomation,
} from '../data/publishRepo.js';

const BASE = 'https://github.com/Alfa-Web-Dev/Automation/blob/main/docs/';
const KINDS = [
  { platform: 'facebook', label: 'Facebook Page', idLabel: 'Page ID', placeholder: 'For example 123456789012345', what: "this brand's Facebook Page", guide: BASE + 'phase-6-facebook-setup.md' },
  { platform: 'youtube', label: 'YouTube channel', idLabel: 'Channel ID', placeholder: 'Starts with UC', what: "this brand's YouTube channel", guide: BASE + 'phase-6b-youtube-setup.md' },
];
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
      <AutoDraftCard auto={auto} onChange={setAuto} />
      {shown.length === 0 && <div className="card">Add a brand first (Brands tab).</div>}
      {shown.map((b) => (
        <section className="group" key={b.id}>
          <div className="group-head"><div className="title">{b.name}</div></div>
          {KINDS.map((k) => (
            <AccountRow key={k.platform} kind={k} brand={b} account={(accounts || []).find((a) => a.brandId === b.id && a.platform === k.platform)} loaded={!!accounts} onChanged={load} />
          ))}
          <div className="card soon">
            <div className="row"><span className="title">Instagram</span><span className="chip">Next</span></div>
            <div className="meta">Instagram needs a public address for every image or video, so it comes later. Its drafts can still be approved.</div>
          </div>
        </section>
      ))}
    </>
  );
}

function AutoDraftCard({ auto, onChange }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  if (!auto) return null;
  async function toggle() {
    setBusy(true);
    setProblem('');
    try {
      onChange(await setAutoDraft(!auto.autoDraft));
    } catch (e) {
      setProblem(e.message);
    }
    setBusy(false);
  }
  return (
    <div className="card" data-testid="autodraft-card" style={{ marginTop: 12 }}>
      <div className="row">
        <span className="title">Auto-prepare drafts</span>
        <span className={'chip ' + (auto.autoDraft ? 'approved' : 'pending')}>{auto.autoDraft ? 'ON' : 'OFF'}</span>
      </div>
      <div className="meta">
        {auto.autoDraft
          ? 'New files in a brand\'s Drive folder get AI drafts for that brand\'s connected accounts. Drafts wait in Approvals. Nothing is approved or published without you.'
          : 'Off. When on, every new file you drop into a brand folder gets drafts prepared automatically, using your free AI quota.'}
      </div>
      <button className="btn secondary" disabled={busy} onClick={toggle}>{auto.autoDraft ? 'Turn off' : 'Turn on'}</button>
      {problem && <div className="error-box">{problem}</div>}
    </div>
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

function AccountRow({ kind, brand, account, loaded, onChanged }) {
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
        <span className="title">{kind.label}</span>
        {account && <span className={'chip ' + tone}>{text}</span>}
      </div>

      {!account && loaded && (
        <>
          <div className="meta">Enter the ID of {kind.what}. <a href={kind.guide} target="_blank" rel="noreferrer">Step-by-step guide</a></div>
          <label className="field"><span>{kind.idLabel}</span><input value={pageId} onChange={(e) => setPageId(e.target.value.trim())} placeholder={kind.placeholder} /></label>
          <button className="btn small" disabled={busy || !pageId} onClick={() => run(async () => { await saveAccount({ brandId: brand.id, platform: kind.platform, externalId: pageId }); setPageId(''); })}>Add {kind.label}</button>
        </>
      )}

      {account && (
        <>
          <div className="meta">{account.displayName || kind.label} (ID {account.externalId}). Last check: {when(account.lastCheckedAt)}.</div>
          {!account.hasToken && (
            <div className="meta warn-text">
              The access token is missing. In Apps Script, open Project Settings, add the script property <code>{account.tokenName}</code> and paste the token as its value.
              <button className="linkbtn" onClick={() => { navigator.clipboard?.writeText(account.tokenName); setCopied(true); }}>{copied ? 'Copied' : 'Copy name'}</button>
            </div>
          )}
          {account.lastError && <div className="meta bad-text">{account.lastError}</div>}
          <div className="actions inline">
            <button className="btn secondary small" disabled={busy} onClick={() => run(() => checkAccount(account.id))}>Check connection</button>
            <button className="btn danger small" disabled={busy} onClick={() => { if (window.confirm('Remove this account from ' + brand.name + '? Its saved token is deleted too.')) run(() => removeAccount(account.id)); }}>Remove</button>
          </div>
        </>
      )}
      {problem && <div className="error-box">{problem}</div>}
    </div>
  );
}
