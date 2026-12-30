<script lang="ts">
	import { AgentMark, agentMarkFor, Avatar, Badge, Button, EmptyState, Icon, IconButton, Letter, Menu, MenuItem, Spinner, TextField, ThreadInfo, type ThreadField, type ThreadLink, type ThreadOffer } from "@yard/shared/ui";
	import type { InboxMessage } from "@yard/shared/contract";
	import Composer from "#lib/composer/Composer.svelte";
	import RefHover from "#lib/shell/chip/RefHover.svelte";
	import { plainBody } from "#lib/ask/ask-panel.svelte.ts";
	import { badgeOf, linkChip, positionText, rowTime, SOURCE_ICON, SOURCE_LABEL, STATUS_ITEMS } from "./inbox-model.ts";
	import type { InboxSystem } from "./inbox.svelte.ts";

	/**
	 * The open thread (`inbox.html`'s reading pane): the toolbar (Reply, Archive, Snooze, Move to folder, Create item,
	 * "2 of 31", previous and next), the subject, what it is and its offers (`ThreadInfo`), the mail with the reply
	 * box, and the chat inside it: team and agents, which the sender never sees.
	 */
	interface Props {
		inbox: InboxSystem;
		/** On a phone the pane is a screen of its own, with Back. */
		phone?: boolean;
	}

	let { inbox, phone = false }: Props = $props();

	// ui-state: which menu of the toolbar is open, and where
	let menu = $state<{ kind: "snooze" | "folder" | "more"; at: HTMLElement } | null>(null);
	// ui-state: the Link object field is open, with what is typed
	let linking = $state<string | null>(null);
	// ui-state: letters opened from their collapsed line
	let opened = $state<Set<string>>(new Set());

	const t = $derived(inbox.current);
	const project = $derived(t ? inbox.projectOf(t.projectId) : null);
	const badge = $derived(t ? badgeOf(t) : null);
	const letters = $derived(inbox.messages.filter((m) => m.kind !== "event"));
	const events = $derived(inbox.messages.filter((m) => m.kind === "event"));
	const isMail = $derived(t?.source === "mail");

	const fields = $derived.by((): ThreadField[] => {
		if (!t) return [];
		const out: ThreadField[] = [];
		const about = t.links.find((l) => l.startsWith("item:"));
		if (about) out.push({ label: "About", value: "", chip: { type: "issue", title: linkChip(about).label, href: inbox.hrefOf(about) } });
		if (t.replyDueAt) out.push({ label: "Reply due", value: new Date(t.replyDueAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }), icon: "alarm-clock" });
		out.push({ label: "Owner", value: inbox.personName(t.ownerId) ?? "Nobody", icon: "user" });
		if (t.labels.length) out.push({ label: "Labels", value: t.labels.join(", "), icon: "tag" });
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

	/** A typed key as an entity key: `ENG-12` is an item, a full `kind:id` stays. */
	function linkRef(text: string): string | null {
		const v = text.trim();
		if (!v) return null;
		if (/^[a-z]+:.+/.test(v)) return v;
		if (/^[A-Z][A-Z0-9]*-\d+$/i.test(v)) return `item:${v.toUpperCase()}`;
		return null;
	}

	function addLink() {
		const ref = linkRef(linking ?? "");
		if (!t || !ref) return;
		void inbox.link(t.id, [ref]);
		linking = null;
	}

	const pick = (kind: "snooze" | "folder" | "more") => (e: MouseEvent) => (menu = { kind, at: e.currentTarget as HTMLElement });
</script>

<section class="pane" aria-label="Thread" data-thread-pane={t?.id ?? ""}>
	{#if !t}
		<div class="empty">
			<EmptyState title="Nothing open" icon="inbox">Pick a thread, or press J to start at the top.</EmptyState>
		</div>
	{:else}
		<div class="p-toolbar plain sm bar">
			{#if phone}
				<IconButton label="Back" onclick={() => inbox.close()} data-inbox="back"><Icon name="arrow-left" class="p-i" /></IconButton>
			{/if}
			{#if isMail}<Button size="sm" icon="reply" onclick={() => (inbox.replying = true)} data-inbox="reply">Reply</Button>{/if}
			<Button size="sm" icon="archive" label="Archive" onclick={() => void inbox.archive(t.id)} data-inbox="archive">{phone ? "" : "Archive"}</Button>
			<Button size="sm" icon="alarm-clock" label="Snooze" haspopup="menu" onclick={pick("snooze")} data-inbox="snooze">{phone ? "" : "Snooze"}</Button>
			{#if !phone}
				<Button size="sm" icon="folder" haspopup="menu" onclick={pick("folder")}>Move to</Button>
				{#if !t.aboutItemId}<Button size="sm" icon="circle-dot" onclick={() => void inbox.toItem(t.id)} data-inbox="to-item">Create item</Button>{/if}
			{/if}
			<span class="p-ml-auto p-c3 p-sm">{positionText(inbox.threads, t.id)}</span>
			<IconButton label="Previous" shortcut="K" onclick={() => inbox.step(-1)}><Icon name="chevron-up" class="p-i" /></IconButton>
			<IconButton label="Next" shortcut="J" onclick={() => inbox.step(1)}><Icon name="chevron-down" class="p-i" /></IconButton>
			<IconButton label="More" haspopup="menu" onclick={pick("more")}><Icon name="ellipsis" class="p-i" /></IconButton>
		</div>

		<div class="scroll">
			<div class="subject">
				<h2 class="p-h2">{t.subject}</h2>
				{#if badge}<Badge tone={badge.tone} icon={badge.icon}>{badge.label}</Badge>{/if}
				{#if project}<span class="p-proj" title={project.name}><span class="p-pdot p-hue{project.hue}" aria-hidden="true"></span>{project.key ?? project.name}</span>{/if}
			</div>

			<!-- Its links (`item:SHED-41`, a mod's entity) show their hover previews. -->
			<RefHover workspaceId={t.projectId ?? null}>
			<ThreadInfo
				source={{ label: SOURCE_LABEL[t.source], icon: SOURCE_ICON[t.source] }}
				{via}
				status={t.status}
				statuses={STATUS_ITEMS}
				{fields}
				{links}
				{offers}
				busy={inbox.busy}
				onstatus={(v) => void inbox.setStatus(t.id, v as typeof t.status)}
				onunlink={(ref) => void inbox.link(t.id, [], [ref])}
				onlink={() => (linking = "")}
				ontake={take}
				ondone={() => void inbox.done(t.id)}
			>
				{#snippet actions()}
					{#if t.aboutItemId}<Button size="sm" icon="circle-dot" href={inbox.hrefOf(`item:${t.aboutItemId}`)}>Open item</Button>{/if}
					{#each inbox.snoozeChoices(t.id).filter((c) => c.condition) as c (c.id)}
						<Button size="sm" icon="alarm-clock" onclick={() => void inbox.snooze(t.id, c)}>Snooze {c.label.toLowerCase()}</Button>
					{/each}
				{/snippet}
			</ThreadInfo>
			</RefHover>
			{#if linking !== null}
				<div class="linking">
					<TextField size="sm" value={linking} placeholder="ENG-12, or run:run_1" ariaLabel="What to link" autofocus oninput={(v) => (linking = v)} onenter={addLink} onkeydown={(e) => e.key === "Escape" && (linking = null)} />
					<Button size="sm" variant="primary" disabled={!linkRef(linking)} onclick={addLink}>Link</Button>
					<Button size="sm" variant="ghost" onclick={() => (linking = null)}>Cancel</Button>
				</div>
			{/if}

			{#if inbox.detailLoading && !inbox.messages.length}
				<div class="wait"><Spinner size={16} /></div>
			{/if}
			{#if !letters.length && !inbox.detailLoading}
				<p class="preview">{t.preview}</p>
			{/if}
			{#each letters as m, i (m.id)}
				{@const collapsed = i < letters.length - 1 && !opened.has(m.id)}
				<Letter
					from={sender(m)}
					to={m.toAddrs.length ? `${m.fromAddr ?? ""} to ${m.toAddrs.join(", ")}` : null}
					time={time(m.sentAt ?? m.createdAt)}
					body={m.bodyText}
					attachments={m.attachments.map((a) => ({ name: a.name, meta: `${Math.max(1, Math.round(a.size / 1024))} KB${a.linkedItemId ? " · linked to an item" : ""}` }))}
					outgoing={m.kind === "mail_out"}
					scheduled={m.scheduledSendAt && !m.sentAt ? `Sends ${time(m.scheduledSendAt)}` : null}
					{collapsed}
					ontoggle={() => {
						const next = new Set(opened);
						if (next.has(m.id)) next.delete(m.id);
						else next.add(m.id);
						opened = next;
					}}
					onreply={isMail ? () => (inbox.replying = true) : undefined}
				/>
			{/each}
			{#each events as m (m.id)}
				<p class="event p-c3 p-sm" data-event><Icon name="activity" class="p-i sm" /> {m.bodyText} · {rowTime(m.createdAt, inbox.now)}</p>
			{/each}
			{#if isMail && inbox.replying}
				<div class="reply" data-inbox="reply-box">
					<Composer
						value={inbox.replyDraft}
						oninput={(v) => (inbox.replyDraft = v)}
						onSubmit={() => void inbox.reply()}
						submitLabel="Send reply"
						sendOn="mod-enter"
						sources={[]}
						busy={inbox.busy}
						ready={!!inbox.replyDraft.trim()}
						placeholder="Reply to {letters.at(-1) ? sender(letters.at(-1)!) : 'the sender'}"
						label="Reply"
						autofocus
						onescape={() => (inbox.replying = false)}
					/>
				</div>
			{/if}

			{#if inbox.chat}
				{@const chat = inbox.chat}
				<div class="p-itemchat" data-itemchat>
					<div class="p-thread-head">
						<Icon name="messages-square" class="p-i sm" /><span>Chat in this thread</span>
						<span class="p-c3 p-sm">team and agents{isMail ? " · the sender doesn't see this" : ""}</span>
					</div>
					{#each chat.messages as m (m.id)}
						<div class={["p-comment", { "is-agent": m.byAgent }]} data-chat-message={m.byAgent ? "agent" : "person"}>
							{#if m.byAgent}<AgentMark {...agentMarkFor(m.agent?.provider ?? "claude")} size="sm" />{:else}<Avatar name={m.author.name} seed={m.author.id} size={24} />{/if}
							<div class="p-comment-meta"><b>{m.byAgent ? (m.agent?.label ?? "Agent") : m.author.name}</b><span class="p-c3">{rowTime(m.createdAt, inbox.now)}</span></div>
							<div class="p-comment-body"><p>{plainBody(m.body)}</p></div>
						</div>
					{/each}
					<Composer
						value={chat.draft}
						oninput={(v) => (chat.draft = v)}
						onSubmit={() => void chat.send()}
						sources={[]}
						busy={chat.sending}
						ready={!!chat.draft.trim()}
						error={chat.error}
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
	<Menu anchor={menu.at} placement="bottom-start" label={menu.kind === "snooze" ? "Snooze" : menu.kind === "folder" ? "Move to" : "More"} onclose={() => (menu = null)}>
		{#if menu.kind === "snooze"}
			{#each inbox.snoozeChoices(t.id) as c (c.id)}
				<MenuItem icon="alarm-clock" hint={c.hint} onselect={() => ((menu = null), void inbox.snooze(t.id, c))}>{c.label}</MenuItem>
			{/each}
		{:else if menu.kind === "folder"}
			<MenuItem icon="inbox" checked={!t.entry?.folderId} onselect={() => ((menu = null), void inbox.file(t.id, null))}>Inbox</MenuItem>
			{#each inbox.folders as f (f.id)}
				<MenuItem icon="folder" checked={t.entry?.folderId === f.id} onselect={() => ((menu = null), void inbox.file(t.id, f.id))}>{f.name}</MenuItem>
			{/each}
		{:else}
			<MenuItem icon="mail" shortcut="U" onselect={() => ((menu = null), void inbox.mark(t.id, "unread"))}>Mark unread</MenuItem>
			{#if phone}
				<MenuItem icon="folder" onselect={() => (menu = menu && { ...menu, kind: "folder" })}>Move to…</MenuItem>
				{#if !t.aboutItemId}<MenuItem icon="circle-dot" onselect={() => ((menu = null), void inbox.toItem(t.id))}>Create item</MenuItem>{/if}
			{/if}
			<MenuItem icon="link" shortcut="L" onselect={() => ((menu = null), (linking = ""))}>Link to…</MenuItem>
		{/if}
	</Menu>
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
	.empty {
		margin: auto;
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
	.linking {
		display: flex;
		gap: 6px;
		align-items: center;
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
