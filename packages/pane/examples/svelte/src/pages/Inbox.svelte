<script lang="ts">
  import {
    AgentMark,
    AskButton,
    Avatar,
    Badge,
    Button,
    Checkbox,
    Count,
    EmptyState,
    GroupHead,
    List,
    ListRow,
    ObjectChip,
    ProjectTag,
    SearchField,
    Segmented,
    SidebarGroup,
    SidebarItem,
    SplitButton,
    Toolbar,
    ToolbarButton,
    TopBar,
  } from '../lib/components';
  import OrgHead from '../lib/app/OrgHead.svelte';
  import PageShell from '../lib/app/PageShell.svelte';
  import ThemeToggle from '../lib/app/ThemeToggle.svelte';
  import { me, messages as seed, projectByKey, projects, type Message } from '../lib/data';
  import { toast } from '../lib/toast.svelte';
  import { AGENTS, agentMark } from '../lib/types';

  // ui-state: inbox messages with read and done flags
  let list = $state(seed.map((m) => ({ ...m })));
  // ui-state: id of the selected message
  let selectedId = $state('m1');
  // ui-state: active view tab (all, unread, ...)
  let view = $state('all');
  // ui-state: project filter, or null for all projects
  let project = $state<string | null>(null);
  // ui-state: search field text
  let query = $state('');

  const shown = $derived(
    list.filter(
      (m) =>
        (view === 'all' || (view === 'unread' ? m.unread : 'agent' in m.from)) &&
        (!project || m.project === project) &&
        (!query || m.subject.toLowerCase().includes(query.toLowerCase())),
    ),
  );
  const unread = $derived(list.filter((m) => m.unread).length);
  const selected = $derived(list.find((m) => m.id === selectedId));
  const position = $derived(shown.findIndex((m) => m.id === selectedId));

  const fromName = (m: Message) => ('agent' in m.from ? AGENTS[m.from.agent].name : m.from.person.name);

  function open(id: string) {
    selectedId = id;
    const m = list.find((x) => x.id === id);
    if (m) m.unread = false;
  }

  function step(d: number) {
    const next = shown[position + d];
    if (next) open(next.id);
  }

  function archive() {
    if (!selected) return;
    const subject = selected.subject;
    const i = shown.findIndex((m) => m.id === selectedId);
    list = list.filter((m) => m.id !== selectedId);
    const next = shown[Math.min(i, shown.length - 1)];
    if (next) selectedId = next.id;
    toast(`Archived "${subject}"`, 'success');
  }
</script>

