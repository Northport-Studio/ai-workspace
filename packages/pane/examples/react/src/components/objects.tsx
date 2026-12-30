import { ReactNode, useRef, useState } from 'react';
import { Button, Icon } from './actions';
import { AgentMark } from './feedback';
import { MenuItemData, MenuPopup } from './menus';
import { AgentAccount, AgentKey, agentName, BundleType, cx, Hue, ObjectType } from './types';

export function Card({ title, actions, children, footer, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; footer?: ReactNode; className?: string }) {
  return (
    <div className={cx('p-card', className)}>
      {title && (
        <div className="p-card-head">
          {title}
          {actions}
        </div>
      )}
      <div className="p-card-body">{children}</div>
      {footer && <div className="p-card-foot">{footer}</div>}
    </div>
  );
}

export const objectIcon: Record<ObjectType, string> = {
  issue: 'circle-dot',
  doc: 'file-text',
  file: 'file',
  message: 'message-square',
  prototype: 'frame',
  person: 'user',
  run: 'activity',
  test: 'flask-conical',
};

export interface Project {
  key: string;
  hue: Hue;
}

export function ProjectTag({ project }: { project: Project }) {
  return (
    <span className="p-proj">
      <span className={`p-pdot p-hue${project.hue}`} />
      {project.key}
    </span>
  );
}

export function ObjectChip({ type, id, title, project, icon }: { type: ObjectType; id?: string; title: string; project?: Project; icon?: string }) {
  return (
    <a className="p-chip" data-type={type} href="#" draggable onClick={(e) => e.preventDefault()}>
      <Icon name={icon ?? objectIcon[type]} />
      {id && (
        <span className="p-chip-id">
          {project && <span className={`p-pdot p-hue${project.hue}`} />}
          {id}
        </span>
      )}
      <ChipTitle title={title} />
    </a>
  );
}

const bundle: Record<BundleType, { icon: string; ext: string }> = {
  doc: { icon: 'file-text', ext: '.ydoc' },
  proto: { icon: 'frame', ext: '.yproto' },
  item: { icon: 'circle-dot', ext: '.item' },
  flow: { icon: 'workflow', ext: '.flow' },
};

export function BundleName({ type, name }: { type: BundleType; name: string }) {
  return (
    <span className="p-bundle" data-type={type}>
      <Icon name={bundle[type].icon} />
      <span className="p-bundle-name">{name}</span>
      <span className="p-ext">{bundle[type].ext}</span>
    </span>
  );
}

export function AskButton({ agent, label, pressed, onPress }: { agent: AgentKey; label?: string; pressed: boolean; onPress: () => void }) {
  return (
    <Button variant="ghost" className="p-ask" pressed={pressed} onPress={onPress}>
      <AgentMark agent={agent} size="sm" />
      {label ?? `Ask ${agentName[agent]}`}
      <kbd className="p-kbd">Cmd+J</kbd>
    </Button>
  );
}

export interface AccountChoice {
  agent: AgentKey;
  account: string;
}

const choiceId = (c: AccountChoice) => `${c.agent}/${c.account}`;

export function accountItems(accounts: AgentAccount[], value: AccountChoice): MenuItemData[] {
  return accounts.map((a) => ({
    id: choiceId(a),
    lead: <AgentMark agent={a.agent} size="sm" />,
    label: agentName[a.agent],
    sub: ` - ${a.account}`,
    meta: a.owner,
    radio: true,
    checked: a.agent === value.agent && a.account === value.account,
  }));
}

function useAccountMenu(accounts: AgentAccount[], value: AccountChoice, onPick: (c: AccountChoice) => void) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const menu = (
    <MenuPopup
      anchorRef={anchor}
      open={open}
      className="p-model-menu"
      items={accountItems(accounts, value)}
      onClose={() => setOpen(false)}
      onSelect={(id) => {
        const a = accounts.find((x) => choiceId(x) === id);
        if (a) onPick({ agent: a.agent, account: a.account });
      }}
    />
  );
  return { open, toggle: () => setOpen((o) => !o), anchor, menu };
}

export interface StartWorkProps {
  agent: AgentKey;
  account: string;
  accounts: AgentAccount[];
  onStart: () => void;
  onPick: (c: AccountChoice) => void;
}

