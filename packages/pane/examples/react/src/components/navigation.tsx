import { Fragment, ReactNode } from 'react';
import { Icon } from './actions';
import { cx, Hue } from './types';

export interface TabItem {
  value: string;
  label: string;
  icon?: string;
  count?: number;
}

export function Tabs({ items, value, onChange }: { items: TabItem[]; value: string; onChange: (v: string) => void }) {
  return (
    <div
      className="p-tabs"
      role="tablist"
      onKeyDown={(e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const at = items.findIndex((t) => t.value === value);
        const next = items[(at + (e.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length];
        onChange(next.value);
      }}
    >
      {items.map((t) => (
        <button key={t.value} type="button" className="p-tab" role="tab" aria-selected={t.value === value} tabIndex={t.value === value ? 0 : -1} onClick={() => onChange(t.value)}>
          {t.icon && <Icon name={t.icon} />}
          {t.label}
          {t.count !== undefined && <span className="p-count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export interface SidebarItemProps {
  label: string;
  icon?: string;
  count?: number;
  strong?: boolean;
  active?: boolean;
  /** Project hue: draws a project dot instead of an icon. */
  dot?: Hue;
  onPress?: () => void;
}

export function SidebarItem({ label, icon, count, strong, active, dot, onPress }: SidebarItemProps) {
  return (
    <a
      href="#"
      className="p-nav-item"
      aria-current={active ? 'page' : undefined}
      onClick={(e) => {
        e.preventDefault();
        onPress?.();
      }}
    >
      {dot ? <span className={`p-pdot p-hue${dot}`} /> : icon && <Icon name={icon} />}
      <span className="p-nav-label">{label}</span>
      {count !== undefined && <span className={cx('p-nav-count', strong && 'strong')}>{count}</span>}
    </a>
  );
}

export function SidebarNav({ children }: { children: ReactNode }) {
  return <nav className="p-nav">{children}</nav>;
}

export function SideLabel({ children }: { children: ReactNode }) {
  return <div className="p-side-label">{children}</div>;
}

export interface Crumb {
  label: ReactNode;
  href?: string;
}

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav className="p-crumbs" aria-label="Breadcrumbs">
      {items.map((c, i) => (
        <Fragment key={i}>
          {i > 0 && <Icon name="chevron-right" />}
          {c.href ? <a href={c.href}>{c.label}</a> : <span>{c.label}</span>}
        </Fragment>
      ))}
    </nav>
  );
}
