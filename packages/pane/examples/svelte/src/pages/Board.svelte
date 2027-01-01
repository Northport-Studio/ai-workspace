<script lang="ts">
  import {
    AgentMark,
    AskButton,
    Avatar,
    Button,
    Count,
    Icon,
    Menu,
    ProjectTag,
    Segmented,
    SidebarGroup,
    SidebarItem,
    StartWork,
    TopBar,
  } from '../lib/components';
  import OrgHead from '../lib/app/OrgHead.svelte';
  import PageShell from '../lib/app/PageShell.svelte';
  import ThemeToggle from '../lib/app/ThemeToggle.svelte';
  import { accounts, issues as seed, projectByKey, projects, type Issue, type Status } from '../lib/data';
  import { toast } from '../lib/toast.svelte';
  import { AGENTS, agentMark, type AgentChoice, type AgentKey } from '../lib/types';

  const columns: { status: Status; label: string; icon: string; tint: string }[] = [
    { status: 'planned', label: 'Planned', icon: 'circle-dashed', tint: '' },
    { status: 'working', label: 'Working', icon: 'loader-circle', tint: 'wk-run' },
    { status: 'review', label: 'Review', icon: 'git-pull-request', tint: 'st-review' },
    { status: 'done', label: 'Done', icon: 'circle-check', tint: 'st-done' },
  ];

  // ui-state: board cards with their status and chosen model account
  let cards = $state(seed.map((i) => ({ ...i, choice: { ...accounts[0] } as AgentChoice })));
  // ui-state: key of the card being dragged, or null
  let dragKey = $state<string | null>(null);
  // ui-state: column the drag is hovering, or null
  let over = $state<Status | null>(null);

  const busy = (a: AgentKey) => cards.filter((c) => c.agent === a && c.status === 'working').length;

  function moveByHand(key: string, status: Status) {
    const card = cards.find((c) => c.key === key);
    if (!card || card.status === status) return;
    card.status = status;
    toast('Moved by hand - no agent starts', 'info');
  }

  function start(card: (typeof cards)[number]) {
    card.status = 'working';
    card.agent = card.choice.agent;
    card.step = `Planning - ${card.choice.account}`;
    toast(`${AGENTS[card.choice.agent].name} started on ${card.key} - ${card.choice.account}`, 'success');
  }

  function drop(e: DragEvent, status: Status) {
    e.preventDefault();
    const key = e.dataTransfer?.getData('text/plain') || dragKey;
    if (key) moveByHand(key, status);
    dragKey = null;
    over = null;
  }

  function leave(e: DragEvent, status: Status) {
    const to = e.relatedTarget as Node | null;
    if (over === status && !(e.currentTarget as HTMLElement).contains(to)) over = null;
  }

  const moveItems = (current: Status) =>
    columns.map((c) => ({ id: c.status, label: `Move to ${c.label}`, icon: c.icon, disabled: c.status === current }));
</script>

