import { ReactNode, useState } from 'react';
import {
  AccountChoice,
  AgentAccount,
  AgentKey,
  AgentMark,
  AppShell,
  Badge,
  Button,
  ConfirmDelete,
  Icon,
  Main,
  ModelPicker,
  Progress,
  Select,
  Switch,
  TextField,
  TopBar,
  agentName,
  cx,
  useToast,
} from '../components';
import { accounts, defaultAccount, org, projects } from '../data';
import { AppRail, AppStatusBar, WorkSidebar } from './frame';

function SetGroup({ title, note, danger, children }: { title: string; note?: string; danger?: boolean; children: ReactNode }) {
  return (
    <section className={cx('p-setgroup', danger && 'p-danger-zone')}>
      <div className="p-setgroup-head">
        <h2>{title}</h2>
        {note && <span className="p-c3">{note}</span>}
      </div>
      <div className="p-setgroup-body">{children}</div>
    </section>
  );
}

function Setting({ label, desc, children }: { label: string; desc?: string; children: ReactNode }) {
  return (
    <div className="p-setting">
      <div className="p-setting-text">
        <div className="p-setting-label">{label}</div>
        {desc && <div className="p-setting-desc">{desc}</div>}
      </div>
      <div className="p-setting-ctl">{children}</div>
    </div>
  );
}

const vendor: Record<AgentKey, string> = { claude: 'Anthropic', codex: 'OpenAI', grok: 'xAI', cursor: 'Anysphere' };
const usage: Record<string, { runs: number; pct: number; plan: string }> = {
  'claude/Team Max': { runs: 412, pct: 38, plan: 'Org - Max plan - 6 seats' },
  'claude/Personal Pro': { runs: 96, pct: 88, plan: 'Ada Lind - Pro plan - her runs only' },
  'codex/Team': { runs: 62, pct: 21, plan: 'Org - Team plan - Yard and Shed' },
  'grok/Personal': { runs: 14, pct: 9, plan: 'Mo Berg - Personal plan' },
  'cursor/Team': { runs: 133, pct: 54, plan: 'Org - Team plan - editor runs' },
};

function AccountRow({ a, isDefault }: { a: AgentAccount; isDefault: boolean }) {
  const u = usage[`${a.agent}/${a.account}`];
  return (
    <div className="ex-acct">
      <div className="p-machine-name">
        <span>
          {agentName[a.agent]} - {a.account}
          {isDefault && <Badge outline>Default</Badge>}
        </span>
        <span>{u.plan}</span>
      </div>
      <div className="p-gauge">
        <span>
          <b>{u.runs} runs</b> - {u.pct}% of plan
        </span>
        <Progress value={u.pct} tone={u.pct > 80 ? 'warning' : undefined} />
      </div>
      <button type="button" className="p-ib sm" aria-label="Account actions">
        <Icon name="ellipsis" />
      </button>
    </div>
  );
}

function AgentAccounts({ value }: { value: AccountChoice }) {
  const models = Array.from(new Set(accounts.map((a) => a.agent)));
  return (
    <SetGroup title="Agent accounts" note={`${accounts.length} accounts on ${models.length} models - usage this month`}>
      {models.map((m) => (
        <div key={m}>
          <div className="ex-model">
            <AgentMark agent={m} />
            <b>{agentName[m]}</b>
            <span className="p-c3">{vendor[m]}</span>
            {m === value.agent && <Badge tone="accent">Org default</Badge>}
            <Button size="sm" variant="ghost" icon="plus">
              Add account
            </Button>
          </div>
          {accounts
            .filter((a) => a.agent === m)
            .map((a) => (
              <AccountRow key={a.account} a={a} isDefault={a.agent === value.agent && a.account === value.account} />
            ))}
        </div>
      ))}
    </SetGroup>
  );
}

const nav = [
  { id: 'general', label: 'General', icon: 'settings' },
  { id: 'agents', label: 'Agent accounts', icon: 'bot' },
  { id: 'members', label: 'Members', icon: 'users', count: 3 },
  { id: 'projects', label: 'Projects', icon: 'folder', count: 3 },
  { id: 'notifications', label: 'Notifications', icon: 'bell' },
];

export function Settings() {
  const toast = useToast();
  const [section, setSection] = useState('agents');
  const [name, setName] = useState(org.name);
  const [slug, setSlug] = useState('Northport_Studio');
  const [start, setStart] = useState('shed');
  const [model, setModel] = useState<AccountChoice>(defaultAccount);
  const [ask, setAsk] = useState(true);
  const [wake, setWake] = useState(false);
  const [del, setDel] = useState(false);
  const slugError = /^[a-z0-9-]+$/.test(slug) ? undefined : 'Use lowercase letters, numbers and dashes, like northport-studio';

  return (
    <AppShell
      rail={<AppRail current="settings" />}
      sidebar={<WorkSidebar nav={nav} current={section} onPick={setSection} />}
      main={
        <Main head={<TopBar crumbs={[{ label: 'Settings', href: '#settings' }, { label: org.name }]} />}>
          <div className="ex-cols">
            <div className="p-settings">
              <SetGroup title="General" note="Seen by everyone in the org">
                <Setting label="Org name">
                  <TextField value={name} onChange={setName} />
                </Setting>
                <Setting label="Org URL" desc="Changing it breaks links people have saved">
                  <TextField value={slug} onChange={setSlug} error={slugError} />
                </Setting>
                <Setting label="Start new members in" desc="The project they see first">
                  <Select value={start} onChange={setStart} options={Object.entries(projects).map(([id, p]) => ({ value: id, label: p.name }))} />
                </Setting>
              </SetGroup>
              <SetGroup title="Agent defaults" note="Projects can override these">
                <Setting label="Default model" desc="Used by Ask and by Start work unless a project picks another account">
                  <ModelPicker field value={model} accounts={accounts} onChange={setModel} />
                </Setting>
                <Setting label="Ask panel open by default" desc="Opens the right panel in every app">
                  <Switch checked={ask} onChange={setAsk} />
                </Setting>
                <Setting label="Wake offline machines for runs" desc="Off: runs fail while the machine is offline">
                  <Switch checked={wake} onChange={setWake} />
                </Setting>
              </SetGroup>
              <SetGroup title="Danger zone" danger>
                <Setting label="Delete org" desc="Deletes Northport Studio and its 3 projects for every member">
                  <Button variant="danger" icon="trash-2" onPress={() => setDel(true)}>
                    Delete org...
                  </Button>
                </Setting>
              </SetGroup>
            </div>
            <div className="p-settings">
              <AgentAccounts value={model} />
            </div>
          </div>
          <ConfirmDelete
            open={del}
            name={org.name}
            onCancel={() => setDel(false)}
            onConfirm={() => {
              setDel(false);
              toast({ tone: 'danger', title: 'Delete is disabled in this example' });
            }}
          />
        </Main>
      }
      statusbar={<AppStatusBar />}
    />
  );
}
