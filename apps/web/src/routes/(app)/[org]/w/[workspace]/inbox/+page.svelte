<script lang="ts">
	/*
	 * Inbox: what is for me (messages, mentions, comments), and my conversations with people (direct messages and
	 * channels), apart from agent chats. `?c=<id>` opens a conversation; a pasted or dropped file goes to
	 * `uploads/messages/<id>/` and is shown inline when it is a picture. Only the author edits or deletes a message.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { ConversationMessageDto, InboxItem } from "@yard/shared/contract";
	import { Avatar, Button, Icon, IconButton, PageHeader, TextArea, TextField, UseInMenu, cx } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import { rawFileUrl } from "#lib/code/roots.ts";
	import { ConversationView, INBOX_FILTERS, InboxList, MessageFileUse, conversationLabel, messagesFor, useInProjects, type InboxFilter } from "#lib/messages/messages.svelte.ts";
	import { resultHref } from "#lib/search/search.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const session = useSession();
	$effect(() => untrack(() => session.setView("inbox")));
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspaceId = $derived(session.workspace?.id ?? "");
	const me = $derived(session.user.id);
	const messages = $derived(workspaceId ? messagesFor(workspaceId, me) : null);
	$effect(() => messages?.start());

	const openId = $derived(page.url.searchParams.get("c"));
	const open = $derived(openId && messages ? messages.byId(openId) : undefined);
	const view = $derived(openId && messages ? new ConversationView(messages, openId) : null);
	$effect(() => view?.start());

	let filter = $state<InboxFilter>((page.url.searchParams.get("filter") as InboxFilter) ?? "all");
	const inbox = $derived(workspaceId ? new InboxList(workspaceId) : null);
	$effect(() => {
		const f = filter;
		const list = inbox;
		if (!openId) untrack(() => void list?.load(f));
	});

	const go = (id: string | null) => goto(id ? `${base}/inbox?c=${id}` : `${base}/inbox`);
	const openItem = (item: InboxItem) => {
		if (item.place.key.startsWith("conversation:")) return go(item.place.key.slice("conversation:".length));
		// A mention or comment elsewhere opens the thing it was written in (a doc, a task, a calendar entry, …).
		return goto(resultHref({ ref: item.place.key }, base, (id) => session.containers.find((container) => container.id === id)?.slug));
	};

	// ── New message ─────────────────────────────────────────────────────
	let composing = $state<"dm" | "channel" | null>(null);
	let picked = $state.raw<string[]>([]);
	let channelName = $state("");
	let people = $state.raw<{ userId: string; name: string }[]>([]);
	async function startComposing(kind: "dm" | "channel") {
		composing = kind;
		picked = [];
		channelName = "";
		const org = session.workspace?.orgId;
		if (org && !people.length) people = (await unwrap(api.GET("/v1/orgs/{org}/members", { params: { path: { org } } }))).members.filter((person) => person.userId !== me);
	}
	async function create() {
		if (!messages || !composing) return;
		const made = await messages.create(composing, picked, composing === "channel" ? channelName.trim().replace(/^#/, "") : undefined);
		composing = null;
		void go(made.id);
	}

	// ── The open conversation ───────────────────────────────────────────
	let editing = $state<{ id: string; body: string } | null>(null);
	const isPicture = (path: string) => /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(path);
	const fileName = (path: string) => path.split("/").pop()?.replace(/^[a-z0-9]{8}-/, "") ?? path;
	const fileUrl = (path: string) => rawFileUrl(workspaceId, { scope: "workspace" }, path);
	// "Use in…": a message's file goes to one of my open projects, into its `.yard/attachments/`.
	const projects = $derived(useInProjects(session.containers, me));
	const fileUse = new MessageFileUse(
		(text, tone) => session.toast(text, tone),
		(id) => void session.containerState?.refresh(id),
	);
	const useIn = (path: string, id: string) => {
		const project = projects.find((p) => p.id === id);
		if (project) void fileUse.use(path, project);
	};
	/** `[[kind:id]](label)` shows as its label. */
	const plain = (body: string) => body.replace(/\[\[[a-z-]+:[^\]]+\]\]\(([^)]*)\)/g, "$1");

	function onpaste(event: ClipboardEvent) {
		const files = [...(event.clipboardData?.files ?? [])];
		if (!files.length || !view) return;
		event.preventDefault();
		void view.attach(files);
	}
	function ondrop(event: DragEvent) {
		const files = [...(event.dataTransfer?.files ?? [])];
		if (!files.length || !view) return;
		event.preventDefault();
		void view.attach(files);
	}
	function onkeydown(event: KeyboardEvent) {
		if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			void view?.send();
		}
	}
	async function saveEdit(message: ConversationMessageDto) {
		if (!editing || !view) return;
		const body = editing.body.trim();
		editing = null;
		if (body && body !== message.body) await view.edit(message.id, body);
	}