{#snippet sidebar()}
  <OrgHead action={{ icon: 'plus', label: 'New item' }} />
  <SidebarGroup>
    <SidebarItem label="All items" icon="circle-dot" count={cards.length} />
    <SidebarItem label="Assigned to me" icon="user" count={2} />
    <SidebarItem label="Board" icon="square-kanban" active />
    <SidebarItem label="Agent runs" icon="activity" count={busy('claude') + busy('codex')} />
  </SidebarGroup>
  <SidebarGroup label="Projects">
    {#each projects as p (p.key)}
      <SidebarItem label={p.name} dot={p.hue} active={p.key === 'SHED'} />
    {/each}
  </SidebarGroup>
{/snippet}

{#snippet card(c: (typeof cards)[number])}
  {const proj = $derived(c.project ? projectByKey(c.project) : null)}
  <div
    class={['p-kcard', { 'is-dragging': dragKey === c.key }]}
    draggable="true"
    role="listitem"
    aria-label="{c.key} {c.title}"
    ondragstart={(e) => {
      dragKey = c.key;
      e.dataTransfer?.setData('text/plain', c.key);
    }}
    ondragend={() => {
      dragKey = null;
      over = null;
    }}
  >
    <div class="p-kcard-top">
      {#if c.agent}<AgentMark {...agentMark(c.agent)} size="sm" />{/if}
      <span class="p-mono">{c.key}</span>
      {#if proj}<ProjectTag key={proj.key} hue={proj.hue} name={proj.name} />{/if}
      {#if c.person && !c.agent}<Avatar initials={c.person.initials} hue={c.person.hue} size="sm" title={c.person.name} />{/if}
      <span class="p-ml-auto"></span>
      <Menu items={moveItems(c.status)} align="end" label="Move {c.key}" onselect={(s) => moveByHand(c.key, s as Status)}>
        {#snippet trigger({ open, toggle })}
          <Button variant="ghost" size="sm" iconOnly icon="ellipsis" label="Move {c.key}" expanded={open} onpress={toggle} />
        {/snippet}
      </Menu>
    </div>
    <div class="p-kcard-title">{c.title}</div>
    {#if c.status === 'planned'}
      <div class="wk-cstep p-c3">
        <StartWork
          agent={c.choice.agent}
          account={c.choice.account}
          {accounts}
          onstart={() => start(c)}
          onpick={(v) => (c.choice = { ...v })}
        />
      </div>
    {:else if c.status === 'working'}
      <div class="wk-cstep">
        <Icon name="loader-circle" spin class="wk-run" /><span class="p-ell">{c.step ?? 'Moved by hand'}</span>
      </div>
    {:else if c.status === 'review'}
      <div class="wk-cstep">
        <Icon name="git-pull-request" class="st-review" /><span class="p-ell">{c.step ?? 'Waiting for review'}</span>
        <Button size="sm" variant="primary" class="wk-cbtn" onpress={() => toast(`Opened the review for ${c.key}`, 'info')}>Review</Button>
      </div>
    {:else}
      <div class="wk-cstep"><Icon name="circle-check" class="st-done" /><span class="p-ell">Merged</span></div>
    {/if}
  </div>
{/snippet}

{#snippet content({ askOpen, toggleAsk }: { askOpen: boolean; toggleAsk: () => void })}
  <TopBar
    crumbs={[
      { label: 'Northport Studio', href: '#board' },
      { label: 'Shed', href: '#board', hue: 5 },
      { label: 'Items', href: '#board' },
      { label: 'Board' },
    ]}
  >
    {#snippet lead()}
      <Count value={cards.length} tone="muted" />
      <Segmented
        size="sm"
        label="View"
        value="board"
        options={[
          { value: 'list', label: 'List', icon: 'layout-list' },
          { value: 'board', label: 'Board', icon: 'square-kanban' },
        ]}
      />
    {/snippet}
    {#snippet actions()}
      <Button variant="ghost" iconOnly icon="list-filter" label="Filter" />
      <ThemeToggle />
      <AskButton pressed={askOpen} onpress={toggleAsk} />
    {/snippet}
  </TopBar>
  <div class="bd-wrap">
    <div class="wk-agentstrip">
      <span class="p-label">Agents</span>
      {#each Object.keys(AGENTS) as AgentKey[] as a (a)}
        <div class="wk-agent">
          <AgentMark {...agentMark(a)} />
          <span class="wk-agent-text"><b>{AGENTS[a].name}</b><small>{busy(a) ? `${busy(a)} running` : 'idle'}</small></span>
        </div>
      {/each}
      <span class="p-c3 p-sm wk-agentstrip-hint"
        ><Icon name="hand" />Dragging a card only changes its status - <Icon name="play" />Start work picks the agent</span
      >
    </div>
    <div class="p-board">
      {#each columns as col (col.status)}
        {const colCards = $derived(cards.filter((c) => c.status === col.status))}
        <div
          class={['p-col', { 'is-armed': dragKey !== null, 'is-over': over === col.status }]}
          role="list"
          aria-label={col.label}
          ondragover={(e) => {
            e.preventDefault();
            over = col.status;
          }}
          ondragleave={(e) => leave(e, col.status)}
          ondrop={(e) => drop(e, col.status)}
        >
          <div class="p-col-head">
            <Icon name={col.icon} class={col.tint} />{col.label}<span class="p-c3">{colCards.length}</span>
            <Button variant="ghost" size="sm" iconOnly icon="ellipsis" label="{col.label} options" />
          </div>
          <div class="p-col-body">
            {#each colCards as c (c.key)}{@render card(c)}{/each}
          </div>
          <span class="p-drop-hint"><Icon name="hand" />Moved by hand - no agent starts</span>
        </div>
      {/each}
    </div>
  </div>
{/snippet}

<PageShell context={{ type: 'issue', title: 'Shed board' }} {sidebar} {content} />
