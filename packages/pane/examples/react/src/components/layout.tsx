import { ReactNode } from 'react';
import yardMark from '../../../../assets/logo/yard-mark.svg?url';
import { Icon } from './actions';
import { AgentMark } from './feedback';
import { Breadcrumbs, Crumb } from './navigation';
import { Composer, Project } from './objects';
import { AgentKey, agentName, cx } from './types';

export interface AppShellProps {
  rail: ReactNode;
  sidebar?: ReactNode;
  main: ReactNode;
  /** Pass an AskPanel; the shell gives it the right column. */
  agentPanel?: ReactNode;
  statusbar?: ReactNode;
}

export function AppShell({ rail, sidebar, main, agentPanel, statusbar }: AppShellProps) {
  return (
    <div className={cx('p-shell', !!agentPanel && 'has-agent', !sidebar && 'no-side')}>
      {rail}
      {sidebar}
      {main}
      {agentPanel}
      {statusbar}
    </div>
  );
}

export function YardMark({ size = 28 }: { size?: number }) {
  return <img src={yardMark} width={size} height={size} alt="Yard" style={{ display: 'block', borderRadius: Math.min(5, size / 6) }} />;
}

export interface RailItem {
  id: string;
  label: string;
  icon: string;
  href: string;
  count?: number;
}

export function Rail({ items, current, foot }: { items: RailItem[]; current: string; foot?: ReactNode }) {
  return (
    <nav className="p-rail" aria-label="Apps">
      <a className="p-appmark" href="#gallery" aria-label="Yard">
        <img src={yardMark} alt="" />
      </a>
      {items.map((it) => (
        <a key={it.id} className="p-rail-btn" href={it.href} title={it.label} aria-label={it.label} aria-current={it.id === current ? 'page' : undefined}>
          <Icon name={it.icon} />
          {it.count ? <span className="p-count">{it.count}</span> : null}
        </a>
      ))}
      {foot && <div className="p-rail-foot">{foot}</div>}
    </nav>
  );
}

export interface SidebarProps {
  org: { name: string; initials: string };
  project: Project & { name: string };
  children: ReactNode;
  foot?: ReactNode;
}

export function Sidebar({ org, project, children, foot }: SidebarProps) {
  return (
    <aside className="p-sidebar">
      <div className="p-side-head">
        <button type="button" className="p-ws">
          <span className="p-avatar sm p-hue5 p-orgmark">{org.initials}</span>
          {org.name}
          <Icon name="chevrons-up-down" />
        </button>
        <button type="button" className="p-ib sm" aria-label="New">
          <Icon name="square-pen" />
        </button>
      </div>
      <div className="p-side-scope">
        <button type="button" className="p-scope">
          <span className={`p-pdot p-hue${project.hue}`} />
          <span className="p-scope-name">{project.name}</span>
          <span className="p-scope-key">{project.key}</span>
          <Icon name="chevron-down" />
        </button>
      </div>
      {children}
      {foot && <div className="p-side-foot">{foot}</div>}
    </aside>
  );
}

export interface TopBarProps {
  title?: ReactNode;
  count?: number;
  crumbs?: Crumb[];
  center?: ReactNode;
  /** The Ask button goes last. */
  actions?: ReactNode;
}

export function TopBar({ title, count, crumbs, center, actions }: TopBarProps) {
  return (
    <div className="p-main-head">
      {crumbs && <Breadcrumbs items={crumbs} />}
      {title && (
        <div className="p-main-title">
          {title}
          {count !== undefined && <span className="p-count muted">{count}</span>}
        </div>
      )}
      {center}
      {actions && <div className="p-main-actions">{actions}</div>}
    </div>
  );
}

export function Main({ head, children, scroll = true }: { head: ReactNode; children: ReactNode; scroll?: boolean }) {
  return (
    <section className="p-main">
      {head}
      {scroll ? <div className="p-main-body">{children}</div> : children}
    </section>
  );
}

export function StatusBar({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <footer className="p-statusbar">
      {children}
      {right && <span className="p-right">{right}</span>}
    </footer>
  );
}

export function StatusItem({ icon, tone, children }: { icon: string; tone?: 'ok' | 'warn' | 'err'; children: ReactNode }) {
  return (
    <span className={cx('p-status-item', tone)}>
      <Icon name={icon} />
      {children}
    </span>
  );
}

export interface AskPanelProps {
  agent: AgentKey;
  account: string;
  context?: ReactNode;
  children: ReactNode;
  composerExtra?: ReactNode;
  onClose: () => void;
}

export function AskPanel({ agent, account, context, children, composerExtra, onClose }: AskPanelProps) {
  return (
    <aside className="p-askpanel" aria-label={`Ask ${agentName[agent]}`}>
      <div className="p-askpanel-head">
        <span className="p-askpanel-who">
          <AgentMark agent={agent} size="sm" />
          {agentName[agent]}
          <small>{account}</small>
        </span>
        <button type="button" className="p-ib sm" aria-label="New chat">
          <Icon name="square-pen" />
        </button>
        <button type="button" className="p-ib sm" aria-label="Close" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      {context && <div className="p-askpanel-ctx">{context}</div>}
      <div className="p-askpanel-body">{children}</div>
      <Composer placeholder={`Ask ${agentName[agent]} about this...`}>{composerExtra}</Composer>
    </aside>
  );
}

export interface PhoneTab {
  icon: string;
  label: string;
  active?: boolean;
}

export function PhoneShell({ title, children, tabs }: { title: string; children: ReactNode; tabs?: PhoneTab[] }) {
  return (
    <div className="p-phone">
      <div className="p-topbar">
        <span className="p-topbar-title">{title}</span>
      </div>
      <div className="p-phone-body">{children}</div>
      {tabs && (
        <nav className="p-tabbar">
          {tabs.map((t) => (
            <a key={t.label} href="#" className="p-tabbar-item" aria-current={t.active ? 'page' : undefined} onClick={(e) => e.preventDefault()}>
              <Icon name={t.icon} />
              {t.label}
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}
