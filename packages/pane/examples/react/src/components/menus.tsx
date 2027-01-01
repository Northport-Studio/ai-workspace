import { ReactNode, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './actions';
import { cx } from './types';

export interface MenuItemData {
  id: string;
  label?: string;
  icon?: string;
  /** Replaces the icon slot, e.g. an agent mark. */
  lead?: ReactNode;
  /** Muted text right after the label, e.g. " - Team Max". */
  sub?: string;
  shortcut?: string;
  danger?: boolean;
  /** true or false makes the row checkable; radio picks the dot style. */
  checked?: boolean;
  radio?: boolean;
  disabled?: boolean;
  meta?: string;
  separator?: boolean;
  heading?: boolean;
}

const focusable = 'button, a[href], input, [tabindex]';
const pickable = (i: MenuItemData) => !i.separator && !i.heading && !i.disabled;

function MenuRows({ items, active = -1, onHover, onChoose }: { items: MenuItemData[]; active?: number; onHover?: (i: number) => void; onChoose?: (item: MenuItemData) => void }) {
  return (
    <>
      {items.map((item, i) => {
        if (item.separator) return <div key={item.id} className="p-msep" role="separator" />;
        if (item.heading) return <div key={item.id} className="p-mhead">{item.label}</div>;
        const checkable = item.checked !== undefined;
        return (
          <div
            key={item.id}
            className={cx('p-mi', item.danger && 'danger', i === active && 'is-active')}
            role={checkable ? (item.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem'}
            aria-checked={checkable ? item.checked : undefined}
            aria-disabled={item.disabled || undefined}
            onMouseEnter={() => onHover?.(i)}
            onClick={() => onChoose?.(item)}
          >
            {checkable && <span className="p-mcheck">{!item.radio && <Icon name="check" />}</span>}
            {item.lead ?? (item.icon && <Icon name={item.icon} />)}
            {item.label}
            {item.sub && <span className="p-acct">{item.sub}</span>}
            {item.shortcut && <span className="p-shortcut">{item.shortcut}</span>}
            {item.meta && <span className="p-mi-meta">{item.meta}</span>}
          </div>
        );
      })}
    </>
  );
}

export interface MenuPopupProps {
  anchorRef: RefObject<HTMLElement>;
  open: boolean;
  items: MenuItemData[];
  onSelect: (id: string) => void;
  onClose: () => void;
  align?: 'start' | 'end';
  className?: string;
}

export function MenuPopup({ anchorRef, open, items, onSelect, onClose, align = 'start', className }: MenuPopupProps) {
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const [active, setActive] = useState(-1);

  useLayoutEffect(() => {
    if (!open || !anchorRef.current || !menu.current) return;
    const a = anchorRef.current.getBoundingClientRect();
    const w = menu.current.offsetWidth;
    const h = menu.current.offsetHeight;
    const left = Math.max(8, Math.min(align === 'end' ? a.right - w : a.left, window.innerWidth - w - 8));
    let top = a.bottom + 4;
    if (top + h > window.innerHeight - 8) top = Math.max(8, a.top - h - 4);
    setPos({ left, top });
    setActive(-1);
    menu.current.focus();
  }, [open, align, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menu.current?.contains(t) || anchorRef.current?.contains(t)) return;
      onClose();
    };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [open, onClose, anchorRef]);

  const close = () => {
    onClose();
    const a = anchorRef.current;
    const target = a?.matches(focusable) ? a : a?.querySelector<HTMLElement>(focusable);
    target?.focus();
  };

  const move = (dir: 1 | -1) => {
    const n = items.length;
    const from = active < 0 ? (dir > 0 ? -1 : n) : active;
    for (let step = 1; step <= n; step++) {
      const i = (((from + dir * step) % n) + n) % n;
      if (pickable(items[i])) {
        setActive(i);
        return;
      }
    }
  };

  const choose = (item: MenuItemData) => {
    if (!pickable(item)) return;
    onSelect(item.id);
    close();
  };

  return createPortal(
    <div
      ref={menu}
      className={cx('p-menu', open && 'is-open', className)}
      role="menu"
      tabIndex={-1}
      style={{ left: pos.left, top: pos.top }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') move(1);
        else if (e.key === 'ArrowUp') move(-1);
        else if (e.key === 'Escape' || e.key === 'Tab') close();
        else if ((e.key === 'Enter' || e.key === ' ') && active >= 0) choose(items[active]);
        else return;
        e.preventDefault();
      }}
    >
      <MenuRows items={items} active={active} onHover={setActive} onChoose={choose} />
    </div>,
    document.body,
  );
}

export interface MenuProps {
  /** Any focusable element; clicks on it toggle the menu. */
  trigger: ReactNode;
  items: MenuItemData[];
  onSelect: (id: string) => void;
  align?: 'start' | 'end';
  className?: string;
}

export function Menu({ trigger, items, onSelect, align = 'start', className }: MenuProps) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  return (
    <>
      <span
        ref={anchor}
        className="ex-trigger"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {trigger}
      </span>
      <MenuPopup anchorRef={anchor} open={open} items={items} align={align} className={className} onSelect={onSelect} onClose={() => setOpen(false)} />
    </>
  );
}

/** A menu drawn in place, for specimen pages. */
export function StaticMenu({ items, active, className }: { items: MenuItemData[]; active?: number; className?: string }) {
  return (
    <div className={cx('p-menu static', className)} role="menu">
      <MenuRows items={items} active={active} />
    </div>
  );
}