{#snippet sender(m: Message)}
  {#if 'agent' in m.from}<AgentMark {...agentMark(m.from.agent)} />{:else}<Avatar initials={m.from.person.initials} hue={m.from.person.hue} />{/if}
{/snippet}

{#snippet sidebar()}
  <OrgHead action={{ icon: 'square-pen', label: 'New message' }} />
  <div style:margin="0 2px 6px">
    <SearchField value={query} placeholder="Search inbox" size="sm" onchange={(v) => (query = v)} />
  </div>
  <SidebarGroup>
    <SidebarItem label="All inbox" icon="inbox" count={unread} strong active={view !== 'agents'} onpress={() => (view = 'all')} />
    <SidebarItem label="Mentions" icon="at-sign" count={2} />
    <SidebarItem label="Review requests" icon="git-pull-request" count={1} />
    <SidebarItem label="Agent messages" icon="sparkles" count={4} active={view === 'agents'} onpress={() => (view = 'agents')} />
    <SidebarItem label="Archive" icon="archive" />
  </SidebarGroup>
  <SidebarGroup label="Show project">
    <SidebarItem label="All projects" icon="layers" active={!project} onpress={() => (project = null)} />
    {#each projects as p (p.key)}
      <SidebarItem
        label={p.name}
        dot={p.hue}
        count={list.filter((m) => m.project === p.key).length}
        active={project === p.key}
        onpress={() => (project = p.key)}
      />
    {/each}
  </SidebarGroup>
{/snippet}

{#snippet content({ askOpen, toggleAsk }: { askOpen: boolean; toggleAsk: () => void })}
  <TopBar title="All inbox">
    {#snippet lead()}
      <Count value={shown.length} tone="muted" />
      <Segmented
        size="sm"
        label="Show"
        value={view}
        options={[
          { value: 'all', label: 'All' },
          { value: 'unread', label: 'Unread' },
          { value: 'agents', label: 'From agents' },
        ]}
        onchange={(v) => (view = v)}
      />
    {/snippet}
    {#snippet actions()}
      <Button variant="ghost" iconOnly icon="check-check" label="Mark all read" onpress={() => {
        list.forEach((m) => (m.unread = false));
        toast('Marked all as read', 'success');
      }} />
      <ThemeToggle />
      <Button variant="primary" icon="square-pen">New message</Button>
      <AskButton pressed={askOpen} onpress={toggleAsk} />
    {/snippet}
  </TopBar>
  <div class="ib-split">
    <div class="ib-listcol">
      <Toolbar size="sm" label="List">
        <Checkbox checked={false} ariaLabel="Select all" />
        <ToolbarButton icon="arrow-down-wide-narrow">Newest first</ToolbarButton>
        <span class="p-c3 p-sm p-ml-auto" style:padding-right="6px">{unread} unread</span>
      </Toolbar>
      {#if shown.length}
        <List label="Messages" focused>
          {#each ['Today', 'Yesterday'] as group (group)}
            {const rows = $derived(shown.filter((m) => m.group === group))}
            {#if rows.length}
              <GroupHead label={group} count={rows.length} />
              {#each rows as m (m.id)}
                {const p = $derived(projectByKey(m.project))}
                <ListRow multi unread={m.unread} selected={m.id === selectedId} draggable onpress={() => open(m.id)}>
                  {#snippet lead()}{@render sender(m)}{/snippet}
                  <div class="p-row-main">
                    <div class="p-row-line">
                      <span class="p-row-from">{fromName(m)}</span>
                      {#if m.badge}<Badge tone={m.badge.tone} icon={m.badge.icon}>{m.badge.label}</Badge>{/if}
                      <ProjectTag key={p.key} hue={p.hue} name={p.name} />
                      <span class="p-row-meta">{m.time}</span>
                    </div>
                    <div class="p-row-line"><span class="p-row-title">{m.subject}</span></div>
                    <div class="p-row-line">
                      {#each m.chips as c, i (i)}<ObjectChip {...c} />{/each}
                    </div>
                  </div>
                </ListRow>
              {/each}
            {/if}
          {/each}
        </List>
      {:else}
        <EmptyState icon="inbox" title="Nothing here" body="No messages match this view. Try another project or clear the search." />
      {/if}
    </div>
    <div class="ib-read">
      {#if selected}
        {const p = $derived(projectByKey(selected.project))}
        <Toolbar size="sm" plain label="Message">
          <SplitButton
            label="Reply"
            icon="reply"
            variant="primary"
            size="sm"
            menuLabel="More reply options"
            items={[
              { id: 'all', label: 'Reply all', icon: 'reply-all' },
              { id: 'fwd', label: 'Forward', icon: 'forward' },
            ]}
            onpress={() => toast(`Replying to ${fromName(selected)}`, 'info')}
            onselect={(id) => toast(id === 'all' ? 'Replying to all' : 'Forwarding', 'info')}
          />
          <ToolbarButton icon="archive" onpress={archive}>Archive</ToolbarButton>
          <ToolbarButton icon="alarm-clock">Snooze</ToolbarButton>
          <span class="p-vsep"></span>
          <ToolbarButton icon="circle-dot">Create item</ToolbarButton>
          <span class="p-ml-auto p-c3 p-sm">{position + 1} of {shown.length}</span>
          <ToolbarButton iconOnly icon="chevron-up" label="Previous" onpress={() => step(-1)} />
          <ToolbarButton iconOnly icon="chevron-down" label="Next" onpress={() => step(1)} />
        </Toolbar>
        <div class="ib-read-body">
          <div class="ib-subject">
            <h2 class="p-h2">{selected.subject}</h2>
            <ProjectTag key={p.key} hue={p.hue} name={p.name} />
          </div>
          <div class="p-letter">
            <div class="p-letter-head">
              {@render sender(selected)}
              <span class="p-letter-from">{fromName(selected)}</span>
              <span class="p-letter-to">to {me.name}</span>
              <span class="p-letter-time">{selected.time}</span>
            </div>
            <div class="ib-letter-body">
              {#each selected.body as para, i (i)}<p>{para}</p>{/each}
            </div>
          </div>
          <div class="p-hstack" style:gap="6px">
            <span class="p-c3 p-sm">Linked</span>
            {#each selected.chips as c, i (i)}<ObjectChip {...c} />{/each}
          </div>
          {#if selected.badge?.label === 'Needs you'}
            <div class="p-hstack" style:gap="6px">
              <Button size="sm" icon="git-pull-request" onpress={() => toast('Opened the diff', 'info')}>Review diff</Button>
              <Button size="sm" variant="primary" icon="check" onpress={() => toast('Approved - Claude is merging', 'success')}>Approve</Button>
            </div>
          {/if}
        </div>
      {:else}
        <EmptyState icon="mail" title="No message selected" body="Pick a message on the left to read it here." />
      {/if}
    </div>
  </div>
{/snippet}

<PageShell context={{ type: 'message', title: selected?.subject ?? 'Inbox' }} {sidebar} {content} />