/** The only way work starts: an explicit press. Moving a card never starts an agent. */
export function StartWork({ agent, account, accounts, onStart, onPick }: StartWorkProps) {
  const m = useAccountMenu(accounts, { agent, account }, onPick);
  return (
    <div className="p-split sm p-startwork">
      <button type="button" className="p-btn sm" onClick={onStart}>
        <Icon name="play" />
        Start with {agentName[agent]}
        <span className="p-acct"> - {account}</span>
      </button>
      <button ref={m.anchor} type="button" className="p-btn sm caret" aria-label="Choose account" aria-expanded={m.open} onClick={m.toggle}>
        <Icon name="chevron-down" />
      </button>
      {m.menu}
    </div>
  );
}

export function ModelPicker({ value, accounts, onChange, field }: { value: AccountChoice; accounts: AgentAccount[]; onChange: (c: AccountChoice) => void; field?: boolean }) {
  const m = useAccountMenu(accounts, value, onChange);
  return (
    <>
      <button
        ref={m.anchor}
        type="button"
        className={field ? 'p-select' : 'p-model'}
        aria-haspopup="menu"
        aria-expanded={m.open}
        onClick={m.toggle}
      >
        <AgentMark agent={value.agent} size="sm" />
        {field ? (
          <span className="p-select-value">
            {agentName[value.agent]}
            <span className="p-acct"> - {value.account}</span>
          </span>
        ) : (
          agentName[value.agent]
        )}
        <Icon name={field ? 'chevrons-up-down' : 'chevron-down'} />
      </button>
      {m.menu}
    </>
  );
}

export type RunStatus = 'running' | 'done' | 'failed' | 'waiting';
type StepStatus = 'done' | 'failed' | 'running' | 'pending';

export interface RunStep {
  label: string;
  status: StepStatus;
  time?: string;
}

const stepIcon: Record<StepStatus, string> = { done: 'circle-check', failed: 'circle-x', running: 'loader-circle', pending: 'circle-dashed' };
const runText: Record<RunStatus, string> = { running: 'Running', done: 'Done', failed: 'Failed', waiting: 'Waiting for you' };

export function RunCard({ agent, title, status, sub, steps = [], footer }: { agent: AgentKey; title: string; status: RunStatus; sub?: string; steps?: RunStep[]; footer?: ReactNode }) {
  return (
    <div className={cx('p-run', status === 'running' && 'is-running', status === 'failed' && 'is-failed', status === 'done' && 'is-done')}>
      <div className="p-run-head">
        <AgentMark agent={agent} />
        <div style={{ minWidth: 0 }}>
          <div className="p-run-title">{title}</div>
          <div className="p-run-sub">
            {agentName[agent]} - {sub ?? runText[status]}
          </div>
        </div>
        <button type="button" className="p-ib sm" aria-label="Run actions">
          <Icon name="ellipsis" />
        </button>
      </div>
      {steps.length > 0 && (
        <div className="p-run-section">
          <ol className="p-steps">
            {steps.map((s) => (
              <li key={s.label} className={cx('p-step', s.status)}>
                <span className="p-step-ic">
                  <Icon name={stepIcon[s.status]} spin={s.status === 'running'} />
                </span>
                <div className="p-step-text">
                  <div>{s.label}</div>
                </div>
                {s.time && <span className="p-step-time">{s.time}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {footer && <div className="p-run-foot">{footer}</div>}
    </div>
  );
}

export function Message({ avatar, name, time, mine, children }: { avatar: ReactNode; name: string; time?: string; mine?: boolean; children: ReactNode }) {
  return (
    <div className={cx('p-msg', mine && 'mine')}>
      {avatar}
      <div className="p-msg-body">
        <div className="p-msg-meta">
          <b>{name}</b>
          {time && <span className="p-c3">{time}</span>}
        </div>
        {children}
      </div>
    </div>
  );
}

export function Composer({ placeholder, children }: { placeholder: string; children?: ReactNode }) {
  return (
    <div className="p-composer">
      <div contentEditable suppressContentEditableWarning data-placeholder={placeholder} role="textbox" aria-label={placeholder} />
      <div className="p-composer-bar">
        <button type="button" className="p-ib sm" aria-label="Attach">
          <Icon name="paperclip" />
        </button>
        {children}
        <Button variant="primary" size="sm" icon="send-horizontal" iconOnly="Send" />
      </div>
    </div>
  );
}

function ChipTitle({ title }: { title: string }) {
  const m = /^(.*)(\.(?:ydoc|yproto|item|flow))$/.exec(title);
  if (!m) return <span className="p-chip-title">{title}</span>;
  return (
    <>
      <span className="p-chip-title">{m[1]}</span>
      <span className="p-ext">{m[2]}</span>
    </>
  );
}
