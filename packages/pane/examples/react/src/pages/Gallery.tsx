import { ReactNode, useEffect, useState } from 'react';
import {
  AccountChoice,
  AgentKey,
  AgentMark,
  Alert,
  AppShell,
  AskButton,
  Avatar,
  Badge,
  Breadcrumbs,
  BundleName,
  Button,
  Card,
  Checkbox,
  ConfirmDelete,
  Count,
  Dialog,
  EmptyState,
  GroupHead,
  Icon,
  List,
  ListRow,
  Main,
  Menu,
  MenuItemData,
  ModelPicker,
  ObjectChip,
  ObjectType,
  PhoneShell,
  Progress,
  ProjectTag,
  RunCard,
  SearchField,
  SearchToken,
  Segmented,
  Select,
  SidebarItem,
  SidebarNav,
  Skeleton,
  Spinner,
  SplitButton,
  StartWork,
  StaticMenu,
  StatusBar,
  StatusDot,
  StatusItem,
  Switch,
  Table,
  TableSort,
  Tabs,
  TextField,
  Toast,
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
  Tooltip,
  TopBar,
  Tree,
  YardMark,
  accountItems,
  useToast,
} from '../components';
import { accounts, defaultAccount, people, projects } from '../data';
import { AppRail } from './frame';

function Cell({ title, note, span, children }: { title: string; note?: string; span?: 'wide' | 'full'; children: ReactNode }) {
  return (
    <div className={`pk-cell ${span ?? ''}`}>
      <div className="pk-label">
        <b>{title}</b>
        {note}
      </div>
      {children}
    </div>
  );
}

function Section({ id, title }: { id: string; title: string }) {
  return (
    <div className="ex-gallery-head" id={`g-${id}`}>
      {title}
    </div>
  );
}

const menuItems: MenuItemData[] = [
  { id: 'open', label: 'Open', icon: 'external-link', shortcut: 'Cmd+O' },
  { id: 'copy', label: 'Copy link', icon: 'link', shortcut: 'Shift+Cmd+C' },
  { id: 'pin', label: 'Pinned', checked: true },
  { id: 'sep1', separator: true },
  { id: 'h', label: 'Sort by', heading: true },
  { id: 'new', label: 'Newest first', checked: true, radio: true },
  { id: 'old', label: 'Oldest first', checked: false, radio: true },
  { id: 'move', label: 'Move to project', icon: 'folder-input', meta: '3 projects' },
  { id: 'lock', label: 'Lock', icon: 'lock', disabled: true },
  { id: 'sep2', separator: true },
  { id: 'del', label: 'Delete', icon: 'trash-2', danger: true, shortcut: 'Cmd+Delete' },
];

const objectTypes: { type: ObjectType; id?: string; title: string }[] = [
  { type: 'issue', id: 'YRD-128', title: 'Sync conflict banner' },
  { type: 'doc', title: 'files-view.ydoc' },
  { type: 'file', title: 'logo.svg' },
  { type: 'message', title: 'Review notes' },
  { type: 'prototype', title: 'inbox.yproto' },
  { type: 'person', title: 'Ines Ruiz' },
  { type: 'run', title: 'Run 4' },
  { type: 'test', title: 'board.spec' },
];

const agents: AgentKey[] = ['claude', 'codex', 'grok', 'cursor'];

const tableRows = [
  { id: 'r1', name: <BundleName type="doc" name="files-view" />, owner: 'Ada Lind', size: '12 KB', changed: 'Today' },
  { id: 'r2', name: <BundleName type="proto" name="inbox" />, owner: 'Ines Ruiz', size: '240 KB', changed: 'Yesterday' },
  { id: 'r3', name: <BundleName type="item" name="YRD-128" />, owner: 'Mo Berg', size: '3 KB', changed: 'Mon' },
  { id: 'r4', name: <BundleName type="flow" name="release" />, owner: 'Ada Lind', size: '8 KB', changed: 'Fri' },
];

