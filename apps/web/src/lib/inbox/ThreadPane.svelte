<script lang="ts">
	import { AgentMark, agentMarkFor, AttachPicker, Avatar, AvatarStack, Badge, Button, EmptyState, Icon, IconButton, Letter, Menu, MenuItem, SplitButton, Spinner, ThreadInfo, type AgentAccountChoice, type AttachItem, type SplitItem, type ThreadField, type ThreadLink, type ThreadOffer } from "@yard/shared/ui";
	import type { InboxMessage, InboxReply } from "@yard/shared/contract";
	import { entityKey } from "@yard/shared/entity";
	import { entityOfItem } from "@yard/shared/ui/dnd/entity.ts";
	import type { DragItem } from "@yard/shared/ui/dnd/item.ts";
	import { rawFileUrl } from "#lib/code/roots.ts";
	import AgentReply from "#lib/chat/AgentReply.svelte";
	import { replyChips } from "#lib/chat/message-mentions.ts";
	import Composer from "#lib/composer/Composer.svelte";
	import { composerLinks } from "#lib/composer/sources.svelte.ts";
	import { downloadUrl } from "#lib/files/download.ts";
	import { composerProps } from "#lib/composer/composer.svelte.ts";
	import { agentBadge, statusMark } from "#lib/items/format.ts";
	import RefHover from "#lib/shell/chip/RefHover.svelte";
	import { plainBody } from "#lib/ask/ask-panel.svelte.ts";
	import { agentName, badgeOf, linkChip, positionText, rowTime, SOURCE_ICON, SOURCE_LABEL, STATUS_ITEMS } from "./inbox-model.ts";
	import type { InboxSystem } from "./inbox.svelte.ts";

	/**
	 * The open thread (`inbox.html`'s reading pane): the toolbar (Reply with its other ways — Reply all, Reply
	 * tomorrow, Send when the tests pass —, Archive, Snooze, Move to folder, Create item, "2 of 31", previous and next,
	 * More with Link to… and Delete), the subject, what it is and its offers (`ThreadInfo`, with the item's status and a
	 * linked bar things drop on), the mail with the reply box, and the chat inside it: team and agents, which the sender
	 * never sees, with attachments and the agent to ask.
	 */
	interface Props {
		inbox: InboxSystem;
		/** On a phone the pane is a screen of its own, with Back. */
		phone?: boolean;
	}

	let { inbox, phone = false }: Props = $props();

	// ui-state: which menu of the toolbar is open, and where
	let menu = $state<{ kind: "snooze" | "folder" | "more" | "share"; at: HTMLElement } | null>(null);
	// ui-state: Share to chat's channels, once read (null while they load)
	let channels = $state<{ id: string; name: string }[] | null>(null);
	// ui-state: the Link to… picker is open, with the org's items it offers (null while they load)
	let linking = $state<{ items: AttachItem[] | null; busy: string | null } | null>(null);
	// ui-state: letters opened from their collapsed line
	let opened = $state<Set<string>>(new Set());

	// ui-state: something is dragged over the linked bar
	let dropOver = $state(false);

	const t = $derived(inbox.current);
	const project = $derived(t ? inbox.projectOf(t.projectId) : null);
	const badge = $derived(t ? badgeOf(t) : null);
	const letters = $derived(inbox.messages.filter((m) => m.kind !== "event"));
	const events = $derived(inbox.messages.filter((m) => m.kind === "event"));
	const chips = $derived(replyChips(inbox.deps.org() ? { org: inbox.deps.org()!.slug, scope: project?.key ?? "all" } : null));
	const isMail = $derived(t?.source === "mail");
	/**
	 * About an item (an agent's question, a review, failed tests): what it says, its answers and the way to the item,
	 * where the conversation is. The thread's status, fields, links and a chat of its own stay under Details.
	 */
	const aboutItem = $derived(t && !isMail ? (t.links.find((l) => l.startsWith("item:")) ?? (t.aboutItemId ? `item:${t.aboutItemId}` : null)) : null);
	// ui-state: the thread whose details are open
	let detailed = $state<string | null>(null);
	const brief = $derived(!!aboutItem && detailed !== t?.id);

	const fields = $derived.by((): ThreadField[] => {
		if (!t) return [];
		const out: ThreadField[] = [];
		const about = t.links.find((l) => l.startsWith("item:"));
		if (about) out.push({ label: "About", value: "", chip: { type: "issue", title: linkChip(about).label, href: inbox.hrefOf(about) } });
		const issue = inbox.issue;
		if (issue) {
			const agent = agentBadge(issue.agentState);
			out.push({ label: "Issue status", value: `${issue.key} · ${statusMark(issue.status).label}${agent ? ` · ${agent.label}` : ""}`, icon: statusMark(issue.status).icon });
		}
		if (t.replyDueAt) out.push({ label: "Reply due", value: new Date(t.replyDueAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }), icon: "alarm-clock" });
		out.push({ label: "Owner", value: inbox.personName(t.ownerId) ?? "Nobody", icon: "user" });
		// `agent:codex` says who the thread is from, which its row and mark show.
		const labels = t.labels.filter((l) => !l.startsWith("agent:"));
		if (labels.length) out.push({ label: "Labels", value: labels.join(", "), icon: "tag" });
		return out;
	});
	const links = $derived(
		(t?.links ?? []).map((ref): ThreadLink => {
			const c = linkChip(ref);
			return { ref, type: c.type, title: c.label, href: inbox.hrefOf(ref) };
		}),
	);
	const offers = $derived(
		(t?.offers ?? []).map((o): ThreadOffer => ({ id: o.id, label: o.label, kind: o.kind, options: o.options, done: o.doneAt ? `${o.label}: ${o.result ?? "done"}${o.doneBy ? ` by ${inbox.personName(o.doneBy) ?? "someone"}` : ""}` : null })),
	);
	const via = $derived.by(() => {
		if (!t) return null;
		const parts: string[] = [];
		const first = inbox.messages.find((m) => m.kind === "mail_in");
		if (first?.fromAddr) parts.push(`via ${first.fromAddr}`);
		if (project) parts.push(`in ${project.name}`);
		if (t.entry?.reason === "rule") parts.push("filed by a rule");
		return parts.join(" · ") || null;
	});

	const sender = (m: InboxMessage) => m.fromName ?? m.fromAddr ?? (m.authorId ? (inbox.personName(m.authorId) ?? "You") : "Someone");
	const time = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });

	function take(id: string, answer?: string) {
		const offer = t?.offers.find((o) => o.id === id);
		if (t && offer) void inbox.take(t.id, offer, answer);
	}

	/** Link to…: the thread's own links and the org's items, searchable, and making an item of the thread. */
	const CREATE = "new:item";
	async function openLinking() {
		linking = { items: null, busy: null };
		const org = inbox.deps.org();
		let found: AttachItem[] = [];
		try {
			found = org ? (await inbox.client.items(org.id)).map((i) => ({ key: `item:${i.key}`, title: `${i.key} ${i.title}`, label: statusMark(i.status).label, icon: "circle-dot" as const, group: "Issues" })) : [];
		} catch {
			// Offer what the thread knows.
		}
		const suggested = (t?.links ?? []).filter((l) => !found.some((f) => f.key === l)).map((l) => ({ key: l, title: linkChip(l).label, label: "Linked", icon: "link" as const, group: "Suggested" }));
		if (linking) linking = { ...linking, items: [...(t && !t.aboutItemId ? [{ key: CREATE, title: "Create issue from thread", label: "New", icon: "plus" as const, group: "Suggested" }] : []), ...suggested, ...found] };
	}

	/** Share to chat…: the More menu turns into the org's channels; picking one posts the thread there as a card. */
	function openSharing() {
		if (!menu) return;
		menu = { ...menu, kind: "share" };
		channels = null;
		void inbox.shareChannels().then((list) => (channels = list));
	}

	async function pickLink(item: AttachItem) {
		if (!t || !linking) return;
		linking = { ...linking, busy: item.key };
		if (item.key === CREATE) await inbox.toItem(t.id);
		else await inbox.link(t.id, [item.key]);
		linking = null;
	}

	function dropLink(items: DragItem[]) {
		dropOver = false;
		if (!t) return;
		const refs = items.map((i) => entityOfItem(i)).filter((e) => !!e).map((e) => entityKey(e!));
		if (refs.length) void inbox.link(t.id, refs);
	}

	/** The reply's ways (`inbox.html`'s Reply caret). */
	const replyItems = $derived.by((): SplitItem[] => [
		{ id: "all", label: "Reply all", icon: "reply-all", hint: "⇧R" },
		{ id: "tomorrow", label: "Reply tomorrow", icon: "alarm-clock", hint: "08:00" },
		...(t?.aboutItemId ? [{ id: "tests", label: "Send when tests pass", icon: "flask-conical" as const }] : []),
	]);
	function startReply(mode: typeof inbox.replyMode) {
		inbox.replyMode = mode;
		inbox.replying = true;
	}
	function sendReply() {
		let schedule: InboxReply["schedule"];
		if (inbox.replyMode === "tomorrow") schedule = { at: inbox.snoozeChoices(t!.id).find((c) => c.id === "tomorrow")!.until! };
		else if (inbox.replyMode === "tests" && t?.aboutItemId) schedule = { condition: { kind: "run_passed", itemId: t.aboutItemId } };
		void inbox.reply({ all: inbox.replyMode === "all", schedule }).then((ok) => ok && (inbox.replyMode = "reply"));
	}
	const replyLabel = $derived(inbox.replyMode === "all" ? "Reply all" : inbox.replyMode === "tomorrow" ? "Send tomorrow 08:00" : inbox.replyMode === "tests" ? "Send when tests pass" : "Send reply");
	const replyTo = $derived.by(() => {
		if (inbox.replyMode !== "all") return letters.at(-1) ? sender(letters.at(-1)!) : "the sender";
		const { to, cc } = inbox.replyAll();
		return [...to, ...cc].join(", ") || "everyone";
	});

	/** The chat's agent picker: the org's agent accounts; the picked one joins the chat. */
	const accounts = $derived(inbox.agents.map((a): AgentAccountChoice & { id: string } => ({ id: a.accountId, agent: a.provider, account: a.label })));
	const chatModel = $derived.by(() => {
		const chat = inbox.chat;
		if (!chat || !accounts.length) return null;
		const value = accounts.find((a) => a.id === chat.agent) ?? accounts[0]!;
		return { value, accounts, showAccount: accounts.length > 1, onchange: (v: AgentAccountChoice) => chat.pickAgent(accounts.find((a) => a.agent === v.agent && a.account === v.account)?.id ?? value.id) };
	});
	const people = $derived.by(() => {
		const seen = new Map<string, { id: string; name: string }>();
		for (const m of inbox.chat?.messages ?? []) if (!m.byAgent) seen.set(m.author.id, { id: m.author.id, name: m.author.name });
		return [...seen.values()];
	});
	const chatAgents = $derived([...new Set((inbox.chat?.messages ?? []).filter((m) => m.byAgent).map((m) => m.agent?.label ?? agentName(m.agent?.provider ?? "claude")))]);

	const pick = (kind: "snooze" | "folder" | "more") => (e: MouseEvent) => (menu = { kind, at: e.currentTarget as HTMLElement });
