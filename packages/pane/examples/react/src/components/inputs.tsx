import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './actions';
import { MenuPopup } from './menus';
import { cx } from './types';

export interface TextFieldProps {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  icon?: string;
  disabled?: boolean;
  multiline?: boolean;
}

export function TextField({ label, value, onChange, placeholder, hint, error, icon, disabled, multiline }: TextFieldProps) {
  const id = useId();
  return (
    <div className="p-field">
      {label && (
        <label className="p-field-label" htmlFor={id}>
          {label}
        </label>
      )}
      <label className={cx('p-input', multiline && 'area', error && 'is-error')}>
        {icon && <Icon name={icon} />}
        {multiline ? (
          <textarea id={id} value={value} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
        ) : (
          <input id={id} value={value} placeholder={placeholder} disabled={disabled} aria-invalid={!!error || undefined} onChange={(e) => onChange(e.target.value)} />
        )}
      </label>
      {error ? (
        <div className="p-field-error">
          <Icon name="circle-alert" />
          {error}
        </div>
      ) : (
        hint && <div className="p-field-hint">{hint}</div>
      )}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export function Select({ label, options, value, onChange, disabled }: { label?: string; options: SelectOption[]; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const current = options.find((o) => o.value === value);
  const trigger = (
    <button
      ref={btn}
      type="button"
      className="p-select"
      disabled={disabled}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={() => setOpen((o) => !o)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setOpen(true);
        }
      }}
    >
      <span className="p-select-value">{current?.label}</span>
      <Icon name="chevrons-up-down" />
    </button>
  );
  return (
    <>
      {label ? (
        <div className="p-field">
          <span className="p-field-label">{label}</span>
          {trigger}
        </div>
      ) : (
        trigger
      )}
      <MenuPopup
        anchorRef={btn}
        open={open}
        items={options.map((o) => ({ id: o.value, label: o.label, checked: o.value === value, radio: true }))}
        onSelect={onChange}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

export function Checkbox({ checked, onChange, label, indeterminate, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; indeterminate?: boolean; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate;
  }, [indeterminate]);
  return (
    <label className="p-check">
      <input ref={ref} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="p-box" />
      {label}
    </label>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <label className="p-switch">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="p-track" />
      {label}
    </label>
  );
}

export interface SearchToken {
  key: string;
  value: string;
}

export interface SearchFieldProps {
  value: string;
  onChange: (v: string) => void;
  tokens?: SearchToken[];
  onRemoveToken?: (t: SearchToken) => void;
  placeholder?: string;
  shortcut?: string;
  size?: 'sm' | 'md';
}

export function SearchField({ value, onChange, tokens = [], onRemoveToken, placeholder = 'Search', shortcut, size = 'md' }: SearchFieldProps) {
  return (
    <label className={cx('p-search', size === 'sm' && 'sm')}>
      <Icon name="search" />
      {tokens.map((t) => (
        <span key={t.key + t.value} className="p-token">
          <span className="p-tk-op">{t.key}:</span>
          <b>{t.value}</b>
          <button type="button" aria-label={`Remove ${t.key} filter`} onClick={() => onRemoveToken?.(t)}>
            <Icon name="x" />
          </button>
        </span>
      ))}
      <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {shortcut && <kbd className="p-kbd">{shortcut}</kbd>}
    </label>
  );
}