const treeNodes = [
  {
    id: 'yard',
    label: 'yard',
    children: [
      { id: 'docs', label: 'docs', children: [{ id: 'spec', label: 'files-view.ydoc', icon: 'file-text' }, { id: 'rel', label: 'release.ydoc', icon: 'file-text' }] },
      { id: 'protos', label: 'prototypes', children: [{ id: 'ib', label: 'inbox.yproto', icon: 'frame' }] },
      { id: 'readme', label: 'README.md', icon: 'file-text' },
    ],
  },
  { id: 'shed', label: 'shed', children: [{ id: 'labels', label: 'labels.flow', icon: 'workflow' }] },
];

/** Scroll target for "#gallery/<section>" links. */
function useSectionScroll() {
  useEffect(() => {
    const part = window.location.hash.split('?')[0].split('/')[1];
    if (part) document.getElementById(`g-${part}`)?.scrollIntoView({ block: 'start' });
  }, []);
}

export function Gallery({ dark, onDark }: { dark: boolean; onDark: (v: boolean) => void }) {
  useSectionScroll();
  const toast = useToast();
  const [seg, setSeg] = useState('week');
  const [bold, setBold] = useState(true);
  const [text, setText] = useState('Northport Studio');
  const [area, setArea] = useState('Short notes for the team.');
  const [sel, setSel] = useState('yard');
  const [checks, setChecks] = useState({ a: true, b: false });
  const [sw, setSw] = useState(true);
  const [q, setQ] = useState('');
  const [tokens, setTokens] = useState<SearchToken[]>([
    { key: 'status', value: 'Working' },
    { key: 'owner', value: 'Ada' },
  ]);
  const [row, setRow] = useState('a');
  const [tableSel, setTableSel] = useState<string[]>(['r2']);
  const [sort, setSort] = useState<TableSort>({ key: 'changed', dir: 'desc' });
  const [expanded, setExpanded] = useState(['yard', 'docs']);
  const [treeSel, setTreeSel] = useState('spec');
  const [tab, setTab] = useState('activity');
  const [nav, setNav] = useState('inbox');
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [askOn, setAskOn] = useState(true);
  const [pick, setPick] = useState<AccountChoice>(defaultAccount);
  const [last, setLast] = useState('none');

  return (
    <AppShell
      rail={<AppRail current="gallery" />}
      main={
        <Main
          head={
            <TopBar
              title="Components"
              center={<span className="p-c3">Every component in light and dark</span>}
              actions={<Switch label="Dark theme" checked={dark} onChange={onDark} />}
            />
          }
        >
          <div className="ex-gallery">
            <Section id="actions" title="Actions" />
            <Cell title="Button" note="variants" span="wide">
              <div className="pk-row">
                <Button>Default</Button>
                <Button variant="primary">Primary</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="danger" icon="trash-2">
                  Danger
                </Button>
                <Button variant="dangerGhost">Danger ghost</Button>
              </div>
              <div className="pk-row">
                <Button size="sm">Small</Button>
                <Button>Medium</Button>
                <Button size="lg">Large</Button>
                <Button icon="plus">With icon</Button>
                <Button icon="settings" iconOnly="Settings" />
              </div>
              <div className="pk-row">
                <Button disabled>Disabled</Button>
                <Button variant="primary" loading>
                  Saving
                </Button>
                <Button pressed={bold} icon="bold" onPress={() => setBold((b) => !b)}>
                  Pressed
                </Button>
              </div>
            </Cell>
            <Cell title="SplitButton" note={`last pick: ${last}`}>
              <SplitButton label="Share" icon="share" items={menuItems.slice(0, 2)} onPress={() => setLast('share')} onSelect={setLast} />
              <SplitButton label="Publish" variant="primary" size="sm" items={menuItems.slice(0, 2)} onPress={() => setLast('publish')} onSelect={setLast} />
            </Cell>
            <Cell title="Segmented and Toolbar">
              <Segmented
                value={seg}
                onChange={setSeg}
                options={[
                  { value: 'day', label: 'Day' },
                  { value: 'week', label: 'Week' },
                  { value: 'month', label: 'Month' },
                ]}
              />
              <Toolbar>
                <ToolbarButton icon="bold" iconOnly="Bold" pressed={bold} onPress={() => setBold((b) => !b)} />
                <ToolbarButton icon="italic" iconOnly="Italic" />
                <ToolbarSeparator />
                <ToolbarButton icon="link">Link</ToolbarButton>
                <ToolbarButton icon="ellipsis" iconOnly="More" />
              </Toolbar>
            </Cell>

            <Section id="menus" title="Menus" />
            <Cell title="Menu" note="click, arrows, Enter, Escape">
              <div className="pk-row">
                <Menu trigger={<Button icon="ellipsis">Actions</Button>} items={menuItems} onSelect={setLast} />
                <Menu align="end" trigger={<Button variant="ghost" icon="ellipsis" iconOnly="More" />} items={menuItems} onSelect={setLast} />
              </div>
              <span className="pk-note">Last chosen: {last}</span>
            </Cell>
            <Cell title="Menu items" note="all row kinds">
              <StaticMenu items={menuItems} active={1} />
            </Cell>
            <Cell title="Model menu" note="several accounts per model" span="wide">
              <StaticMenu className="p-model-menu" items={accountItems(accounts, pick)} />
            </Cell>

            <Section id="inputs" title="Inputs" />
            <Cell title="TextField">
              <TextField label="Org name" value={text} onChange={setText} hint="Shown to guests too" />
              <TextField label="Search" icon="search" value="" placeholder="Find a doc..." onChange={() => {}} />
            </Cell>
            <Cell title="TextField states">
              <TextField label="Org URL" value="Northport_Studio" onChange={() => {}} error="Use lowercase letters and dashes" />
              <TextField label="Time zone" value="Europe/Oslo" onChange={() => {}} disabled />
            </Cell>
            <Cell title="Multiline and Select">
              <TextField label="Description" multiline value={area} onChange={setArea} />
              <Select label="Project" value={sel} onChange={setSel} options={Object.entries(projects).map(([id, p]) => ({ value: id, label: p.name }))} />
            </Cell>
            <Cell title="Checkbox, Switch, Search">
              <div className="pk-row">
                <Checkbox label="Checked" checked={checks.a} onChange={(a) => setChecks({ ...checks, a })} />
                <Checkbox label="Off" checked={checks.b} onChange={(b) => setChecks({ ...checks, b })} />
                <Checkbox label="Mixed" checked={false} indeterminate onChange={() => {}} />
                <Checkbox label="Disabled" checked disabled onChange={() => {}} />
              </div>
              <div className="pk-row">
                <Switch label="On" checked={sw} onChange={setSw} />
                <Switch label="Disabled" checked={false} disabled onChange={() => {}} />
              </div>
              <SearchField value={q} onChange={setQ} tokens={tokens} onRemoveToken={(t) => setTokens(tokens.filter((x) => x !== t))} />
            </Cell>

            <Section id="collections" title="Collections" />
            <Cell title="List" note="focused: solid selection">
              <List selectable focus label="Focused list">
                <GroupHead>Today</GroupHead>
                {['a', 'b', 'c'].map((id, i) => (
                  <ListRow key={id} icon={['circle-dot', 'file-text', 'frame'][i]} tint={['issue', 'doc', 'prototype'][i]} title={['Sync conflict banner', 'files-view.ydoc', 'inbox.yproto'][i]} meta={['9:42', '9:15', '8:58'][i]} selected={row === id} onPress={() => setRow(id)} />
                ))}
              </List>
            </Cell>
            <Cell title="List" note="not focused: soft selection, grey hover">
              <List selectable label="Unfocused list">
                <ListRow icon="message-square" tint="message" title="Review notes" sub="Ines Ruiz" selected />
                <ListRow icon="activity" tint="run" title="Run 4 - drag and drop" sub="Claude - Team Max" focused />
                <ListRow icon="flask-conical" tint="test" title="board.spec" sub="14 passed" checked />
              </List>
            </Cell>
            <Cell title="Table" note="sortable, selectable, checkboxes" span="wide">
              <Table
                checkboxes
                columns={[
                  { key: 'name', label: 'Name', sortable: true },
                  { key: 'owner', label: 'Owner', width: 110, sortable: true },
                  { key: 'size', label: 'Size', width: 80, align: 'right' },
                  { key: 'changed', label: 'Changed', width: 100, sortable: true },
                ]}
                rows={tableRows}
                selected={tableSel}
                onSelect={setTableSel}
                sort={sort}
                onSort={setSort}
              />
            </Cell>
            <Cell title="Tree" note="arrows, left and right fold">
              <Tree nodes={treeNodes} expanded={expanded} selected={treeSel} onSelect={setTreeSel} onToggle={(id) => setExpanded((e) => (e.includes(id) ? e.filter((x) => x !== id) : [...e, id]))} />
            </Cell>

            <Section id="navigation" title="Navigation" />
            <Cell title="Tabs" span="wide">
              <Tabs
                value={tab}
                onChange={setTab}
                items={[
                  { value: 'activity', label: 'Activity', icon: 'activity' },
                  { value: 'comments', label: 'Comments', count: 4 },
                  { value: 'runs', label: 'Runs', count: 2 },
                  { value: 'files', label: 'Files' },
                ]}
              />
              <Breadcrumbs items={[{ label: 'Northport Studio', href: '#gallery' }, { label: 'Yard', href: '#gallery' }, { label: 'files-view.ydoc' }]} />
            </Cell>
            <Cell title="SidebarItem" span="wide">
              <SidebarNav>
                <SidebarItem label="Inbox" icon="inbox" count={2} strong active={nav === 'inbox'} onPress={() => setNav('inbox')} />
                <SidebarItem label="Board" icon="square-kanban" active={nav === 'board'} onPress={() => setNav('board')} />
                <SidebarItem label="Shed" dot={5} count={12} active={nav === 'shed'} onPress={() => setNav('shed')} />
              </SidebarNav>
            </Cell>

            <Section id="feedback" title="Feedback" />
            <Cell title="Badge, Count, StatusDot">
              <div className="pk-row">
                <Badge>Neutral</Badge>
                <Badge tone="accent">Accent</Badge>
                <Badge tone="success">Success</Badge>
                <Badge tone="warning">Warning</Badge>
                <Badge tone="danger">Danger</Badge>
                <Badge outline>Default</Badge>
              </div>
              <div className="pk-row">
                <Count value={4} />
                <Count value={12} tone="muted" />
                <Count value={2} tone="danger" />
                <StatusDot tone="success" />
                <StatusDot tone="warning" />
                <StatusDot tone="danger" />
                <StatusDot tone="accent" />
                <StatusDot tone="neutral" />
              </div>
            </Cell>
            <Cell title="Avatar and AgentMark" note="each model has its own mark">
              <div className="pk-row">
                {Object.values(people).map((p) => (
                  <Avatar key={p.initials} initials={p.initials} hue={p.hue} />
                ))}
                <Avatar initials="AL" hue={2} size="sm" />
                <Avatar initials="MB" hue={3} size="lg" />
              </div>
              <div className="pk-row">
                {agents.map((a) => (
                  <AgentMark key={a} agent={a} />
                ))}
                {agents.map((a) => (
                  <AgentMark key={a} agent={a} size="sm" />
                ))}
              </div>
            </Cell>
            <Cell title="Alert" span="wide">
              <Alert tone="info" title="Ferry syncs every 10 minutes" />
              <Alert tone="success" title="All 14 tests pass" />
              <Alert tone="warning" title="Claude - Personal Pro is at 88% of plan" action={<Button size="sm">Switch account</Button>}>
                Runs keep going until the plan runs out.
              </Alert>
              <Alert tone="danger" title="Sync stopped">
                The org folder is read-only on this machine.
              </Alert>
            </Cell>
            <Cell title="Toast" note="press to show a live one" span="wide">
              <div className="p-toasts static">
                <Toast tone="success" title="Started with Claude - Team Max" onDismiss={() => {}} />
                <Toast tone="info" title="Moved by hand - no agent starts" onDismiss={() => {}} />
                <Toast tone="danger" title="Run 2 failed" action={{ label: 'Retry', onPress: () => {} }} onDismiss={() => {}} />
              </div>
              <div className="pk-row">
                <Button size="sm" onPress={() => toast({ tone: 'success', title: 'Saved', action: { label: 'Undo', onPress: () => {} } })}>
                  Show toast
                </Button>
              </div>
            </Cell>
            <Cell title="Dialog and ConfirmDelete">
              <div className="pk-row">
                <Button onPress={() => setDialog(true)}>Open dialog</Button>
                <Button variant="danger" icon="trash-2" onPress={() => setConfirm(true)}>
                  Delete...
                </Button>
              </div>
              <Dialog
                open={dialog}
                title="Rename project"
                onClose={() => setDialog(false)}
                actions={
                  <>
                    <Button onPress={() => setDialog(false)}>Cancel</Button>
                    <Button variant="primary" onPress={() => setDialog(false)}>
                      Rename
                    </Button>
                  </>
                }
              >
                <TextField label="Name" value={text} onChange={setText} />
              </Dialog>
              <ConfirmDelete open={confirm} name="files-view.ydoc" onCancel={() => setConfirm(false)} onConfirm={() => setConfirm(false)} />
            </Cell>
            <Cell title="EmptyState">
              <EmptyState icon="inbox" title="Nothing new" body="Messages and agent runs that need you show up here." action={<Button size="sm">Open board</Button>} />
            </Cell>
            <Cell title="Spinner, Skeleton, Progress, Tooltip">
              <div className="pk-row">
                <Spinner size="sm" />
                <Spinner />
                <Spinner size="lg" />
                <Icon name="loader-circle" spin tint="run" />
              </div>
              <div className="ex-stack">
                <Skeleton width="60%" shape="title" />
                <Skeleton width="90%" shape="text" />
                <Progress value={62} />
                <Progress value={88} tone="warning" />
              </div>
              <div className="pk-row">
                <Tooltip label="Copy link" shortcut="Shift+Cmd+C">
                  <Button size="sm" icon="link">
                    Hover me
                  </Button>
                </Tooltip>
              </div>
            </Cell>
            <Cell title="Icon" note="fixed meanings, sizes xs to lg">
              <div className="pk-row">
                <Icon name="trash-2" />
                <Icon name="triangle-alert" />
                <Icon name="circle-check" />
                <Icon name="info" />
                <Icon name="octagon-alert" />
                <Icon name="circle-x" />
                <Icon name="circle-alert" />
                <Icon name="circle-dashed" />
              </div>
              <div className="pk-row">
                <Icon name="circle-dot" size="xs" tint="issue" />
                <Icon name="circle-dot" size="sm" tint="issue" />
                <Icon name="circle-dot" tint="issue" />
                <Icon name="circle-dot" size="lg" tint="issue" />
              </div>
            </Cell>

            <Section id="objects" title="Objects" />
            <Cell title="ObjectChip and BundleName" span="wide">
              <div className="pk-row">
                {objectTypes.map((o) => (
                  <ObjectChip key={o.type} {...o} />
                ))}
                <ObjectChip type="issue" id="SHD-42" title="Print shelf labels" project={projects.shed} />
              </div>
              <div className="pk-row">
                <BundleName type="doc" name="files-view" />
                <BundleName type="proto" name="inbox" />
                <BundleName type="item" name="YRD-128" />
                <BundleName type="flow" name="release" />
                <ProjectTag project={projects.yard} />
                <ProjectTag project={projects.shed} />
                <ProjectTag project={projects.ferry} />
              </div>
            </Cell>
            <Cell title="AskButton, StartWork, ModelPicker" span="wide">
              <div className="pk-row">
                <AskButton agent="claude" pressed={askOn} onPress={() => setAskOn((a) => !a)} />
                <AskButton agent="codex" pressed={false} onPress={() => {}} />
              </div>
              <div className="pk-row">
                <StartWork agent={pick.agent} account={pick.account} accounts={accounts} onPick={setPick} onStart={() => toast({ tone: 'success', title: `Started with ${pick.account}` })} />
                <ModelPicker value={pick} accounts={accounts} onChange={setPick} />
                <ModelPicker field value={pick} accounts={accounts} onChange={setPick} />
              </div>
            </Cell>
            <Cell title="RunCard" note="running, waiting" span="wide">
              <RunCard
                agent="claude"
                title="YRD-128 Sync conflict banner"
                status="running"
                steps={[
                  { label: 'Read the issue and files-view.ydoc', status: 'done', time: '0:12' },
                  { label: 'Edit banner copy', status: 'running', time: '1:40' },
                  { label: 'Run tests', status: 'pending' },
                ]}
              />
              <RunCard agent="codex" title="FRY-9 Timetable import" status="waiting" footer={<Button size="sm">Pick a feed</Button>} />
            </Cell>
            <Cell title="RunCard" note="done, failed" span="wide">
              <RunCard agent="cursor" title="YRD-117 Model picker" status="done" steps={[{ label: 'All 22 tests pass', status: 'done', time: '3:05' }]} />
              <RunCard agent="grok" title="SHD-40 Inventory export" status="failed" steps={[{ label: 'CSV writer timed out after 30 s', status: 'failed', time: '0:30' }]} footer={<Button size="sm" icon="rotate-ccw">Retry</Button>} />
            </Cell>
            <Cell title="Card" span="wide">
              <Card title="Release checklist" actions={<Button size="sm" variant="ghost" icon="ellipsis" iconOnly="More" />} footer={<span className="p-c3">Updated Fri by Mo Berg</span>}>
                Signing, changelog review and the store screenshots are left.
              </Card>
            </Cell>

            <Section id="layout" title="Layout" />
            <Cell title="YardMark" note="16 to 64">
              <div className="pk-row">
                <YardMark size={16} />
                <YardMark size={24} />
                <YardMark size={32} />
                <YardMark size={64} />
              </div>
            </Cell>
            <Cell title="TopBar and StatusBar" note="Ask goes last; AppShell: see Inbox" span="wide">
              <TopBar title="Inbox" count={8} actions={<AskButton agent="claude" pressed={false} onPress={() => {}} />} />
              <StatusBar right={<span className="p-c3">Claude - Team Max</span>}>
                <StatusItem icon="cloud-check" tone="ok">
                  Synced
                </StatusItem>
                <StatusItem icon="circle-x" tone="err">
                  1 run failed
                </StatusItem>
              </StatusBar>
            </Cell>
            <Cell title="PhoneShell">
              <div className="ex-phoneframe">
                <PhoneShell
                  title="Inbox"
                  tabs={[
                    { icon: 'inbox', label: 'Inbox', active: true },
                    { icon: 'square-kanban', label: 'Board' },
                    { icon: 'settings', label: 'Settings' },
                  ]}
                >
                  <List>
                    <ListRow lead={<Avatar initials="IR" hue={4} />} title="Sync conflict copy" sub="Ines Ruiz - 9:42" />
                    <ListRow lead={<AgentMark agent="claude" />} title="Board drag and drop" sub="Claude - 9:15" />
                  </List>
                </PhoneShell>
              </div>
            </Cell>
          </div>
        </Main>
      }
    />
  );
}
