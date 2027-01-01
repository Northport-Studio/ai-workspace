<script lang="ts">
  import {
    AgentMark,
    AskButton,
    Badge,
    Button,
    ConfirmDelete,
    Menu,
    ModelPicker,
    Progress,
    Select,
    SidebarGroup,
    SidebarItem,
    Switch,
    TextField,
    TopBar,
  } from '../lib/components';
  import OrgHead from '../lib/app/OrgHead.svelte';
  import PageShell from '../lib/app/PageShell.svelte';
  import ThemeToggle from '../lib/app/ThemeToggle.svelte';
  import { accounts as seed, org, projects } from '../lib/data';
  import { toast } from '../lib/toast.svelte';
  import { AGENTS, agentMark, type AgentChoice, type AgentKey } from '../lib/types';

  const usage = [62, 18, 41, 7, 26];
  const runs = [34, 6, 19, 3, 11];
  const vendors: Record<AgentKey, string> = { claude: 'Anthropic', codex: 'OpenAI', grok: 'xAI', cursor: 'Anysphere' };

  // ui-state: connected model accounts with their usage, editable in the accounts table
  let accounts = $state(seed.map((a, i) => ({ ...a, usage: usage[i], runs: runs[i] })));
  // ui-state: default account picked per model
  let defaults = $state<Record<AgentKey, string>>({ claude: 'Team Max', codex: 'Team', grok: 'Personal', cursor: 'Team' });
  // ui-state: organisation-wide default model and account
  let orgDefault = $state<AgentChoice>({ agent: 'claude', account: 'Team Max' });
  // ui-state: organisation name text field
  let orgName = $state(org.name);
  // ui-state: project new work starts in
  let startIn = $state('SHED');
  // ui-state: "ask before starting work" switch
  let askFirst = $state(true);
  // ui-state: "hand moves start work" switch (off by design)
  let handMoves = $state(false);
  // ui-state: whether the delete-organisation confirm dialog is open
  let deleting = $state(false);
  // ui-state: unsaved changes exist (shows the save bar)
  let dirty = $state(false);

  const models = $derived(
    (Object.keys(AGENTS) as AgentKey[]).filter((a) => accounts.some((x) => x.agent === a)),
  );

  function acctMenu(agent: AgentKey, account: string) {
    return [
      { id: 'default', label: 'Make default', icon: 'star', disabled: defaults[agent] === account },
      { id: 'limits', label: 'Usage limits...', icon: 'gauge' },
      { id: 'sep', separator: true },
      { id: 'remove', label: 'Remove account', icon: 'trash-2', danger: true },
    ];
  }

  function onAcct(agent: AgentKey, account: string, id: string) {
    const name = `${AGENTS[agent].name} - ${account}`;
    if (id === 'default') {
      defaults[agent] = account;
      toast(`${name} is now the default for ${AGENTS[agent].name}`, 'success');
    } else if (id === 'remove') {
      accounts = accounts.filter((a) => !(a.agent === agent && a.account === account));
      toast(`Removed ${name}`, 'neutral');
    }
    dirty = true;
  }

  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    dirty = true;
  };
</script>

