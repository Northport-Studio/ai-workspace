import { CSSProperties, Fragment, KeyboardEvent, ReactNode, useEffect, useRef } from 'react';
import { Icon } from './actions';
import { Checkbox } from './inputs';
import { cx } from './types';

/** Arrow keys move the selection by clicking the next row, so every row keeps one onPress path. */
function arrowSelect(e: KeyboardEvent<HTMLElement>, rowSelector: string) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(rowSelector));
  if (!rows.length) return;
  e.preventDefault();
  const at = rows.findIndex((r) => r.classList.contains('is-selected'));
  const next = rows[Math.max(0, Math.min(rows.length - 1, at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)))];
  next.click();
  next.scrollIntoView({ block: 'nearest' });
}

export interface ListProps {
  children: ReactNode;
  selectable?: boolean;
  lined?: boolean;
  /** Draw the focused look without real focus, for specimens. */
  focus?: boolean;
  className?: string;
  label?: string;
  autoFocus?: boolean;
}

export function List({ children, selectable, lined, focus, className, label, autoFocus }: ListProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);
  return (
    <div
      ref={ref}
      className={cx('p-list', lined && 'lined', focus && 'is-focus', className)}
      role="listbox"
      aria-label={label}
      tabIndex={selectable ? 0 : undefined}
      onKeyDown={selectable ? (e) => arrowSelect(e, '.p-row') : undefined}
    >
      {children}
    </div>
  );
}

export interface ListRowProps {
  title?: ReactNode;
  sub?: ReactNode;
  icon?: string;
  tint?: string;
  /** Replaces the icon, e.g. an avatar. */
  lead?: ReactNode;
  meta?: ReactNode;
  trailing?: ReactNode;
  selected?: boolean;
  focused?: boolean;
  checked?: boolean;
  /** Multi-line content; replaces title and sub. */
  children?: ReactNode;
  className?: string;
  onPress?: () => void;
}

export function ListRow({ title, sub, icon, tint, lead, meta, trailing, selected, focused, checked, children, className, onPress }: ListRowProps) {
  return (
    <div
      className={cx('p-row', selected && 'is-selected', focused && 'is-hover', checked && 'is-checked', className)}
      role="option"
      aria-selected={!!selected}
      onClick={onPress}
    >
      {lead ?? (icon && <Icon name={icon} tint={tint} />)}
      {children ??
        (sub ? (
          <div className="p-row-main">
            <span className="p-row-title">{title}</span>
            <span className="p-row-sub">{sub}</span>
          </div>
        ) : (
          <span className="p-row-title">{title}</span>
        ))}
      {meta !== undefined && <span className="p-row-meta">{meta}</span>}
      {trailing}
    </div>
  );
}

export function GroupHead({ children }: { children: ReactNode }) {
  return <div className="p-group-head">{children}</div>;
}

export interface TableColumn {
  key: string;
  label: string;
  width?: number;
  align?: 'left' | 'right';
  sortable?: boolean;
}

export type TableRowData = { id: string } & Record<string, ReactNode>;

export interface TableSort {
  key: string;
  dir: 'asc' | 'desc';
}

export interface TableProps {
  columns: TableColumn[];
  rows: TableRowData[];
  selected?: string[];
  sort?: TableSort;
  onSort?: (s: TableSort) => void;
  onSelect?: (ids: string[]) => void;
  checkboxes?: boolean;
}

export function Table({ columns, rows, selected = [], sort, onSort, onSelect, checkboxes }: TableProps) {
  const toggle = (id: string) => onSelect?.(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  return (
    <table className="p-table" tabIndex={0} onKeyDown={(e) => arrowSelect(e, 'tbody tr')}>
      <colgroup>
        {checkboxes && <col style={{ width: 34 }} />}
        {columns.map((c) => (
          <col key={c.key} style={c.width ? { width: c.width } : undefined} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {checkboxes && (
            <th className="chk">
              <Checkbox
                checked={rows.length > 0 && selected.length === rows.length}
                indeterminate={selected.length > 0 && selected.length < rows.length}
                onChange={(v) => onSelect?.(v ? rows.map((r) => r.id) : [])}
              />
            </th>
          )}
          {columns.map((c) => {
            const active = sort?.key === c.key;
            return (
              <th
                key={c.key}
                className={cx(c.align === 'right' && 'r')}
                data-sort={c.sortable ? c.key : undefined}
                aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                onClick={c.sortable ? () => onSort?.({ key: c.key, dir: active && sort!.dir === 'asc' ? 'desc' : 'asc' }) : undefined}
              >
                {c.label}
                {c.sortable && <Icon name="arrow-up" className="p-sort" />}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className={cx(selected.includes(r.id) && 'is-selected')} onClick={() => onSelect?.([r.id])}>
            {checkboxes && (
              <td className="chk" onClick={(e) => e.stopPropagation()}>
                <Checkbox checked={selected.includes(r.id)} onChange={() => toggle(r.id)} />
              </td>
            )}
            {columns.map((c) => (
              <td key={c.key} className={cx(c.align === 'right' && 'r')}>
                {r[c.key]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface TreeNode {
  id: string;
  label: string;
  icon?: string;
  children?: TreeNode[];
}

export interface TreeProps {
  nodes: TreeNode[];
  expanded: string[];
  selected?: string;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
}

export function Tree({ nodes, expanded, selected, onToggle, onSelect }: TreeProps) {
  const visible: TreeNode[] = [];
  const walk = (list: TreeNode[]) =>
    list.forEach((n) => {
      visible.push(n);
      if (n.children && expanded.includes(n.id)) walk(n.children);
    });
  walk(nodes);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = visible.findIndex((n) => n.id === selected);
    const cur = visible[at];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const next = visible[Math.max(0, Math.min(visible.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) onSelect(next.id);
    } else if (cur?.children && e.key === 'ArrowRight' && !expanded.includes(cur.id)) onToggle(cur.id);
    else if (cur?.children && e.key === 'ArrowLeft' && expanded.includes(cur.id)) onToggle(cur.id);
    else return;
    e.preventDefault();
  };

  const render = (list: TreeNode[], lvl: number): ReactNode =>
    list.map((n) => {
      const open = expanded.includes(n.id);
      return (
        <Fragment key={n.id}>
          <div
            className={cx('p-row', n.id === selected && 'is-selected')}
            role="treeitem"
            aria-selected={n.id === selected}
            aria-expanded={n.children ? open : undefined}
            style={{ '--lvl': lvl } as CSSProperties}
            onClick={() => onSelect(n.id)}
          >
            <span
              className="p-tw"
              onClick={(e) => {
                e.stopPropagation();
                onToggle(n.id);
              }}
            >
              <Icon name="chevron-right" />
            </span>
            <Icon name={n.icon ?? (n.children ? 'folder' : 'file')} className={n.children && !n.icon ? 'folder' : undefined} />
            <span className="p-row-title">{n.label}</span>
          </div>
          {n.children && (
            <div className="p-tree-group" role="group">
              {render(n.children, lvl + 1)}
            </div>
          )}
        </Fragment>
      );
    });

  return (
    <div className="p-tree" role="tree" tabIndex={0} onKeyDown={onKey}>
      {render(nodes, 0)}
    </div>
  );
}
