import { useEffect, useState } from 'react';
import { cloudEnabled, getSession, onAuthChange } from './auth.js';
import SignIn from './screens/SignIn.jsx';
import useBrands from './useBrands.js';
import Dashboard from './screens/Dashboard.jsx';
import Brands from './screens/Brands.jsx';
import Approvals from './screens/Approvals.jsx';
import Calendar from './screens/Calendar.jsx';
import More from './screens/More.jsx';
import Icon from './Icon.jsx';

const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'home' },
  { id: 'brands', label: 'Brands', icon: 'grid' },
  { id: 'approvals', label: 'Approvals', icon: 'check' },
  { id: 'calendar', label: 'Calendar', icon: 'calendar' },
  { id: 'more', label: 'More', icon: 'more' },
];

const LAST_BRAND_KEY = 'brandpilot.selectedBrand';

function readLastBrand() {
  try {
    return localStorage.getItem(LAST_BRAND_KEY) || 'all';
  } catch {
    return 'all';
  }
}

// With Google configured, nothing shows until you are signed in.
export default function App() {
  const [session, setSession] = useState(getSession);
  useEffect(() => onAuthChange(() => setSession(getSession())), []);
  if (cloudEnabled() && !session) return <SignIn />;
  return <Main />;
}

function Main() {
  const [tab, setTab] = useState('dashboard');
  const [epoch, setEpoch] = useState(0); // bumps when you tap Try again, so cards reload too
  const { brands, loaded, error, reload, save, remove } = useBrands();
  // 'all' shows every brand. Otherwise one brand id: screens only show that brand's data.
  const [brandId, setBrandId] = useState(readLastBrand);

  // If the selected brand was deleted, fall back to all brands.
  useEffect(() => {
    if (loaded && brandId !== 'all' && !brands.some((b) => b.id === brandId)) setBrandId('all');
  }, [loaded, brands, brandId]);

  useEffect(() => {
    try {
      localStorage.setItem(LAST_BRAND_KEY, brandId);
    } catch {
      /* storage blocked: the choice just is not remembered */
    }
  }, [brandId]);

  const screens = {
    dashboard: <Dashboard brands={brands} loaded={loaded} brandId={brandId} refresh={epoch} onAddBrand={() => setTab('brands')} />,
    brands: <Brands brands={brands} loaded={loaded} save={save} remove={remove} />,
    approvals: <Approvals brands={brands} brandId={brandId} />,
    calendar: <Calendar brands={brands} brandId={brandId} />,
    more: <More brands={brands} brandId={brandId} reloadBrands={reload} />,
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brandline">
          <div className="logo">Brand<span>Pilot</span></div>
          <select
            className="switcher"
            aria-label="Choose brand"
            value={brandId}
            onChange={(e) => setBrandId(e.target.value)}
          >
            <option value="all">All brands</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
      </header>

      <main className="content">
        {error && (
          <div className="error-box">
            {error} <button className="linkbtn" onClick={() => { reload(); setEpoch((n) => n + 1); }}>Try again</button>
          </div>
        )}
        {screens[tab]}
      </main>

      <nav className="tabs" aria-label="Main">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={'tab' + (tab === t.id ? ' active' : '')}
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? 'page' : undefined}
          >
            <Icon name={t.icon} />
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
