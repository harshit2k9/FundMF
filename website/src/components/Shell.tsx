import type { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';

import { useIsMobile } from '../hooks/useMediaQuery';
import { useAuth } from '../lib/auth';
import { Brand } from './Brand';
import { DownloadApkButton } from './DownloadApk';
import { RiskDisclaimer } from './RiskDisclaimer';

export interface NavItem {
  to: string;
  label: string;
  icon: string;
  /** Match the path exactly (for section landing pages). */
  end?: boolean;
}

/**
 * Desktop: dark pine sidebar + paper content column.
 * Phone: compact top bar, page heading, bottom tab bar.
 */
export function Shell({
  items,
  title,
  subtitle,
  actions,
  children,
}: {
  items: NavItem[];
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const isMobile = useIsMobile();
  const { profile, user, signOut } = useAuth();
  const navigate = useNavigate();

  const identity = profile?.fullName || user?.email || '';
  const secondary = profile?.clientId || user?.email || '';

  if (isMobile) {
    return (
      <div className="m-shell">
        <header className="m-topbar">
          <Brand size={28} />
          <div className="row" style={{ gap: 6 }}>
            <DownloadApkButton className="btn btn-outline btn-sm" label="APK" />
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void signOut()}
            >
              Sign out
            </button>
          </div>
        </header>

        <main className="m-body">
          <div className="m-page-head">
            <div>
              <div className="m-page-title">{title}</div>
              {subtitle ? <div className="topbar-sub">{subtitle}</div> : null}
            </div>
            {actions}
          </div>
          {children}
          <div style={{ marginTop: 22 }}>
            <RiskDisclaimer onCanvas={false} />
          </div>
        </main>

        <nav className="m-bottomnav" aria-label="Main navigation">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `m-tab${isActive ? ' active' : ''}`}
            >
              <span className="side-icon" aria-hidden="true">
                {item.icon}
              </span>
              {item.label}
            </NavLink>
          ))}
        </nav>
      </div>
    );
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="side-brand">
          <Brand onDark to={user?.email ? '/' : '/'} />
        </div>

        <div className="side-label">Workspace</div>
        <nav className="side-nav" aria-label="Main navigation">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}
            >
              <span className="side-icon" aria-hidden="true">
                {item.icon}
              </span>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="side-foot">
          <DownloadApkButton className="btn btn-outline btn-sm btn-block" label="Android app" />
          <div className="side-user">
            {identity ? <div className="side-user-name">{identity}</div> : null}
            <div className="side-user-sub">{secondary}</div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              void signOut().then(() => navigate('/'));
            }}
          >
            <span className="side-icon" aria-hidden="true">
              ↩
            </span>
            Sign out
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div>
            <div className="topbar-title">{title}</div>
            {subtitle ? <div className="topbar-sub">{subtitle}</div> : null}
          </div>
          <div className="row wrap">{actions}</div>
        </header>
        <main className="page-body">{children}</main>
        <footer className="page-foot">
          <RiskDisclaimer onCanvas={false} />
        </footer>
      </div>
    </div>
  );
}

export const investorNav: NavItem[] = [
  { to: '/dashboard', label: 'Overview', icon: '◈', end: true },
  { to: '/transactions', label: 'Transactions', icon: '≡' },
  { to: '/reports', label: 'Reports', icon: '▤' },
  { to: '/profile', label: 'Profile', icon: '○' },
];

export const adminNav: NavItem[] = [
  { to: '/admin', label: 'Overview', icon: '◈', end: true },
  { to: '/admin/clients', label: 'Clients', icon: '☰' },
  { to: '/admin/sync', label: 'Statement sync', icon: '⟳' },
  { to: '/admin/reports', label: 'Reports', icon: '▤' },
];
