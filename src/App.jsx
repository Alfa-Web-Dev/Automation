import { useState } from 'react';
import { brands } from './data/placeholder.js';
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

export default function App() {
  const [tab, setTab] = useState('dashboard');
  // 'all' shows every brand. Otherwise one brand id: screens only show that brand's data.
  const [brandId, setBrandId] = useState('all');

  const screens = {
    dashboard: <Dashboard brandId={brandId} />,
    brands: <Brands />,
    approvals: <Approvals brandId={brandId} />,
    calendar: <Calendar brandId={brandId} />,
    more: <More />,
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

      <main className="content">{screens[tab]}</main>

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
