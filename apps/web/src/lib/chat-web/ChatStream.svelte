<script lang="ts">
	/*
	 * The open conversation (W36, spec 2.9): its head (title, description, linked chips, members, who is here,
	 * Pinned, Files in channel, ⋯), the day-divided, grouped messages, and the composer. Its system is the page's
	 * `ChatSystem`; this draws `chat.stream`.
	 */
	import { tick } from "svelte";
	import type { Hue } from "@yard/shared/ui";
	import type { ConversationMessageDto } from "@yard/shared/contract";
	import { AgentMark, agentMarkFor, Button, ChannelHead, DialogFooter, DialogHeader, Icon, IconButton, Menu, MenuDivider, MenuItem, Modal, Popover, SearchField, TextField } from "@yard/shared/ui";
	import ChatLinkPicker from "./ChatLinkPicker.svelte";
	import { messageFileName } from "#lib/messages/messages.svelte.ts";
	import Composer from "#lib/composer/Composer.svelte";
	import { composerProps } from "#lib/composer/composer.svelte.ts";
	import { composerLinks } from "#lib/composer/sources.svelte.ts";
	import ChatMessage from "./ChatMessage.svelte";
	import StartWorkDialog from "#lib/project/StartWorkDialog.svelte";
	import RefHover from "#lib/shell/chip/RefHover.svelte";

	import { agentHint, clock, composerPlaceholder, conversationProject, editLastKey, headTitle, isAgentDm, linkedRefs, searchSnippet, streamLines } from "./chat-model.ts";
	import type { ChatSystem } from "./chat.svelte.ts";
	import { messageFileSrc, type MessageStream } from "./message-stream.svelte.ts";
	import { messageActions } from "./message-actions.ts";
	import { ChannelSearch } from "./channel-search.svelte.ts";
	import type { Snippet } from "svelte";

	interface Props {
		chat: ChatSystem;
		stream: MessageStream;
		/** The phone: back to the list. */
		onback?: () => void;
		/** Mods' `chat.card` views, at the end of the log. */
		cards?: Snippet;
		/** The channel's search (a stand-in in the catalog); made here for the conversation when not given. */
		channelSearch?: ChannelSearch;
	}

	let { chat, stream, onback, cards, channelSearch }: Props = $props();
	// The project's Composer mod off (plan 05): its channels read only (the mods read are the project in view's). Agents still post.


	let log = $state<HTMLElement | null>(null); // ui-state: the message log, to keep it at the bottom
	let editing = $state<string | null>(null); // ui-state: the message being edited in place
	let pinnedAt = $state<HTMLElement | null>(null); // ui-state: the Pinned popover's anchor
	let filesAt = $state<HTMLElement | null>(null); // ui-state: the Files in channel popover's anchor
	let menuAt = $state<HTMLElement | null>(null); // ui-state: the channel menu's anchor
	let membersAt = $state<HTMLElement | null>(null); // ui-state: the members popover's anchor
	let renaming = $state<{ name: string; description: string } | null>(null); // ui-state: the Edit channel dialog's fields
	let agentsAt = $state<HTMLElement | null>(null); // ui-state: the Agents in this channel popover's anchor
	let linking = $state(false); // ui-state: the Link channel to an object picker is open

	const me = $derived(chat.deps.me()?.id ?? "");
	const conv = $derived(chat.byId(stream.id) ?? stream.conversation);
	// The composer is always on (spec D5).
	const composerOff = false;
	const agent = $derived(isAgentDm(conv, me));
	const kind = $derived(agent ? "agent" : conv.kind === "dm" ? "dm" : "channel");
	const lines = $derived(streamLines(stream.messages.filter((m) => !m.threadRootId || m.alsoInChannel)));
	const refs = $derived(linkedRefs(conv));
	const projectId = $derived(conversationProject(conv));
	const project = $derived(chat.deps.projects().find((p) => p.id === projectId) ?? null);
	const links = $derived(refs.filter((r) => r.type === "item").map((r) => ({ type: "issue" as const, id: r.id, title: r.id })));
	const here = $derived(chat.presence.at(`conversation:${conv.id}`));
	const pinned = $derived(chat.pinned);
	const openThread = $derived(chat.thread?.thread ?? null);
	const editActions = { set: (id: string | null) => (editing = id) };
	// The composer: the agent account an `@agent` goes to, and what the agent gets ("@claude gets this as a task").
	const model = $derived(chat.model);
	const hint = $derived(agentHint(conv, stream.composer.value, stream.composer.attachments.filter((a) => a.kind !== "link").length));
	const addable = $derived(chat.agents.filter((a) => !(conv.agents ?? []).some((x) => x.agentAccountId === a.accountId)));
	// The channel's search: made again for each conversation, so a query never carries over.
	const search = $derived(channelSearch ?? new ChannelSearch(stream.id));
	let found = $state<string | null>(null); // ui-state: the message a search hit or a pin just opened, marked a moment

	// Stays at the bottom as messages come, unless scrolled up to read.
	let atBottom = true;
	$effect(() => {
		void stream.messages.length;
		if (!log || !atBottom) return;
		void tick().then(() => log && (log.scrollTop = log.scrollHeight));
	});

	function scrolled() {
		if (!log) return;
		atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
		if (log.scrollTop < 40 && stream.more && stream.messages[0]) void older();
	}

	let loadingOlder = false;
	async function older() {
		if (loadingOlder || !log) return;
		loadingOlder = true;
		const from = log.scrollHeight;
		await stream.load(stream.messages[0]?.seq);
		await tick();
		if (log) log.scrollTop = log.scrollHeight - from;
		loadingOlder = false;
	}

	function editLast() {
		const last = stream.lastOwn;
		if (last) editing = last.id;
	}

	/** A pin or a search hit: opens its thread, or loads the main line back to it and scrolls there. */
	async function jump(message: ConversationMessageDto) {
		pinnedAt = null;
		atBottom = false;
		if (!(await chat.openMessage(message))) return;
		await tick();
		document.getElementById(`m-${message.id}`)?.scrollIntoView({ block: "center" });
		found = message.id;
		setTimeout(() => found === message.id && (found = null), 1600);
	}

	async function saveChannel() {
		if (!renaming) return;
		await chat.patch(conv.id, { name: renaming.name.trim() || conv.name, description: renaming.description.trim() || null });
		renaming = null;
	}
