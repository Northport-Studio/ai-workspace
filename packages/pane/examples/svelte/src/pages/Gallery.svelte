<script lang="ts">
  import {
    AgentMark,
    Alert,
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
    Icon,
    List,
    ListRow,
    Menu,
    ModelPicker,
    ObjectChip,
    PhoneShell,
    Progress,
    RunCard,
    SearchField,
    Segmented,
    Select,
    SidebarItem,
    Skeleton,
    Spinner,
    SplitButton,
    StartWork,
    StatusBar,
    StatusDot,
    StatusItem,
    Switch,
    Table,
    Tabs,
    TextField,
    Toast,
    Toolbar,
    ToolbarButton,
    Tooltip,
    TopBar,
    Tree,
    YardMark,
  } from '../lib/components';
  import PageShell from '../lib/app/PageShell.svelte';
  import { accounts, issues, people, projects } from '../lib/data';
  import { theme, setDark } from '../lib/theme.svelte';
  import { toast } from '../lib/toast.svelte';
  import { agentMark, type AgentChoice, type AgentKey, type BundleType, type MenuItem, type ObjectType, type Sort } from '../lib/types';

  const variants = ['default', 'primary', 'ghost', 'danger', 'dangerGhost'] as const;
  const agents: AgentKey[] = ['claude', 'codex', 'grok', 'cursor'];
  const types: ObjectType[] = ['issue', 'doc', 'file', 'message', 'prototype', 'person', 'run', 'test'];
  const bundles: [BundleType, string][] = [['doc', 'Launch plan'], ['proto', 'Tester invite'], ['item', 'SHED-41'], ['flow', 'Nightly playtest']];

  const menuItems: MenuItem[] = [
    { id: 'h', label: 'Sort by', heading: true },
    { id: 'new', label: 'Newest first', radio: true, checked: true },
    { id: 'old', label: 'Oldest first', radio: true },
    { id: 's1', separator: true },
    { id: 'unread', label: 'Unread only', checked: true },
    { id: 'copy', label: 'Copy link', icon: 'link', shortcut: 'Cmd+L' },
    { id: 'move', label: 'Move to project', icon: 'folder', meta: 'Shed' },
    { id: 'arch', label: 'Archive', icon: 'archive', disabled: true },
    { id: 's2', separator: true },
    { id: 'del', label: 'Delete', icon: 'trash-2', danger: true, shortcut: 'Del' },
  ];

  // ui-state: selected segment of the Segmented demo
  let seg = $state('board');
  // ui-state: TextField demo value
  let text = $state('Recorder drops frames');
  // ui-state: Checkbox demo value
  let checked = $state(true);
  // ui-state: Switch demo value
  let on = $state(true);
  // ui-state: Select demo value
  let select = $state('SHED');
  // ui-state: SearchField demo text
  let search = $state('');
  // ui-state: SearchField demo filter tokens
  let tokens = $state([{ key: 'project', value: 'Shed' }, { key: 'status', value: 'review' }]);
  // ui-state: active Tabs demo tab
  let tab = $state('activity');
  // ui-state: selected List demo row
  let listSel = $state('a');
  // ui-state: Table demo sort column and direction
  let sort = $state<Sort>({ key: 'key', dir: 'asc' });
  // ui-state: selected Table demo row
  let tableSel = $state('SHED-41');
  // ui-state: expanded Tree demo branches
  let expanded = $state(['shed', 'src']);
  // ui-state: selected Tree demo node
  let treeSel = $state('timeline');
  // ui-state: whether the modal Dialog demo is open
  let dialog = $state(false);
  // ui-state: ModelPicker demo choice
  let model = $state<AgentChoice>({ agent: 'claude', account: 'Team Max' });
  // ui-state: active tab of the phone shell demo
  let phoneTab = $state('inbox');
  // ui-state: pressed state of the toggle ToolbarButton demo
  let pressed = $state(true);

  const rows = $derived(
    issues
      .slice(4, 10)
      .map((i) => ({ id: i.key, key: i.key, title: i.title, status: i.status, agent: i.agent ?? '' }))
      .sort((a, b) => (sort.dir === 'asc' ? 1 : -1) * String(a[sort.key as 'key']).localeCompare(String(b[sort.key as 'key']))),
  );
  const columns = [
    { key: 'key', label: 'Key', width: '90px', sortable: true },
    { key: 'title', label: 'Title', sortable: true },
    { key: 'status', label: 'Status', width: '90px', sortable: true },
  ];
  const tree = [
    {
      id: 'shed',
      label: 'shed',
      children: [
        { id: 'src', label: 'src', children: [{ id: 'timeline', label: 'timeline.rs', icon: 'file' }, { id: 'rec', label: 'recorder.rs', icon: 'file' }] },
        { id: 'tests', label: 'tests', children: [{ id: 't1', label: 'reload.rs', icon: 'file' }] },
        { id: 'readme', label: 'plan.ydoc', icon: 'file-text' },
      ],
    },
  ];
  const toggle = (id: string) => (expanded = expanded.includes(id) ? expanded.filter((x) => x !== id) : [...expanded, id]);