</script>

<section class="pane" aria-label="Thread" data-thread-pane={t?.id ?? ""}>
	{#if !t}
		<EmptyState size="page" title="Nothing open" icon="inbox">Pick a thread, or press J to start at the top.</EmptyState>
	{:else}
		<div class="p-toolbar plain sm bar">
			{#if phone}
				<IconButton label="Back" onclick={() => inbox.close()} data-inbox="back"><Icon name="arrow-left" class="p-i" /></IconButton>
			{/if}
			{#if isMail}<SplitButton size="sm" label="Reply" icon="reply" items={replyItems} menuLabel="More ways to reply" onclick={() => startReply("reply")} onselect={(id) => startReply(id as typeof inbox.replyMode)} />{/if}
			<Button size="sm" icon="archive" label="Archive" onclick={() => void inbox.archive(t.id)} data-inbox="archive">{phone ? "" : "Archive"}</Button>
			<Button size="sm" icon="alarm-clock" label="Snooze" haspopup="menu" onclick={pick("snooze")} data-inbox="snooze">{phone ? "" : "Snooze"}</Button>
			{#if !phone}
				<Button size="sm" icon="folder" haspopup="menu" onclick={pick("folder")}>Move to</Button>
				{#if !t.aboutItemId}<Button size="sm" icon="circle-dot" onclick={() => void inbox.toItem(t.id)} data-inbox="to-item">Create item</Button>{/if}
			{/if}
			<span class="p-ml-auto p-c3 p-sm">{positionText(inbox.list, t.id)}</span>
			<IconButton label="Previous" shortcut="K" onclick={() => inbox.step(-1)}><Icon name="chevron-up" class="p-i" /></IconButton>
			<IconButton label="Next" shortcut="J" onclick={() => inbox.step(1)}><Icon name="chevron-down" class="p-i" /></IconButton>
			<IconButton label="More" haspopup="menu" onclick={pick("more")}><Icon name="ellipsis" class="p-i" /></IconButton>
		</div>

		<!-- svelte-ignore a11y_no_static_element_interactions (only the linked bar's look while something is dragged) -->
		<div class="scroll" ondragover={(e) => (dropOver = !!(e.target as HTMLElement).closest?.("[data-linkbar]"))} ondragleave={() => (dropOver = false)} ondrop={() => (dropOver = false)}>
			<div class="subject">
				<h2 class="p-h2">{t.subject}</h2>
				{#if badge}<Badge tone={badge.tone} icon={badge.icon}>{badge.label}</Badge>{/if}
				{#if project}<span class="p-proj" title={project.name}><span class="p-pdot p-hue{project.hue}" aria-hidden="true"></span>{project.key ?? project.name}</span>{/if}
			</div>

			{#if brief}{@render said()}{/if}
			<!-- Its links (`item:SHED-41`, a mod's entity) show their hover previews. -->
			<RefHover workspaceId={t.projectId ?? null}>
			<ThreadInfo
				{brief}
				source={{ label: SOURCE_LABEL[t.source], icon: SOURCE_ICON[t.source] }}
				{via}
				status={t.status}
				statuses={STATUS_ITEMS}
				{fields}
				{links}
				offers={brief ? offers.filter((o) => o.kind !== "open") : offers}
				busy={inbox.busy}
				onstatus={(v) => void inbox.setStatus(t.id, v as typeof t.status)}
				onunlink={(ref) => void inbox.link(t.id, [], [ref])}
				onlink={() => void openLinking()}
				ondroplink={dropLink}
				dropState={dropOver ? "over" : "idle"}
				ontake={take}
				ondone={() => void inbox.done(t.id)}
			>
				{#snippet actions()}
					{#if aboutItem}
						<Button size="sm" variant={offers.some((o) => !o.done && o.kind !== "open") ? "secondary" : "primary"} icon="circle-dot" href={inbox.hrefOf(aboutItem)} data-inbox="open-item">Open {inbox.issue?.key ?? "item"}</Button>
						<Button size="sm" variant="ghost" onclick={() => (detailed = brief ? t.id : null)}>{brief ? "Details" : "Hide details"}</Button>
					{:else if t.aboutItemId}<Button size="sm" icon="circle-dot" href={inbox.hrefOf(`item:${t.aboutItemId}`)}>Open item</Button>{/if}
					{#if isMail && t.aboutItemId}<Button size="sm" icon="send" onclick={() => startReply("tests")} data-inbox="send-green">Send when green</Button>{/if}
					{#each brief ? [] : inbox.snoozeChoices(t.id).filter((c) => c.condition) as c (c.id)}
						<Button size="sm" icon="alarm-clock" onclick={() => void inbox.snooze(t.id, c)}>Snooze {c.label.toLowerCase()}</Button>
					{/each}
				{/snippet}
			</ThreadInfo>
			</RefHover>
			{#if !brief}{@render said()}{/if}
			{#snippet said()}
			{#if inbox.detailLoading && !inbox.messages.length}
				<div class="wait"><Spinner size={16} /></div>
			{/if}
			{#if !letters.length && !events.length && !inbox.detailLoading}
				<p class="preview">{t.preview}</p>
			{/if}
			{#each letters as m, i (m.id)}
				{@const collapsed = i < letters.length - 1 && !opened.has(m.id)}
				<Letter
					from={sender(m)}
					to={m.toAddrs.length ? `${m.fromAddr ?? ""} to ${m.toAddrs.join(", ")}` : null}
					cc={m.ccAddrs.length ? m.ccAddrs.join(", ") : null}
					time={time(m.sentAt ?? m.createdAt)}
					body={m.bodyText}
					attachments={m.attachments.map((a) => ({ name: a.name, meta: `${Math.max(1, Math.round(a.size / 1024))} KB${a.linkedItemId ? " · linked to an item" : a.stored ? "" : " · not kept"}`, href: a.stored && a.path && inbox.workspaceOf(t) ? downloadUrl(rawFileUrl(inbox.workspaceOf(t)!, { scope: "workspace" }, a.path)) : undefined }))}
					outgoing={m.kind === "mail_out"}
					scheduled={m.scheduledSendAt && !m.sentAt ? `Sends ${time(m.scheduledSendAt)}` : null}
					{collapsed}
					ontoggle={() => {
						const next = new Set(opened);
						if (next.has(m.id)) next.delete(m.id);
						else next.add(m.id);
						opened = next;
					}}
					onreply={isMail ? () => startReply("reply") : undefined}
				/>
			{/each}
			<!-- The last thing that happened is the message (an agent's own words, in Markdown); what came before is history. -->
			{#if !letters.length && events.length}
				{@const last = events.at(-1)!}
				<div class="latest" data-event><AgentReply {...chips} text={last.bodyText} /></div>
			{/if}
			{#each letters.length ? events : events.slice(0, -1) as m (m.id)}
				<p class="event p-c3 p-sm" data-event><Icon name="activity" class="p-i sm" /> {m.bodyText} · {rowTime(m.createdAt, inbox.now)}</p>
			{/each}
			{/snippet}
			{#if isMail && inbox.replying}
				<div class="reply" data-inbox="reply-box">
					<Composer
						value={inbox.replyDraft}
						oninput={(v) => (inbox.replyDraft = v)}
						onSubmit={sendReply}
						submitLabel={replyLabel}
						sendOn="mod-enter"
						sources={[]}
						busy={inbox.busy}
						ready={!!inbox.replyDraft.trim()}
						placeholder="Reply to {replyTo}"
						label="Reply"
						autofocus
						onescape={() => ((inbox.replying = false), (inbox.replyMode = "reply"))}
					/>
				</div>
			{/if}

			{#if inbox.chat && (!brief || inbox.chat.messages.length)}
				{@const chat = inbox.chat}
				<div class="p-itemchat" data-itemchat>
					<div class="p-thread-head">
						<Icon name="messages-square" class="p-i sm" /><span>Chat in this thread</span>
						<span class="p-c3 p-sm">team and agents{isMail ? " · the sender doesn't see this" : ""}</span>
						{#if people.length || chatAgents.length}
							<span class="p-ml-auto p-hstack">
								{#if people.length}<AvatarStack {people} size={18} />{/if}
								{#if chatAgents.length}<span class="p-c3 p-sm">{chatAgents.join(", ")}</span>{/if}
							</span>
						{/if}
					</div>
					{#each chat.messages as m (m.id)}
						<div class={["p-comment", { "is-agent": m.byAgent }]} data-chat-message={m.byAgent ? "agent" : "person"}>
							{#if m.byAgent}<AgentMark {...agentMarkFor(m.agent?.provider ?? "claude")} size="sm" />{:else}<Avatar name={m.author.name} seed={m.author.id} size={24} />{/if}
							<div class="p-comment-meta"><b>{m.byAgent ? (m.agent?.label ?? "Agent") : m.author.name}</b><span class="p-c3">{rowTime(m.createdAt, inbox.now)}</span></div>
							<div class="p-comment-body"><p>{plainBody(m.body)}</p></div>
						</div>
					{/each}
					<Composer
						{...composerProps(inbox.composer)}
						onSubmit={() => void inbox.sendChat()}
						sources={inbox.workspaceOf(t) ? ["upload", "link"] : ["link"]}
						objects={composerLinks(inbox.composer).props}
						model={chatModel}
						busy={inbox.composer.sending || chat.sending}
						error={inbox.composer.error ?? chat.error}
						placeholder="Write to the team, @claude to ask an agent"
						label="Chat in this thread"
						compact
					/>
				</div>
			{/if}
		</div>
	{/if}
</section>

{#if menu && t}
	<Menu anchor={menu.at} placement="bottom-start" label={menu.kind === "snooze" ? "Snooze" : menu.kind === "folder" ? "Move to" : menu.kind === "share" ? "Share to chat" : "More"} onclose={() => (menu = null)}>
		{#if menu.kind === "snooze"}
			{#each inbox.snoozeChoices(t.id) as c (c.id)}
				<MenuItem icon="alarm-clock" hint={c.hint} onselect={() => ((menu = null), void inbox.snooze(t.id, c))}>{c.label}</MenuItem>
			{/each}
		{:else if menu.kind === "folder"}
			<MenuItem icon="inbox" checked={!t.entry?.folderId} onselect={() => ((menu = null), void inbox.file(t.id, null))}>Inbox</MenuItem>
			{#each inbox.folders as f (f.id)}
				<MenuItem icon="folder" checked={t.entry?.folderId === f.id} onselect={() => ((menu = null), void inbox.file(t.id, f.id))}>{f.name}</MenuItem>
			{/each}
		{:else if menu.kind === "share"}
			{#if channels === null}
				<MenuItem disabled onselect={() => {}}>Loading channels…</MenuItem>
			{:else}
				{#each channels as c (c.id)}
					<MenuItem icon="hash" onselect={() => ((menu = null), void inbox.shareToChat(t.id, c))}>{c.name}</MenuItem>
				{:else}
					<MenuItem disabled onselect={() => {}}>No channels yet</MenuItem>
				{/each}
			{/if}
		{:else}
			<MenuItem icon="mail" shortcut="U" onselect={() => ((menu = null), void inbox.mark(t.id, "unread"))}>Mark unread</MenuItem>
			{#if phone}
				<MenuItem icon="folder" onselect={() => (menu = menu && { ...menu, kind: "folder" })}>Move to…</MenuItem>
				{#if !t.aboutItemId}<MenuItem icon="circle-dot" onselect={() => ((menu = null), void inbox.toItem(t.id))}>Create item</MenuItem>{/if}
			{/if}
			<MenuItem icon="link" shortcut="L" onselect={() => ((menu = null), void openLinking())}>Link to…</MenuItem>
			<MenuItem icon="message-square" onselect={openSharing}>Share to chat…</MenuItem>
			<MenuItem icon="trash-2" tone="danger" onselect={() => ((menu = null), void inbox.remove(t.id))}>Delete thread</MenuItem>
		{/if}
	</Menu>
{/if}

{#if linking && t}
	<AttachPicker items={linking.items ?? []} loading={!linking.items} target={t.subject} attached={t.links} busyKey={linking.busy} onpick={(item) => void pickLink(item)} onclose={() => (linking = null)} />
{/if}

<style>
	.pane {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		height: 100%;
		flex: 1;
	}
	.bar {
		gap: 4px;
		padding: 0 12px;
		border-bottom: 1px solid var(--line);
		flex: none;
	}
	.scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 16px 20px 32px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.subject {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	.subject h2 {
		margin: 0;
	}
	.preview,
	.event {
		margin: 0;
		white-space: pre-wrap;
	}
	.wait {
		display: flex;
		justify-content: center;
		padding: var(--s4);
	}
	.p-comment-body p {
		margin: 0;
		white-space: pre-wrap;
	}
</style>
