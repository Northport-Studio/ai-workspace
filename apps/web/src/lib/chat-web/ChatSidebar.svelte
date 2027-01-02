<script lang="ts">
	/*
	 * Chat's list (W36, spec 2.9): Threads and Mentions, then Org channels, Project channels (the project's colour
	 * dot, "with client" when a client can read it), Direct messages and Agents. New channel and New message open their
	 * dialogs; the foot sets my status. With the messages mod off only Agents shows, and says why.
	 */
	import { Avatar, Badge, Button, DialogFooter, DialogHeader, EmptyState, Icon, IconButton, Menu, MenuItem, Modal, SearchField, Segmented, TextField } from "@yard/shared/ui";
	import { STATUS_LABEL, type ChatRow, type ChatStatus } from "./chat-model.ts";
	import type { ChatSystem } from "./chat.svelte.ts";

	interface Props {
		chat: ChatSystem;
		/** Drawn in the shell's sidebar: no title, ground or scroller of its own. */
		inShell?: boolean;
	}

	let { chat, inShell = false }: Props = $props();

	let newChannel = $state<{ name: string; description: string; projectId: string; shared: "members" | "org" | "client_shared" } | null>(null); // ui-state: the New channel dialog's fields
	let newDm = $state<{ query: string; picked: string[] } | null>(null); // ui-state: the New message dialog's search and picks
	let statusAt = $state<HTMLElement | null>(null); // ui-state: the status menu's anchor
	let query = $state(""); // ui-state: Search chat, narrowing the list to the rows it names

	const q = $derived(query.trim().toLowerCase());
	// Searching: only the rows whose name holds it, and only the sections that keep one.
	const sections = $derived(q ? chat.sections.map((s) => ({ ...s, rows: s.rows.filter((r) => r.label.toLowerCase().includes(q) || r.people.some((p) => p.name.toLowerCase().includes(q))) })).filter((s) => s.rows.length) : chat.sections);
	const current = $derived(chat.current);
	const me = $derived(chat.deps.me());
	const channels = $derived(sections.filter((s) => s.id === "org" || s.id === "project").reduce((n, s) => n + s.rows.length, 0));
	const projects = $derived(chat.deps.projects());
	const others = $derived(chat.deps.people().filter((p) => p.id !== me?.id));
	const found = $derived(newDm ? others.filter((p) => p.name.toLowerCase().includes(newDm!.query.trim().toLowerCase())) : []);
	const online = $derived(new Set(chat.presence.people.map((p) => p.id)));

	const href = (row: ChatRow) => chat.href(row.key);

	async function makeChannel() {
		if (!newChannel?.name.trim()) return;
		const { name, description, projectId, shared } = newChannel;
		const visibility = projectId ? (shared === "client_shared" ? "client_shared" : "project") : shared === "client_shared" ? "members" : shared;
		if (await chat.createChannel({ name, description, projectId: projectId || null, visibility })) newChannel = null;
	}

	async function makeDm() {
		if (!newDm?.picked.length) return;
		if (await chat.createDm(newDm.picked)) newDm = null;
	}

	const toggle = (id: string) => newDm && (newDm.picked = newDm.picked.includes(id) ? newDm.picked.filter((p) => p !== id) : [...newDm.picked, id]);
	const STATUSES: ChatStatus[] = ["active", "focusing", "away"];
</script>