{#snippet sidebar()}
  <OrgHead />
  <SidebarGroup label="Org">
    <SidebarItem label="General" icon="settings" active />
    <SidebarItem label="Agents" icon="bot" count={accounts.length} />
    <SidebarItem label="Members" icon="users" count={3} />
    <SidebarItem label="Machines" icon="server" count={2} />
    <SidebarItem label="Billing" icon="credit-card" />
  </SidebarGroup>
  <SidebarGroup label="Projects">
    {#each projects as p (p.key)}
      <SidebarItem label={p.name} dot={p.hue} />
    {/each}
  </SidebarGroup>
{/snippet}

{#snippet setting(label: string, desc: string, ctl: import('svelte').Snippet)}
  <div class="p-setting">
    <div class="p-setting-text">
      <div class="p-setting-label">{label}</div>
      <div class="p-setting-desc">{desc}</div>
    </div>
    <div class="p-setting-ctl">{@render ctl()}</div>
  </div>
{/snippet}

{#snippet nameCtl()}
  <TextField value={orgName} onchange={change((v: string) => (orgName = v))} />
{/snippet}
{#snippet startCtl()}
  <Select
    ariaLabel="Start new members in"
    value={startIn}
    options={projects.map((p) => ({ value: p.key, label: p.name }))}
    onchange={change((v: string) => (startIn = v))}
  />
{/snippet}
{#snippet modelCtl()}
  <ModelPicker value={orgDefault} {accounts} showAccount align="end" onchange={change((v: AgentChoice) => (orgDefault = v))} />
{/snippet}
{#snippet askCtl()}
  <Switch checked={askFirst} ariaLabel="Ask before pushing" onchange={change((v: boolean) => (askFirst = v))} />
{/snippet}
{#snippet handCtl()}
  <Switch checked={handMoves} ariaLabel="Notify on hand moves" onchange={change((v: boolean) => (handMoves = v))} />
{/snippet}
{#snippet deleteCtl()}
  <Button variant="danger" icon="trash-2" onpress={() => (deleting = true)}>Delete org</Button>
{/snippet}

{#snippet content({ askOpen, toggleAsk }: { askOpen: boolean; toggleAsk: () => void })}
  <TopBar crumbs={[{ label: 'Northport Studio', href: '#settings' }, { label: 'Settings', href: '#settings' }, { label: 'General' }]}>
    {#snippet actions()}
      <Button variant="ghost" disabled={!dirty} onpress={() => (dirty = false)}>Discard</Button>
      <Button
        variant="primary"
        disabled={!dirty}
        onpress={() => {
          dirty = false;
          toast('Settings saved', 'success');
        }}>Save</Button
      >
      <ThemeToggle />
      <AskButton pressed={askOpen} onpress={toggleAsk} />
    {/snippet}
  </TopBar>
  <div class="s-body">
    <div class="s-cols">
      <div class="p-settings">
        <section class="p-setgroup">
          <div class="p-setgroup-head"><h2>General</h2><span class="p-c3">Shared by everyone in the org</span></div>
          <div class="p-setgroup-body">
            {@render setting('Org name', 'Shown in the rail and on invites.', nameCtl)}
            {@render setting('Start new members in', 'The project a new member opens first.', startCtl)}
            {@render setting('Default model', 'Used by Start work and Ask unless an item picks another.', modelCtl)}
          </div>
        </section>
        <section class="p-setgroup">
          <div class="p-setgroup-head"><h2>Agents at work</h2></div>
          <div class="p-setgroup-body">
            {@render setting('Ask before pushing', 'An agent asks in the inbox before it pushes a branch.', askCtl)}
            {@render setting(
              'Tell me about hand moves',
              'Moving a card by hand only changes its status. No agent starts.',
              handCtl,
            )}
          </div>
        </section>
        <section class="p-setgroup p-danger-zone">
          <div class="p-setgroup-head"><h2>Danger zone</h2></div>
          <div class="p-setgroup-body">
            {@render setting('Delete org', 'Removes every project, item and agent account for everyone.', deleteCtl)}
          </div>
        </section>
      </div>
      <div class="p-settings">
        <section class="p-setgroup">
          <div class="p-setgroup-head"><h2>Agent accounts</h2><span class="p-c3">{accounts.length} accounts - this month</span></div>
          <div class="p-setgroup-body">
            {#each models as m (m)}
              <div class="s-model">
                <AgentMark {...agentMark(m)} />
                <b>{AGENTS[m].name}</b>
                <span class="p-c3 p-sm">{vendors[m]}</span>
                {#if orgDefault.agent === m}<Badge tone="accent">Org default</Badge>{/if}
                <Button variant="ghost" size="sm" icon="plus" onpress={() => toast(`Add a ${AGENTS[m].name} account`, 'info')}
                  >Add account</Button
                >
              </div>
              {#each accounts.filter((a) => a.agent === m) as a (a.account)}
                {const isDefault = $derived(defaults[m] === a.account)}
                <div class={['s-acct', { 'is-default': isDefault }]}>
                  <div class="p-machine-name">
                    <span>{AGENTS[m].name} - {a.account}{#if isDefault}<Badge tone="outline">Default</Badge>{/if}</span>
                    <span>{a.owner}</span>
                  </div>
                  <div class="p-gauge">
                    <span><b>{a.runs} runs</b> - {a.usage}% of limit</span>
                    <Progress value={a.usage} tone={a.usage > 60 ? 'warning' : 'accent'} label="{a.usage}% used" />
                  </div>
                  <Menu items={acctMenu(m, a.account)} align="end" label="{a.account} options" onselect={(id) => onAcct(m, a.account, id)}>
                    {#snippet trigger({ open, toggle })}
                      <Button variant="ghost" size="sm" iconOnly icon="ellipsis" label="{AGENTS[m].name} - {a.account} options" expanded={open} onpress={toggle} />
                    {/snippet}
                  </Menu>
                </div>
              {/each}
            {/each}
          </div>
        </section>
      </div>
    </div>
  </div>
  <ConfirmDelete
    open={deleting}
    name="Northport Studio"
    detail="Every project, item and agent account goes with it. Running agents stop."
    oncancel={() => (deleting = false)}
    onconfirm={() => {
      deleting = false;
      toast('Nothing was deleted - this is an example', 'info');
    }}
  />
{/snippet}

<PageShell context={{ type: 'doc', title: 'Org settings' }} {sidebar} {content} />
