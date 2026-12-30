import { createContext, CSSProperties, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Icon } from './actions';
import { agentGlyph, AgentKey, cx, Hue, Tone } from './types';

const toneClass: Record<Tone, string> = { neutral: '', accent: 'accent', info: 'accent', success: 'success', warning: 'warning', danger: 'danger' };

export function Badge({ tone = 'neutral', outline, children }: { tone?: Tone; outline?: boolean; children: ReactNode }) {
  return <span className={cx('p-badge', toneClass[tone], outline && 'outline')}>{children}</span>;
}

export function Count({ value, tone }: { value: number; tone?: 'muted' | 'danger' }) {
  return <span className={cx('p-count', tone)}>{value}</span>;
}

const dotClass: Record<Tone, string> = { neutral: 'idle', accent: 'accent', info: 'accent', success: 'ok', warning: 'warning', danger: 'danger' };

export function StatusDot({ tone }: { tone: Tone }) {
  return <span className={cx('p-status', dotClass[tone])} />;
}

export function Avatar({ initials, hue, size = 'md' }: { initials: string; hue: Hue; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  return <span className={cx('p-avatar', size !== 'md' && size, `p-hue${hue}`)}>{initials}</span>;
}

export function AgentMark({ agent, size = 'md' }: { agent: AgentKey; size?: 'sm' | 'md' | 'lg' }) {
  return <span className={cx('p-avatar agent', `ag-${agent}`, size !== 'md' && size)}>{agentGlyph[agent]}</span>;
}

type AlertTone = 'info' | 'success' | 'warning' | 'danger';
export const toneIcon: Record<AlertTone, string> = { info: 'info', success: 'circle-check', warning: 'triangle-alert', danger: 'octagon-alert' };

export function Alert({ tone, title, children, action }: { tone: AlertTone; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={cx('p-alert', tone)} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={toneIcon[tone]} />
      <div className="p-alert-body">
        <div className="p-alert-title">{title}</div>
        {children && <div className="p-alert-text">{children}</div>}
        {action && <div className="p-alert-actions">{action}</div>}
      </div>
    </div>
  );
}

export interface ToastProps {
  tone?: AlertTone;
  title: ReactNode;
  action?: { label: string; onPress: () => void };
  onDismiss: () => void;
}

export function Toast({ tone = 'info', title, action, onDismiss }: ToastProps) {
  return (
    <div className={cx('p-toast', tone)} role="status">
      <Icon name={toneIcon[tone]} />
      <span className="p-toast-text">{title}</span>
      {action && (
        <button type="button" className="p-toast-action" onClick={action.onPress}>
          {action.label}
        </button>
      )}
      <button type="button" className="p-toast-close" aria-label="Dismiss" onClick={onDismiss}>
        <Icon name="x" />
      </button>
    </div>
  );
}

interface ToastEntry extends Omit<ToastProps, 'onDismiss'> {
  id: number;
}

const ToastContext = createContext<(t: Omit<ToastProps, 'onDismiss'>) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (t: Omit<ToastProps, 'onDismiss'>) => {
      const id = next.current++;
      setToasts((all) => [...all.slice(-2), { ...t, id }]);
      window.setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="p-toasts" aria-live="polite">
        {toasts.map(({ id, ...t }) => (
          <Toast key={id} {...t} onDismiss={() => dismiss(id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export interface DialogProps {
  open: boolean;
  title: string;
  children: ReactNode;
  actions: ReactNode;
  onClose: () => void;
  icon?: { name: string; tone: AlertTone };
  alert?: boolean;
}

export function Dialog({ open, title, children, actions, onClose, icon, alert }: DialogProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('.p-dialog-foot .p-btn:last-child')?.focus();
    return () => back?.focus();
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="p-scrim is-open" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        className="p-dialog"
        role={alert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-label={title}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <div className="p-dialog-head">
          {icon && (
            <span className={cx('p-dialog-icon', icon.tone)}>
              <Icon name={icon.name} />
            </span>
          )}
          <h2 className="p-dialog-title">{title}</h2>
        </div>
        <div className={cx('p-dialog-body', icon && 'indent')}>{children}</div>
        <div className="p-dialog-foot">{actions}</div>
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDelete({ open, name, onConfirm, onCancel }: { open: boolean; name: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Dialog
      open={open}
      alert
      title={`Delete ${name}?`}
      icon={{ name: 'trash-2', tone: 'danger' }}
      onClose={onCancel}
      actions={
        <>
          <Button onPress={onCancel}>Cancel</Button>
          <Button variant="danger" onPress={onConfirm}>
            Delete {name}
          </Button>
        </>
      }
    >
      <p>
        <strong>{name}</strong> and its history are removed for everyone in the project. This cannot be undone.
      </p>
    </Dialog>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: string; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="p-empty">
      <div className="p-empty-icon">
        <Icon name={icon} />
      </div>
      <div className="p-empty-title">{title}</div>
      {body && <div className="p-empty-text">{body}</div>}
      {action && <div className="p-empty-actions">{action}</div>}
    </div>
  );
}

export function Spinner({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  return <span className={cx('p-spinner', size !== 'md' && size)} role="progressbar" aria-label="Loading" />;
}

export function Skeleton({ width, height, shape }: { width: number | string; height?: number; shape?: 'text' | 'title' | 'circle' }) {
  return <span className={cx('p-skel', shape)} style={{ width, height }} />;
}

export function Progress({ value, tone }: { value: number; tone?: 'success' | 'warning' | 'danger' }) {
  return (
    <div className={cx('p-progress', tone)} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} style={{ '--v': `${value}%` } as CSSProperties}>
      <span />
    </div>
  );
}

export function Tooltip({ label, shortcut, children }: { label: string; shortcut?: string; children: ReactNode }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const timer = useRef(0);
  const show = (el: HTMLElement) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const r = el.getBoundingClientRect();
      setAt({ left: r.left, top: r.bottom + 6 });
    }, 450);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setAt(null);
  };
  return (
    <span className="ex-trigger" onMouseEnter={(e) => show(e.currentTarget)} onMouseLeave={hide} onFocus={(e) => show(e.currentTarget)} onBlur={hide}>
      {children}
      {at &&
        createPortal(
          <div className="p-tooltip" role="tooltip" style={at}>
            {label}
            {shortcut && <span className="p-shortcut">{shortcut}</span>}
          </div>,
          document.body,
        )}
    </span>
  );
}