<nav class={inShell ? "in-shell" : "p-ld-list side"} aria-label="Conversations" data-chat-sidebar>
	{#if !inShell}<div class="top">
		<h1 class="title">Chat</h1>
		<span class="grow"></span>
		{#if !chat.peopleOff}
			<IconButton label="New message" onclick={() => (newDm = { query: "", picked: [] })}><Icon name="message-square-plus" size={16} /></IconButton>
		{/if}
	</div>{/if}
	<div class="search">
		<SearchField value={query} onchange={(v) => (query = v)} placeholder="Search chat" onsubmit={() => { const first = sections[0]?.rows[0]; if (first) { chat.deps.goto(href(first)); query = ""; } }} />
	</div>
	<div class="scroll">
		{#if q && !sections.length}<p class="p-c2 empty" data-chat-search-empty>No conversation is called “{query.trim()}”.</p>{/if}
		{#if q}
			<!-- Searching: Threads and Mentions step aside for the matches. -->
		{:else if !chat.peopleOff}
			<div class="p-nav">
				<a class="p-nav-item" href={chat.href("threads")} aria-current={current === "threads" ? "page" : undefined}><Icon name="messages-square" size={16} /><span class="p-nav-label">Threads</span></a>
				<a class="p-nav-item" href={chat.href("mentions")} aria-current={current === "mentions" ? "page" : undefined}
					><Icon name="at-sign" size={16} /><span class="p-nav-label">Mentions</span>{#if chat.mentionCount}<span class="p-nav-count strong">{chat.mentionCount}</span>{/if}</a
				>
			</div>
		{:else}
			<div class="p-alert info off" role="note" data-chat-off>
				<Icon name="info" size={14} /><span>People chat is off for this org. You can still talk to your agents.</span>
			</div>
		{/if}

		{#if chat.error}<div class="p-alert danger off" role="alert">{chat.error}</div>{/if}

		{#each sections as section (section.id)}
			<div class="section" data-section={section.id}>
				<div class="head">
					<span class="p-c2 label">{section.title}</span>
					{#if section.id === "org" || section.id === "project"}
						<IconButton label="New channel" size={22} onclick={() => (newChannel = { name: "", description: "", projectId: section.id === "project" ? (projects[0]?.id ?? "") : "", shared: section.id === "project" ? "members" : "org" })}><Icon name="plus" size={14} /></IconButton>
					{:else if section.id === "dm"}
						<IconButton label="New message" size={22} onclick={() => (newDm = { query: "", picked: [] })}><Icon name="plus" size={14} /></IconButton>
					{:else if section.id === "agents"}
						<IconButton label="New agent DM" size={22} onclick={() => chat.deps.goto(chat.href("agent/new"))}><Icon name="plus" size={14} /></IconButton>
					{/if}
				</div>
				{#if section.rows.length}
					<div class="p-nav">
						{#each section.rows as row (row.key)}
							<a class="p-nav-item" class:p-chan={row.hue !== null} class:is-unread={row.unread > 0} class:muted={row.muted} href={href(row)} aria-current={current === row.key ? "page" : undefined} data-chat-row={row.key}>
								{#if row.kind === "agent"}
									<Icon name="bot" size={16} />
								{:else if row.kind === "dm"}
									<span class="dm">
										<Avatar name={row.people[0]?.name ?? row.label} seed={row.people[0]?.id} size={18} />
										{#if row.people.some((p) => online.has(p.id))}<span class="dot" aria-label="Here now"></span>{/if}
									</span>
								{:else if row.hue !== null}
									<span class="p-pdot p-hue{row.hue}" aria-hidden="true"></span>
								{:else}
									<Icon name={row.kind === "project" ? "building-2" : "hash"} size={16} />
								{/if}
								<span class="p-nav-label">{row.label}</span>
								{#if row.client}<Badge tone="outline">with client</Badge>{/if}
								{#if row.unread > 0}<span class="p-nav-count strong">{row.unread}</span>{/if}
								{#if row.working}<span class="p-c2 working" aria-label="Working">working</span>{/if}
							</a>
						{/each}
					</div>
				{:else if section.id === "org" && !channels}
					<EmptyState title="Start a channel" icon="hash">
						Channels are where the org talks: one per topic or project.
						{#snippet action()}<Button size="sm" icon="plus" onclick={() => (newChannel = { name: "", description: "", projectId: "", shared: "org" })}>New channel</Button>{/snippet}
					</EmptyState>
				{:else if section.id === "agents"}
					<p class="p-c2 empty">Connect an agent account in Settings to talk to it here.</p>
				{/if}
			</div>
		{/each}
	</div>
	<div class="foot">
		<button type="button" class="p-btn ghost sm status" aria-haspopup="menu" aria-expanded={!!statusAt} onclick={(e) => (statusAt = e.currentTarget)}>
			{#if me}<Avatar name={me.name} seed={me.id} size={18} />{/if}
			<span class="st st-{chat.status ?? 'none'}" aria-hidden="true"></span>
			<span>{chat.status ? STATUS_LABEL[chat.status] : "Set a status"}</span>
		</button>
	</div>
</nav>

{#if statusAt}
	<Menu anchor={statusAt} placement="top-start" width={200} label="My status" onclose={() => (statusAt = null)}>
		{#each STATUSES as s (s)}
			<MenuItem icon={s === "away" ? "eye-off" : s === "focusing" ? "bell" : "circle-dot"} onselect={() => chat.setStatus(s)}>{STATUS_LABEL[s!]}</MenuItem>
		{/each}
		<MenuItem icon="x" onselect={() => chat.setStatus(null)}>Clear status</MenuItem>
	</Menu>
{/if}

{#if newChannel}
	<Modal label="New channel" width={480} onclose={() => (newChannel = null)}>
		<DialogHeader title="New channel" description="A place for the org, or for one project, to talk." />
		<div class="form">
			<TextField label="Name" placeholder="design-reviews" prefix="#" value={newChannel.name} oninput={(v) => newChannel && (newChannel.name = v)} autofocus onenter={makeChannel} />
			<TextField label="Description" placeholder="What it is for" value={newChannel.description} oninput={(v) => newChannel && (newChannel.description = v)} />
			<label class="field">
				<span class="p-c3">Project</span>
				<select class="p-input" value={newChannel.projectId} onchange={(e) => newChannel && (newChannel.projectId = e.currentTarget.value)}>
					<option value="">None (an org channel)</option>
					{#each projects as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
				</select>
			</label>
			<Segmented
				label="Who can read it"
				items={newChannel.projectId
					? [
							{ value: "members", label: "The project" },
							{ value: "client_shared", label: "With client" },
						]
					: [
							{ value: "org", label: "Everyone in the org" },
							{ value: "members", label: "Members only" },
						]}
				value={newChannel.shared}
				onchange={(v) => newChannel && (newChannel.shared = v as "members" | "org" | "client_shared")}
			/>
		</div>
		<DialogFooter>
			<Button variant="ghost" onclick={() => (newChannel = null)}>Cancel</Button>
			<Button variant="primary" disabled={!newChannel.name.trim()} onclick={makeChannel}>Create channel</Button>
		</DialogFooter>
	</Modal>
{/if}

{#if newDm}
	<Modal label="New message" width={440} onclose={() => (newDm = null)}>
		<DialogHeader title="New message" description="Pick one person, or a few for a group message." />
		<div class="form">
			<TextField type="search" placeholder="Find people" value={newDm.query} oninput={(v) => newDm && (newDm.query = v)} autofocus onenter={makeDm} ariaLabel="Find people" />
			<ul class="people">
				{#each found as p (p.id)}
					<li>
						<label class="person">
							<input type="checkbox" checked={newDm.picked.includes(p.id)} onchange={() => toggle(p.id)} />
							<Avatar name={p.name} seed={p.id} size={20} />
							<span>{p.name}</span>
						</label>
					</li>
				{:else}
					<li class="p-c3">No one matches.</li>
				{/each}
			</ul>
		</div>
		<DialogFooter>
			<Button variant="ghost" onclick={() => (newDm = null)}>Cancel</Button>
			<Button variant="primary" disabled={!newDm.picked.length} onclick={makeDm}>Open</Button>
		</DialogFooter>
	</Modal>
{/if}

<style>
	/* In the shell's sidebar, which scrolls and pads: the search and the status keep to its edges. */
	.in-shell .search {
		padding: 0 2px 6px;
	}
	.in-shell .scroll {
		overflow: visible;
		padding: 0 0 8px;
	}
	.in-shell .foot {
		padding: 6px 0;
	}
	/* Pane's list/detail (`.p-ld-list`) gives the list its width, display and border. */
	.side {
		background: var(--sunken);
	}
	.top {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 10px 10px 6px 14px;
	}
	.search {
		flex: none;
		padding: 0 10px 6px;
	}
	.title {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 600;
	}
	.grow {
		flex: 1;
	}
	.scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 0 6px 8px;
	}
	.section {
		margin-top: 10px;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0 4px 2px 8px;
	}
	.label {
		font-size: var(--text-sm);
		font-weight: 500;
	}
	.muted {
		color: var(--text-3);
	}
	.dm {
		position: relative;
		display: inline-flex;
	}
	.dot {
		position: absolute;
		right: -1px;
		bottom: -1px;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--success);
		box-shadow: 0 0 0 2px var(--sunken);
	}
	.off {
		margin: 4px 4px 0;
	}
	.empty {
		margin: 2px 8px;
		font-size: var(--text-sm);
	}
	.foot {
		border-top: 1px solid var(--line);
		padding: 6px;
	}
	.status {
		width: 100%;
		justify-content: flex-start;
		gap: 8px;
	}
	.st {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--text-3);
	}
	.st-active {
		background: var(--success);
	}
	.st-focusing {
		background: var(--accent);
	}
	.form {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 4px 0 12px;
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.people {
		list-style: none;
		margin: 0;
		padding: 0;
		max-height: 280px;
		overflow: auto;
	}
	.person {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 5px 6px;
		border-radius: var(--r-2);
	}
	.person:hover {
		background: var(--hover);
	}
	.working {
		margin-left: auto;
		font-size: var(--text-sm);
	}
	/* The phone (W38): every row and section button is a 44px tap target. */
	:global(.p-phone) .side :global(.p-nav-item) {
		min-height: 44px;
	}
	:global(.p-phone) .side :global(.p-ib) {
		min-width: 44px !important;
		min-height: 44px !important;
	}
</style>