</script>

<section class="p-chat p-ld-main stream" aria-label={headTitle(conv)} data-chat-stream={conv.id}>
	<ChannelHead
		title={kind === "channel" ? headTitle(conv) : conv.name}
		{kind}
		description={conv.description ?? null}
		hue={project?.hue ?? null}
		project={project?.key && project.hue ? { key: project.key, name: project.name, hue: project.hue as Hue } : null}
		{links}
		members={kind === "dm" || kind === "channel" ? conv.members : []}
		{here}
		pinned={pinned.length}
		client={conv.visibility === "client_shared" ? "The project's client" : null}
		{onback}
		onpinned={(a) => (pinnedAt = a)}
		onfiles={(a) => ((filesAt = a), void chat.loadFiles())}
		onmembers={(a) => (membersAt = a)}
		onmenu={(a) => (menuAt = a)}
	>
		{#snippet actions()}
			{#if !onback}<IconButton label="Search in {kind === 'channel' ? 'channel' : 'conversation'}" onclick={() => (search.open ? search.close() : search.show())} data-channel-search-toggle><Icon name="search" size={16} /></IconButton>{/if}
		{/snippet}
	</ChannelHead>
	{#if search.open}
		<div class="csearch" data-channel-search>
			<div class="csearch-row">
				<SearchField class="csearch-field" value={search.query} onchange={(v) => search.type(v)} onsubmit={() => void search.run()} placeholder="Search in {headTitle(conv)}" autofocus />
				<IconButton label="Close search" onclick={() => search.close()}><Icon name="x" size={16} /></IconButton>
			</div>
			{#if search.error}
				<div class="p-alert danger" role="alert">{search.error}</div>
			{:else if search.loading && !search.results.length}
				<p class="p-c3 csearch-note">Searching…</p>
			{:else if search.searched && !search.results.length}
				<p class="p-c3 csearch-note">No messages hold “{search.searched}”.</p>
			{:else if search.results.length}
				<ul class="plist" aria-label="Search results">
					{#each search.results as m (m.id)}
						<li>
							<button type="button" class="prow" onclick={() => void jump(m)} data-search-hit={m.id}>
								<b>{m.author.name}</b>
								<span class="p-c3">{clock(m.createdAt)}</span>
								{#if m.threadRootId && !m.alsoInChannel}<span class="p-c3">in thread</span>{/if}
								<span class="ptext">{searchSnippet(m.body, search.searched ?? search.query)}</span>
							</button>
						</li>
					{/each}
				</ul>
				{#if search.more}<p class="p-c3 csearch-note">Showing the newest {search.results.length}. Search for more words to narrow it.</p>{/if}
			{/if}
		</div>
	{/if}
	<div class={["p-chat-log", stream.loaded && !lines.length && !stream.error && "top"]} bind:this={log} onscroll={scrolled} role="log" aria-live="polite" aria-label="Messages">
		{#if !stream.loaded}
			<p class="p-c3 note">Loading…</p>
		{:else if stream.error && !stream.messages.length}
			<div class="p-alert danger note" role="alert">{stream.error}</div>
		{:else if !lines.length}
			<!-- The start of the conversation sits at the top of the stream, as plain text (no box). -->
			<div class="intro" data-chat-intro>
				<span class="intro-icon" aria-hidden="true"><Icon name={kind === "agent" ? "bot" : kind === "dm" ? "user" : "hash"} size={20} /></span>
				<h2 class="intro-title">{kind === "agent" ? `Ask ${conv.name}` : kind === "dm" ? `This is the start of your messages with ${conv.name}` : `This is the start of ${headTitle(conv)}`}</h2>
				<p class="p-c2 intro-text">{conv.description ?? "Write the first message below."}</p>
			</div>
		{:else}
			{#if stream.more}<button type="button" class="p-btn ghost sm older" onclick={older}>Load older messages</button>{/if}
			<!-- The refs in the messages (mentions, `item:` links, a mod's entity) show their hover previews. -->
			<RefHover workspaceId={conv.workspaceId ?? null}>
			{#each lines as line (line.key)}
				{#if line.kind === "day"}
					<div class="p-daysep" role="separator">{line.label}</div>
				{:else}
					<ChatMessage found={found === line.message.id} message={line.message} cont={line.cont} threadOpen={openThread === line.message.id} threadHref={chat.href(conv.id, line.message.id)} editing={editing === line.message.id} {...messageActions(chat, stream, line.message, editActions)} />
				{/if}
			{/each}
			</RefHover>
		{/if}
		<!-- Mods' cards in the stream (plan O34 slot `chat.card`), which the route draws. -->
		{@render cards?.()}
	</div>
	{#if stream.error && stream.messages.length}<div class="p-alert danger err" role="alert">{stream.error}</div>{/if}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="send" onkeydowncapture={(e) => editLastKey(e, stream.composer.value, editLast)}>
		{#if composerOff}
			<div class="p-alert info" role="note" data-composer-off><Icon name="message-square" class="p-i" /><div>Composer is off in this project: the channel can be read, not written to.</div></div>
		{:else}
			<Composer
				{...composerProps(stream.composer)}
				placeholder={composerPlaceholder(conv)}
				sources={["upload", "link"]}
				objects={composerLinks(stream.composer).props}
				label={composerPlaceholder(conv)}
				model={model ? { value: { agent: model.provider, account: model.account ?? model.label }, accounts: chat.modelChoices, showAccount: true, onchange: (v) => chat.pickModel(v) } : null}
				onSubmit={() => void stream.send().then((ok) => ok && (atBottom = true))}
			>
				{#snippet tools()}{#if hint}<span class="p-c3 p-sm p-ell hint" data-agent-hint>{hint}</span>{/if}{/snippet}
			</Composer>
		{/if}
	</div>
</section>

{#if pinnedAt}
	<Popover anchor={pinnedAt} placement="bottom-end" width={340} label="Pinned" title="Pinned" onclose={() => (pinnedAt = null)}>
		{#if pinned.length}
			<ul class="plist">
				{#each pinned as m (m.id)}
					<li><button type="button" class="prow" onclick={() => void jump(m)}><b>{m.author.name}</b> <span class="p-c3">{clock(m.createdAt)}</span><span class="ptext">{m.body || "A file"}</span></button></li>
				{/each}
			</ul>
		{:else}
			<p class="p-c3">Nothing is pinned. Pin a message from its ⋯ menu.</p>
		{/if}
	</Popover>
{/if}

{#if filesAt}
	<Popover anchor={filesAt} placement="bottom-end" width={340} label="Files in channel" title="Files in channel" onclose={() => (filesAt = null)}>
		{#if chat.files.length}
			<ul class="plist">
				{#each chat.files as f (f.path)}
					<li><a class="prow" href={messageFileSrc(conv.workspaceId, f.path)} target="_blank" rel="noopener"><Icon name="file" size={14} /><span class="ptext">{messageFileName(f.path)}</span></a></li>
				{/each}
			</ul>
		{:else}
			<p class="p-c3">No files sent here yet.</p>
		{/if}
	</Popover>
{/if}

{#if membersAt}
	<Popover anchor={membersAt} placement="bottom-end" width={260} label="Members" title="{conv.members.length} members" onclose={() => (membersAt = null)}>
		<ul class="plist">
			{#each conv.members as p (p.id)}
				<li class="prow static">{p.name}{#if here.some((h) => h.id === p.id)}<span class="p-c3"> · here</span>{/if}</li>
			{/each}
		</ul>
	</Popover>
{/if}

{#if menuAt}
	<Menu anchor={menuAt} placement="bottom-end" width={220} label="Channel menu" onclose={() => (menuAt = null)}>
		{#if onback}
			<!-- On a phone the head drops these for the title's room (W38). -->
			<MenuItem icon="pin" onselect={() => (pinnedAt = menuAt)}>Pinned ({pinned.length})</MenuItem>
			{#if conv.members.length}<MenuItem icon="users" onselect={() => (membersAt = menuAt)}>Members ({conv.members.length})</MenuItem>{/if}
			<MenuDivider />
		{/if}
		<MenuItem icon="link" onselect={() => void chat.deps.copy(`${location.origin}${chat.href(conv.id)}`).then(() => chat.deps.notify("Link copied"))}>Copy link</MenuItem>
		<MenuItem icon="mail-open" onselect={() => void chat.markRead(conv.id)}>Mark as read</MenuItem>
		{#if conv.kind === "channel"}
			<MenuItem icon="link" onselect={() => (linking = true)}>Link channel to an object…</MenuItem>
		{/if}
		<MenuItem icon={conv.muted ? "bell-off" : "bell"} hint={conv.muted ? "Muted" : "All messages"} submenuLabel="Notifications">
			Notifications
			{#snippet submenu()}
				<MenuItem checked={!conv.muted} onselect={() => ((menuAt = null), void chat.setMuted(conv.id, false))}>All messages</MenuItem>
				<MenuItem checked={conv.muted} onselect={() => ((menuAt = null), void chat.setMuted(conv.id, true))}>Mute</MenuItem>
			{/snippet}
		</MenuItem>
		{#if kind !== "agent"}
			<MenuItem icon="bot" hint={String(conv.agents?.length ?? 0)} onselect={() => (agentsAt = menuAt)}>Agents in this {kind === "channel" ? "channel" : "conversation"}</MenuItem>
		{/if}
		{#if conv.kind === "channel"}
			<MenuItem icon="pencil" onselect={() => (renaming = { name: conv.name, description: conv.description ?? "" })}>Edit channel</MenuItem>
			<MenuDivider />
			<MenuItem icon="log-out" tone="danger" onselect={() => void chat.leave(conv.id)}>Leave channel</MenuItem>
			<MenuItem icon="archive" tone="danger" onselect={() => void chat.patch(conv.id, { archived: true })}>Archive channel</MenuItem>
		{/if}
	</Menu>
{/if}

{#if agentsAt}
	<Popover anchor={agentsAt} placement="bottom-end" width={280} label="Agents in this channel" title="Agents in {headTitle(conv)}" onclose={() => (agentsAt = null)}>
		{#if conv.agents?.length}
			<ul class="plist" aria-label="Agents here">
				{#each conv.agents as a (a.agentAccountId)}
					<li class="prow static agent">
						<AgentMark {...agentMarkFor(a.provider)} size="sm" /><span class="ptext">{a.name}</span>
						<Button size="sm" variant="ghost" onclick={() => void chat.removeAgent(conv.id, a.agentAccountId)}>Remove</Button>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="p-c3">No agents here. An agent you add answers when someone @-mentions it.</p>
		{/if}
		{#if addable.length}
			<p class="p-label p-c3 add-head">Add one of yours</p>
			<ul class="plist" aria-label="Add an agent">
				{#each addable as a (a.accountId)}
					<li><button type="button" class="prow" onclick={() => void chat.addAgent(conv.id, a.accountId)}><Icon name="plus" size={14} /><span class="ptext">{a.label}</span></button></li>
				{/each}
			</ul>
		{/if}
	</Popover>
{/if}

{#if linking}
	<ChatLinkPicker {chat} label="Link channel to an object" onpick={(ref) => void chat.linkObject(conv.id, ref)} onclose={() => (linking = false)} />
{/if}

{#if renaming}
	<Modal label="Edit channel" width={460} onclose={() => (renaming = null)}>
		<DialogHeader title="Edit {headTitle(conv)}" />
		<div class="form">
			<TextField label="Name" value={renaming.name} oninput={(v) => renaming && (renaming.name = v)} autofocus onenter={saveChannel} />
			<TextField label="Description" value={renaming.description} oninput={(v) => renaming && (renaming.description = v)} onenter={saveChannel} />
		</div>
		<DialogFooter>
			<Button variant="ghost" onclick={() => (renaming = null)}>Cancel</Button>
			<Button variant="primary" onclick={saveChannel}>Save</Button>
		</DialogFooter>
	</Modal>
{/if}

<!-- Make item from a pull request card: the one create path (`StartWorkDialog`, `ItemCreate.from`). -->
<StartWorkDialog dialog={chat.startWork} />

<style>
	.stream {
		flex: 1;
		min-width: 0;
		height: 100%;
	}
	.note {
		margin: auto 16px 8px;
	}
	.intro {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 16px 20px 12px;
	}
	.intro-icon {
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		margin-bottom: 6px;
		border-radius: var(--r-3);
		background: var(--sunken);
		color: var(--text-2);
	}
	.intro-title {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 650;
	}
	.intro-text {
		margin: 0;
	}
	.send {
		flex: none;
		padding: 0 12px 12px;
	}
	.err {
		margin: 0 12px 6px;
	}
	.older {
		align-self: center;
		margin-bottom: 6px;
	}
	.plist {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
		max-height: 360px;
		overflow: auto;
	}
	.prow {
		display: flex;
		align-items: baseline;
		gap: 6px;
		width: 100%;
		padding: 6px 8px;
		border-radius: var(--r-2);
		text-align: left;
		color: inherit;
		background: none;
		border: 0;
		font: inherit;
		cursor: pointer;
	}
	.prow.static {
		cursor: default;
	}
	.prow.agent {
		align-items: center;
	}
	.add-head {
		margin: 8px 8px 2px;
	}
	.hint {
		min-width: 0;
	}
	/* A narrow conversation (a phone, or beside an open thread): the hint gives the model and Send their room. */
	@container p-ld-pane (max-width: 479px) {
		.hint {
			display: none;
		}
	}
	.prow:hover:not(.static) {
		background: var(--hover);
		text-decoration: none;
	}
	.ptext {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.csearch {
		flex: none;
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 8px 16px;
		border-bottom: 1px solid var(--line);
	}
	.csearch-row {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.csearch-row :global(.csearch-field) {
		flex: 1;
		min-width: 0;
	}
	.csearch-note {
		margin: 0;
		padding: 2px 8px;
	}
	.form {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 4px 0 12px;
	}
	/* The phone (W38): the conversation takes the screen; its head buttons are 44px tap targets. */
	:global(.p-phone) .stream :global([data-channel-head] .p-ib),
	:global(.p-phone) .stream :global([data-channel-head] .p-btn),
	:global(.p-phone) .stream :global(.p-composer .p-ib) {
		min-width: 44px !important;
		min-height: 44px !important;
	}
	:global(.p-phone) .send {
		padding: 0 8px calc(8px + env(safe-area-inset-bottom));
	}
	/* A narrow conversation (a phone, or beside an open thread). */
	@container p-ld-pane (max-width: 479px) {
		/* The title keeps the room: the members and Pinned are in ⋯ and the members popover's own row on a desktop. */
		.stream :global([data-channel-head] .members),
		.stream :global([data-channel-head] [data-pinned]),
		.stream :global([data-channel-head] .desc) {
			display: none !important;
		}
		.stream :global([data-channel-head] .title) {
			min-width: 0;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
		.intro {
			padding: 12px 16px;
		}
	}
</style>
