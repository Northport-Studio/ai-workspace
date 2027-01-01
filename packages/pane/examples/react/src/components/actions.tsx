import { ButtonHTMLAttributes, ReactNode, useRef, useState } from 'react';
import sprite from '../../../../assets/icons/icons.svg?url';
import { MenuItemData, MenuPopup } from './menus';
import { cx, IconSize, Size } from './types';

export interface IconProps {
  name: string;
  size?: IconSize;
  tint?: string;
  spin?: boolean;
  className?: string;
}

export function Icon({ name, size = 'md', tint, spin, className }: IconProps) {
  return (
    <svg className={cx('p-i', size !== 'md' && size, tint && 'o-' + tint, spin && 'spin', className)} aria-hidden="true">
      <use href={`${sprite}#i-${name}`} />
    </svg>
  );
}

export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'danger' | 'dangerGhost';

const variantClass: Record<ButtonVariant, string> = {
  default: '',
  primary: 'primary',
  ghost: 'ghost',
  danger: 'danger',
  dangerGhost: 'danger-ghost',
};

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  variant?: ButtonVariant;
  size?: Size;
  icon?: string;
  /** Renders a square icon button; the string is its accessible label. */
  iconOnly?: string;
  loading?: boolean;
  pressed?: boolean;
  onPress?: () => void;
  children?: ReactNode;
}

export function Button({ variant = 'default', size = 'md', icon, iconOnly, loading, pressed, onPress, onClick, className, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx('p-btn', variantClass[variant], size !== 'md' && size, iconOnly && 'icon', loading && 'is-loading', className)}
      aria-pressed={pressed}
      aria-label={iconOnly}
      title={iconOnly}
      onClick={(e) => {
        onClick?.(e);
        onPress?.();
      }}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export interface SplitButtonProps {
  label: ReactNode;
  icon?: string;
  variant?: ButtonVariant;
  size?: Size;
  items: MenuItemData[];
  onPress: () => void;
  onSelect: (id: string) => void;
  className?: string;
}

export function SplitButton({ label, icon, variant = 'default', size = 'md', items, onPress, onSelect, className }: SplitButtonProps) {
  const [open, setOpen] = useState(false);
  const caret = useRef<HTMLButtonElement>(null);
  return (
    <div className={cx('p-split', size === 'sm' && 'sm', className)}>
      <Button variant={variant} size={size} icon={icon} onPress={onPress}>
        {label}
      </Button>
      <button
        ref={caret}
        type="button"
        className={cx('p-btn caret', variantClass[variant], size !== 'md' && size)}
        aria-label="More options"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="chevron-down" />
      </button>
      <MenuPopup anchorRef={caret} open={open} items={items} align="end" onClose={() => setOpen(false)} onSelect={onSelect} />
    </div>
  );
}

export interface SegmentedOption {
  value: string;
  label: string;
  icon?: string;
}

export function Segmented({ options, value, onChange, size = 'md' }: { options: SegmentedOption[]; value: string; onChange: (v: string) => void; size?: 'sm' | 'md' }) {
  return (
    <div className={cx('p-seg', size === 'sm' && 'sm')} role="group">
      {options.map((o) => (
        <button key={o.value} type="button" className="p-seg-item" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.icon && <Icon name={o.icon} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toolbar({ children, plain }: { children: ReactNode; plain?: boolean }) {
  return (
    <div className={cx('p-toolbar', plain && 'plain')} role="toolbar">
      {children}
    </div>
  );
}

export function ToolbarSeparator() {
  return <span className="p-vsep" />;
}

export interface ToolbarButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon?: string;
  /** Icon-only button; the string is its accessible label. */
  iconOnly?: string;
  pressed?: boolean;
  size?: 'sm' | 'md';
  onPress?: () => void;
  children?: ReactNode;
}

export function ToolbarButton({ icon, iconOnly, pressed, size = 'md', onPress, onClick, className, children, ...rest }: ToolbarButtonProps) {
  return (
    <button
      type="button"
      className={cx(iconOnly ? 'p-ib' : 'p-tbtn', size === 'sm' && 'sm', className)}
      aria-pressed={pressed}
      aria-label={iconOnly}
      title={iconOnly}
      onClick={(e) => {
        onClick?.(e);
        onPress?.();
      }}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