</script>

<div class="flex min-h-0 min-w-0 flex-1" data-view="inbox">
	<aside class="flex w-64 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line p-3 max-sm:hidden" aria-label="Conversations">
		<button type="button" class={cx("flex items-center gap-2 rounded px-2 py-1.5 text-left text-body", !openId && "bg-surface-active font-medium")} onclick={() => go(null)}>
			<Icon name="bell" size={14} /> Inbox
		</button>
		<div class="mt-3 flex items-center justify-between px-2 text-small font-medium text-fg-muted">
			<span>Messages</span>
			<span class="flex gap-0.5">
				<IconButton label="New direct message" size={24} onclick={() => startComposing("dm")}><Icon name="mail" size={14} /></IconButton>
				<IconButton label="New channel" size={24} onclick={() => startComposing("channel")}><Icon name="hash" size={14} /></IconButton>
			</span>
		</div>
		{#each messages?.conversations ?? [] as conversation (conversation.id)}
			<button
				type="button"
				class={cx("flex items-center gap-2 rounded px-2 py-1.5 text-left text-body", conversation.id === openId && "bg-surface-active", conversation.unread > 0 && "font-semibold")}
				onclick={() => go(conversation.id)}
				data-conversation={conversation.id}
			>
				<Icon name={conversation.kind === "dm" ? "at" : conversation.kind === "project" ? "chat" : "hash"} size={14} />
				<span class="min-w-0 flex-1 truncate">{conversation.kind === "channel" ? conversation.name : conversationLabel(conversation)}</span>
				{#if conversation.unread > 0}<span class="rounded-full bg-accent px-1.5 text-small text-accent-contrast" data-unread>{conversation.unread}</span>{/if}
			</button>
		{:else}
			<p class="px-2 py-1 text-small text-fg-muted">No conversations yet.</p>
		{/each}
	</aside>

	<div class="flex min-h-0 min-w-0 flex-1 flex-col">
		{#if composing}
			<div class="mx-auto flex w-full max-w-[640px] flex-col gap-3 px-6 pt-8">
				<PageHeader bold title={composing === "dm" ? "New message" : "New channel"} />
				{#if composing === "channel"}
					<TextField size="sm" ariaLabel="Channel name" placeholder="launch" value={channelName} oninput={(value) => (channelName = value)} />
				{/if}
				<div class="flex flex-col gap-1" role="group" aria-label="People">
					{#each people as person (person.userId)}
						<label class="flex items-center gap-2 text-body">
							<input type="checkbox" checked={picked.includes(person.userId)} onchange={(event) => (picked = event.currentTarget.checked ? [...picked, person.userId] : picked.filter((id) => id !== person.userId))} />
							<Avatar name={person.name} seed={person.userId} size={20} />
							{person.name}
						</label>
					{/each}
				</div>
				<div class="flex gap-2">
					<Button variant="primary" size="sm" disabled={composing === "dm" ? !picked.length : !channelName.trim()} onclick={create} data-new-conversation-start>Start</Button>
					<Button variant="ghost" size="sm" onclick={() => (composing = null)}>Cancel</Button>
				</div>
			</div>
		{:else if view}
			<header class="flex items-center gap-2 border-b border-line px-6 py-3">
				<h1 class="text-base font-semibold">{open ? conversationLabel(open) : ""}</h1>
				{#if open}<span class="text-small text-fg-muted">{open.members.length} {open.members.length === 1 ? "person" : "people"}</span>{/if}
			</header>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class="min-h-0 flex-1 overflow-y-auto px-6 py-4" data-scroll ondragover={(event) => event.preventDefault()} {ondrop}>
				{#if view.more}<Button variant="ghost" size="xs" onclick={() => view.load(view.messages[0]?.seq)}>Earlier messages</Button>{/if}
				{#each view.messages as message (message.id)}
					<article class="group flex gap-3 py-2" data-message={message.id}>
						<Avatar name={message.author.name} seed={message.author.id} size={28} src={message.author.image ?? undefined} />
						<div class="min-w-0 flex-1">
							<div class="flex items-baseline gap-2 text-body">
								<span class="font-medium">{message.author.name}</span>
								<span class="text-small text-fg-muted">{relativeTime(message.createdAt)}{message.editedAt ? " · edited" : ""}</span>
								{#if message.author.id === me && !message.deletedAt}
									<span class="ml-auto flex gap-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
										<IconButton label="Edit" size={24} onclick={() => (editing = { id: message.id, body: message.body })}><Icon name="pencil" size={13} /></IconButton>
										<IconButton label="Delete" size={24} onclick={() => view.remove(message.id)}><Icon name="trash" size={13} /></IconButton>
									</span>
								{/if}
							</div>
							{#if message.deletedAt}
								<p class="text-body italic text-fg-muted">Message deleted</p>
							{:else if editing?.id === message.id}
								<TextArea value={editing.body} rows={2} autosize ariaLabel="Edit message" oninput={(value) => editing && (editing.body = value)} onkeydown={(event) => (event.key === "Enter" && !event.shiftKey ? (event.preventDefault(), void saveEdit(message)) : event.key === "Escape" && (editing = null))} />
							{:else}
								<p class="whitespace-pre-wrap break-words text-body">{plain(message.body)}</p>
							{/if}
							{#each message.attachments as path (path)}
								{#if isPicture(path)}
									<div class="group/file relative mt-2 w-fit max-w-full" data-message-file={path}>
										<img class="max-h-72 max-w-full rounded border border-line" src={fileUrl(path)} alt={fileName(path)} />
										<span class="absolute right-1.5 top-1.5 rounded-control bg-surface opacity-0 shadow-overlay transition-opacity group-focus-within/file:opacity-100 group-hover/file:opacity-100 max-sm:opacity-100">
											<UseInMenu compact {projects} name={fileName(path)} busy={fileUse.busy === path} onpick={(id) => useIn(path, id)} />
										</span>
									</div>
								{:else}
									<div class="mt-1 flex items-center gap-2" data-message-file={path}>
										<a class="flex min-w-0 items-center gap-1 text-body underline" href={`${base}/files?path=${encodeURIComponent(path)}`}><Icon name="paperclip" size={13} /><span class="truncate">{fileName(path)}</span></a>
										<UseInMenu {projects} name={fileName(path)} busy={fileUse.busy === path} onpick={(id) => useIn(path, id)} />
									</div>
								{/if}
							{/each}
							{#if message.replies > 0}<p class="mt-1 text-small text-fg-muted">{message.replies} {message.replies === 1 ? "reply" : "replies"}</p>{/if}
						</div>
					</article>
				{:else}
					{#if view.loaded}<p class="text-body text-fg-muted">No messages yet. Say hello.</p>{/if}
				{/each}
			</div>
			<footer class="border-t border-line px-6 py-3">
				{#if view.error}<p class="mb-2 text-small text-danger-text" role="alert">{view.error}</p>{/if}
				{#if view.attachments.length || view.uploading}
					<div class="mb-2 flex flex-wrap gap-2 text-small">
						{#each view.attachments as path (path)}<span class="flex items-center gap-1 rounded bg-surface-active px-2 py-0.5"><Icon name="paperclip" size={12} />{fileName(path)}</span>{/each}
						{#if view.uploading}<span class="text-fg-muted">Uploading…</span>{/if}
					</div>
				{/if}
				<TextArea value={view.draft} rows={1} autosize maxRows={8} ariaLabel="Message" placeholder={open ? `Message ${conversationLabel(open)}` : "Message"} oninput={(value) => (view.draft = value)} {onkeydown} {onpaste} data={{ "data-message-composer": "", "data-composer-text": "" }} />
			</footer>
		{:else}
			<div class="mx-auto flex w-full max-w-[820px] flex-col gap-4 overflow-y-auto px-10 pb-16 pt-8 max-sm:px-4" data-scroll>
				<PageHeader bold title="Inbox" description="Messages to you, mentions of you and comments on what you follow" />
				<div class="flex flex-wrap gap-2" role="group" aria-label="Show">
					{#each INBOX_FILTERS as chip (chip.id)}
						<Button size="xs" variant={filter === chip.id ? "secondary" : "ghost"} pressed={filter === chip.id} onclick={() => (filter = chip.id)}>{chip.label}</Button>
					{/each}
				</div>
				{#each inbox?.items ?? [] as item (item.ref + item.kind)}
					<button type="button" class={cx("flex gap-3 rounded px-2 py-2 text-left hover:bg-surface-hover", item.unread && "font-medium")} onclick={() => openItem(item)} data-inbox-item={item.kind}>
						<Avatar name={item.by?.name ?? "?"} seed={item.by?.id} size={24} />
						<span class="min-w-0 flex-1">
							<span class="block text-small text-fg-muted">{item.kind === "mention" ? "Mentioned you" : item.kind === "comment" ? "Comment" : "Message"} · {item.place.title} · {relativeTime(item.at)}</span>
							<span class="block truncate text-body">{plain(item.text)}</span>
						</span>
					</button>
				{:else}
					{#if inbox?.loaded}<p class="text-body text-fg-muted">Nothing here.</p>{/if}
				{/each}
			</div>
		{/if}
	</div>
</div>