</script>

{#snippet content({ askOpen, toggleAsk }: { askOpen: boolean; toggleAsk: () => void })}
  <TopBar title="Gallery">
    {#snippet lead()}<span class="p-c3 p-sm">Every Pane component, its variants and states</span>{/snippet}
    {#snippet actions()}
      <Switch checked={theme.dark} label="Dark" onchange={setDark} />
      <AskButton pressed={askOpen} onpress={toggleAsk} />
    {/snippet}
  </TopBar>
  <div class="gl-body">
    <div class="gl-grid">
      <section class="wide">
        <h2>Button<small>variants, sizes, states</small></h2>
        {#each variants as v (v)}
          <div class="gl-row">
            <span class="p-label">{v}</span>
            <Button variant={v} size="sm">Small</Button>
            <Button variant={v} icon="plus">With icon</Button>
            <Button variant={v} size="lg">Large</Button>
            <Button variant={v} loading>Saving</Button>
            <Button variant={v} disabled>Disabled</Button>
          </div>
        {/each}
        <div class="gl-row">
          <span class="p-label">more</span>
          <Button caret icon="filter">Filter</Button>
          <Button pressed={pressed} icon="pin" onpress={() => (pressed = !pressed)}>Pinned</Button>
          <Button variant="ghost" iconOnly icon="ellipsis" label="More" />
          <Button variant="ghost" size="sm" iconOnly icon="x" label="Close" />
          <Button iconOnly icon="settings" label="Settings" />
        </div>
      </section>
      <section>
        <h2>SplitButton, Segmented, Toolbar</h2>
        <div class="gl-row">
          <SplitButton label="Reply" icon="reply" variant="primary" items={[{ id: 'all', label: 'Reply all', icon: 'reply-all' }, { id: 'fwd', label: 'Forward', icon: 'forward' }]} onpress={() => toast('Reply', 'info')} onselect={(id) => toast(id, 'info')} />
          <SplitButton label="Run tests" icon="flask-conical" size="sm" items={[{ id: 'one', label: 'Run failing only' }]} />
        </div>
        <div class="gl-row">
          <Segmented label="View" value={seg} onchange={(v) => (seg = v)} options={[{ value: 'list', label: 'List', icon: 'layout-list' }, { value: 'board', label: 'Board', icon: 'square-kanban' }, { value: 'time', label: 'Timeline' }]} />
          <Segmented size="sm" label="Range" value="w" options={[{ value: 'd', label: 'Day' }, { value: 'w', label: 'Week' }]} />
        </div>
        <Toolbar label="Format">
          <ToolbarButton icon="bold" label="Bold" iconOnly pressed />
          <ToolbarButton icon="italic" label="Italic" iconOnly />
          <ToolbarButton icon="link" label="Link" iconOnly disabled />
          <ToolbarButton icon="list-filter" label="Filter" />
        </Toolbar>
      </section>

      <section>
        <h2>Menu<small>inline and live</small></h2>
        <Menu items={menuItems} inline label="Example menu" />
        <div class="gl-row">
          <Menu items={menuItems} label="Live menu" onselect={(id) => toast(`Picked ${id}`, 'neutral')}>
            {#snippet trigger({ open, toggle })}<Button caret expanded={open} onpress={toggle}>Open menu</Button>{/snippet}
          </Menu>
        </div>
      </section>
      <section>
        <h2>Inputs</h2>
        <TextField label="Title" value={text} onchange={(v) => (text = v)} hint="Shown on the card" />
        <TextField label="Branch" value="shed 41" error="Branch names cannot have spaces" icon="git-branch" />
        <TextField label="Disabled" value="Locked by Mo Berg" disabled />
        <TextField label="Notes" value="" placeholder="Write a note..." multiline />
        <Select label="Project" value={select} onchange={(v) => (select = v)} options={projects.map((p) => ({ value: p.key, label: p.name }))} />
      </section>
      <section>
        <h2>Choice and search</h2>
        <div class="gl-row"><Checkbox checked={checked} label="Run tests on push" onchange={(v) => (checked = v)} /></div>
        <div class="gl-row"><Checkbox checked={false} label="Indeterminate" indeterminate /></div>
        <div class="gl-row"><Checkbox checked={false} label="Disabled" disabled /></div>
        <div class="gl-row"><Switch checked={on} label="Ask before pushing" onchange={(v) => (on = v)} /></div>
        <div class="gl-row"><Switch checked={false} label="Disabled" disabled /></div>
        <SearchField value={search} onchange={(v) => (search = v)} placeholder="Search items..." />
        <SearchField value="" size="sm" {tokens} onremovetoken={(k) => (tokens = tokens.filter((t) => t.key !== k))} />
      </section>

      <section>
        <h2>List<small>focused - solid selection</small></h2>
        <div class="gl-box">
          <List focused label="Focused list">
            {#each [['a', 'Recorder drops frames', 'issue'], ['b', 'Launch plan.ydoc', 'doc'], ['c', 'Run #1192', 'run']] as [id, t, ty] (id)}
              <ListRow title={t} icon={ty === 'doc' ? 'file-text' : ty === 'run' ? 'activity' : 'circle-dot'} tint={ty as ObjectType} meta="10:42" selected={listSel === id} onpress={() => (listSel = id)} />
            {/each}
          </List>
        </div>
        <h2>List<small>unfocused - soft selection</small></h2>
        <div class="gl-box">
          <List lined label="Unfocused list">
            <ListRow title="Ada Lind" sub="Design" selected>{#snippet lead()}<Avatar initials="AL" hue={2} size="sm" />{/snippet}</ListRow>
            <ListRow title="Mo Berg" sub="Engineering" unread>{#snippet lead()}<Avatar initials="MB" hue={3} size="sm" />{/snippet}</ListRow>
            <ListRow title="Ines Ruiz" sub="Playtests" checked oncheck={() => {}}>{#snippet lead()}<Avatar initials="IR" hue={4} size="sm" />{/snippet}</ListRow>
          </List>
        </div>
      </section>
      <section>
        <h2>Table<small>sortable</small></h2>
        <div class="gl-box">
          <Table
            label="Items"
            {columns}
            {rows}
            {sort}
            selected={[tableSel]}
            onselect={(id) => (tableSel = id)}
            onsort={(k) => (sort = { key: k, dir: sort.key === k && sort.dir === 'asc' ? 'desc' : 'asc' })}
          />
        </div>
      </section>
      <section>
        <h2>Tree</h2>
        <div class="gl-box">
          <Tree nodes={tree} {expanded} selected={treeSel} label="Files" ontoggle={toggle} onselect={(id) => (treeSel = id)} />
        </div>
      </section>

      <section>
        <h2>Tabs, sidebar, breadcrumbs</h2>
        <Tabs label="Item" value={tab} onchange={(v) => (tab = v)} items={[{ value: 'activity', label: 'Activity' }, { value: 'runs', label: 'Runs', count: 3 }, { value: 'files', label: 'Files', icon: 'file' }]} />
        <nav class="p-nav">
          <SidebarItem label="Inbox" icon="inbox" count={4} strong />
          <SidebarItem label="Board" icon="square-kanban" active />
          <SidebarItem label="Shed" dot={5} />
          <SidebarItem label="Ferry" dot={1} count={2} />
        </nav>
        <Breadcrumbs items={[{ label: 'Northport Studio', href: '#gallery' }, { label: 'Yard', href: '#gallery', hue: 6 }, { label: 'Items' }]} />
      </section>
      <section>
        <h2>Badge, count, status</h2>
        <div class="gl-row">
          {#each ['neutral', 'accent', 'success', 'warning', 'danger', 'info', 'outline', 'primary'] as const as t (t)}<Badge tone={t}>{t}</Badge>{/each}
        </div>
        <div class="gl-row">
          <Badge tone="warning" icon="hand" solid>Needs you</Badge><Badge tone="success" icon="check" solid>Merged</Badge>
          <Count value={4} /><Count value={12} tone="muted" /><Count value="99+" tone="danger" />
        </div>
        <div class="gl-row">
          {#each ['success', 'warning', 'danger', 'info', 'idle'] as const as t (t)}<StatusDot tone={t} label={t} />{/each}
        </div>
      </section>
      <section>
        <h2>Avatar, agent mark</h2>
        <div class="gl-row">
          {#each Object.values(people) as p (p.initials)}<Avatar initials={p.initials} hue={p.hue} title={p.name} />{/each}
          <Avatar initials="AL" hue={2} size="sm" /><Avatar initials="NS" hue={5} size="lg" />
        </div>
        <div class="gl-row">
          {#each agents as a (a)}<AgentMark {...agentMark(a)} />{/each}
          {#each agents as a (a)}<AgentMark {...agentMark(a)} size="sm" />{/each}
        </div>
      </section>

      <section class="wide">
        <h2>Alert, toast</h2>
        <Alert tone="info" title="Ferry has a new member">Ines Ruiz joined and can see every item.</Alert>
        <Alert tone="success" title="SHED-41 merged">Claude - Team Max finished the run.</Alert>
        <Alert tone="warning" title="Claude - Team Max is at 62% of its limit">
          {#snippet action()}<Button size="sm">Switch account</Button>{/snippet}
        </Alert>
        <Alert tone="danger" title="Studio Mac is offline">Runs on it are paused.</Alert>
        <div class="gl-row">
          <Toast tone="success" title="Settings saved" />
          <Toast tone="neutral" title="Archived 3 messages" action={{ label: 'Undo', onpress: () => {} }} ondismiss={() => {}} />
          <Button onpress={() => toast('Moved by hand - no agent starts', 'info')}>Show toast</Button>
        </div>
      </section>
      <section>
        <h2>Loading and empty</h2>
        <div class="gl-row"><Spinner size="sm" /><Spinner /><Spinner size="lg" /></div>
        <Skeleton shape="title" width="60%" />
        <Skeleton shape="text" /><Skeleton shape="text" width="80%" />
        <div class="gl-row"><Skeleton shape="circle" width="28px" height="28px" /><Skeleton width="120px" /></div>
        <Progress value={41} label="41 of 100" /><Progress value={100} tone="success" /><Progress value={78} tone="warning" /><Progress value={12} tone="danger" />
        <div class="gl-row">
          <Tooltip label="Ask Claude" shortcut="Cmd+J"><Button variant="ghost" iconOnly icon="sparkles" label="Ask" /></Tooltip>
          <span class="p-c3 p-sm">Hover for a tooltip</span>
        </div>
      </section>

      <section>
        <h2>Dialog</h2>
        <Dialog open inline title="Discard changes?" icon="triangle-alert" tone="warning">
          Your edits to plan.ydoc are not saved.
          {#snippet actions()}<Button>Keep editing</Button><Button variant="primary">Discard</Button>{/snippet}
        </Dialog>
        <div class="gl-row"><Button onpress={() => (dialog = true)}>Open dialog</Button></div>
        <Dialog open={dialog} title="Invite to Shed" onclose={() => (dialog = false)}>
          <TextField label="Name" value="" placeholder="Ines Ruiz" />
          {#snippet actions()}<Button onpress={() => (dialog = false)}>Cancel</Button><Button variant="primary" onpress={() => (dialog = false)}>Invite</Button>{/snippet}
        </Dialog>
      </section>
      <section>
        <h2>ConfirmDelete</h2>
        <ConfirmDelete open inline name="Tester invite.yproto" detail="Its 4 comments go with it." />
      </section>
      <section>
        <h2>EmptyState, card</h2>
        <EmptyState icon="inbox" title="Nothing needs you" body="Agents will ask here when they get stuck.">
          {#snippet action()}<Button size="sm">Open board</Button>{/snippet}
        </EmptyState>
        <Card title="Weekly playtest digest" interactive>
          <span class="p-c3">12 testers - 3 crashes - median session 14 min</span>
          {#snippet footer()}<ObjectChip type="run" id="#1188" title="nightly" />{/snippet}
        </Card>
      </section>

      <section>
        <h2>ObjectChip, BundleName</h2>
        <div class="gl-row">
          {#each types as t (t)}<ObjectChip type={t} id={t === 'issue' ? 'SHED-41' : undefined} title={t === 'issue' ? 'Recorder drops frames' : t} />{/each}
          <ObjectChip type="issue" id="YARD-12" title="Cross-project" project={{ key: 'YARD', hue: 6 }} />
          <ObjectChip type="doc" title="recorder-spec" ext=".ydoc" />
          <ObjectChip type="prototype" title="tester-invite" ext=".yproto" onremove={() => {}} />
        </div>
        <div class="gl-row">
          {#each bundles as [t, n] (t)}<BundleName type={t} name={n} />{/each}
        </div>
      </section>
      <section>
        <h2>Agents<small>Ask, Start work, model</small></h2>
        <div class="gl-row"><AskButton /><AskButton agent="codex" pressed /></div>
        <div class="gl-row">
          <StartWork agent={model.agent} account={model.account} {accounts} primary onpick={(v) => (model = v)} onstart={() => toast(`Started with ${model.agent} - ${model.account}`, 'success')} />
          <StartWork agent="codex" account="Team" {accounts} />
        </div>
        <div class="gl-row">
          <ModelPicker value={model} {accounts} onchange={(v) => (model = v)} />
          <ModelPicker value={model} {accounts} showAccount onchange={(v) => (model = v)} />
        </div>
      </section>
      <section>
        <h2>RunCard</h2>
        <RunCard agent="claude" title="SHED-38 port forwarding" status="running" sub="Claude - Team Max - Studio Mac" steps={[{ label: 'Read the issue', status: 'done', time: '0:12' }, { label: 'Running tests 3 of 5', status: 'running' }, { label: 'Open a diff', status: 'pending' }]} />
        <RunCard agent="codex" title="SHED-44 QR pairing" status="waiting" sub="Codex - Team" steps={[{ label: 'Asked which camera API to use', status: 'done' }]}>
          {#snippet footer()}<Button size="sm" variant="primary">Answer</Button>{/snippet}
        </RunCard>
        <RunCard agent="grok" title="Ferry digest" status="failed" steps={[{ label: 'Fetch playtest data', status: 'failed', time: '1:04' }]} />
        <RunCard agent="cursor" title="SHED-30 disk space" status="done" />
      </section>

      <section class="wide">
        <h2>Layout<small>TopBar, StatusBar, YardMark</small></h2>
        <div class="gl-box">
          <TopBar crumbs={[{ label: 'Northport Studio', href: '#gallery' }, { label: 'Shed', href: '#gallery', hue: 5 }, { label: 'Board' }]}>
            {#snippet lead()}<Count value={12} tone="muted" />{/snippet}
            {#snippet actions()}<Button variant="ghost" iconOnly icon="list-filter" label="Filter" /><Button variant="primary" icon="plus">New item</Button>{/snippet}
          </TopBar>
        </div>
        <div class="gl-box">
          <StatusBar>
            <StatusItem icon="circle-check" label="Synced" tone="ok" />
            <StatusItem icon="triangle-alert" label="1 test failing" tone="warn" />
            <StatusItem icon="circle-x" label="Studio Mac offline" tone="err" />
            {#snippet right()}<StatusItem icon="server" label="Local" />{/snippet}
          </StatusBar>
        </div>
        <div class="gl-row"><YardMark size={16} /><YardMark size={28} /><YardMark size={48} /><YardMark size={64} /></div>
      </section>
      <section>
        <h2>PhoneShell</h2>
        <div class="gl-phone">
          <PhoneShell title="Inbox" sub="Northport Studio" tab={phoneTab} ontab={(v) => (phoneTab = v)} tabs={[{ value: 'inbox', label: 'Inbox', icon: 'inbox' }, { value: 'board', label: 'Board', icon: 'square-kanban' }, { value: 'me', label: 'Me', icon: 'user' }]}>
            <List label="Phone list">
              <ListRow title="Diff ready for SHED-41" sub="Claude - Team Max" unread>{#snippet lead()}<AgentMark {...agentMark('claude')} size="sm" />{/snippet}</ListRow>
              <ListRow title="Can we ship Friday?" sub="Mo Berg">{#snippet lead()}<Avatar initials="MB" hue={3} size="sm" />{/snippet}</ListRow>
            </List>
          </PhoneShell>
        </div>
      </section>
    </div>
  </div>
{/snippet}

<PageShell context={{ type: 'doc', title: 'Gallery' }} {content} />
