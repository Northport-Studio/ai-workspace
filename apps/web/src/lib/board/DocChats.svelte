<script lang="ts">
	/*
	 * The right column of a board: chat tabs (each on the doc it was started on), the work started from the composer
	 * and files opened beside them. The history lists every chat of the board by doc.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { DEFAULT_FILING_RULES } from "@yard/shared/canvas";
	import { FiledCard, FilingRulesDialog, Icon, IconButton, Spinner } from "@yard/shared/ui";
	import ChatFeed from "#lib/chat/ChatFeed.svelte";
	import type { ChatController } from "#lib/chat/chat.svelte.ts";
	import { chatRelativePath } from "#lib/chat/file-refs.ts";
	import { isWorkspacePath } from "@yard/shared/doc";
	import { api, unwrap } from "#lib/api.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { BoardState } from "./board.svelte.ts";
	import { NEW_CHAT, tabKey, type DocChatsState, type SideTab } from "./doc-chats.svelte.ts";
	import FilePreviewPane from "./FilePreviewPane.svelte";

	interface Props {
		session: WorkspaceSession;
		board: BoardState;
		chats: DocChatsState;
		/** A suggested question was pressed (an empty chat): it is asked from the composer. */
		onask: (text: string) => void;
		oninsert: (blockId: string) => void;
		/** A phone: full screen, with a close button. */
		onclose?: () => void;
	}

	let { session, board, chats, onask, oninsert, onclose }: Props = $props();

	const me = $derived(session.user.id);
	const tab = $derived(chats.activeTab);
	// With no doc open (all docs and projects), the chats are on the board.
	const docTitle = $derived(board.current ? board.current.title || "Untitled" : "this board");
	let reply = $state("");
	let rulesOpen = $state(false);
	/** Linked from a "Filed" card in this page's life, by message. */
	let linked = $state.raw<ReadonlySet<string>>(new Set());
	const ruleLines = $derived(
		board.filingRules
			.split("\n")
			.map((line) => line.replace(/^\s*[-*]\s*/, "").replace(/`/g, "").trim())
			.filter(Boolean),
	);
	let historyAnchor = $state<HTMLElement>();

	/** A block's chat (a prototype's) is found when its tab has none yet. */
	let blockChatIds = $state.raw<Record<string, string>>({});
	$effect(() => {
		const current = tab;
		if (current?.kind !== "block" || current.chatId || blockChatIds[current.id]) return;
		untrack(() => {
			const block = board.canvas.byId.get(current.id);
			void unwrap(api.POST("/v1/workspaces/{ws}/block-chats", { params: { path: { ws: session.workspace!.id } }, body: { blockId: current.id, sheetId: session.sheetId, title: (block ? board.titleOf(block) : "Prototype").slice(0, 200) } })).then(
				(chat) => (blockChatIds = { ...blockChatIds, [current.id]: chat.id }),
				() => {},
			);
		});
	});

	/** The project tab's chat: the project's own (its first tab). */
	let projectChats = $state.raw<Record<string, string>>({});
	$effect(() => {
		const current = tab;
		if (current?.kind !== "project" || projectChats[current.id]) return;
		untrack(() => {
			const tabs = session.chats.tabs(current.id);
			void tabs.load().then(() => {
				if (tabs.selectedId) projectChats = { ...projectChats, [current.id]: tabs.selectedId };
			});
		});
	});

	const controller = $derived.by((): { chat: ChatController; container: string | null } | null => {
		if (!tab) return null;
		if (tab.kind === "chat") return { chat: session.chats.controller(tab.id, null), container: null };
		if (tab.kind === "block") {
			const id = tab.chatId ?? blockChatIds[tab.id];
			return id ? { chat: session.chats.controller(id, null), container: null } : null;
		}
		if (tab.kind === "project") {
			const id = projectChats[tab.id];
			return id ? { chat: session.chats.controller(id, tab.id), container: tab.id } : null;
		}
		return null;
	});
	/** Pictures a chat's tool calls read load from its own directory: the project's, or the workspace home. Agents give them absolute paths in the box. */
	const srcOf = $derived.by(() => {
		const container = controller?.container ? (session.containers.find((c) => c.id === controller.container)?.slug ?? null) : null;
		return (text: string) => {
			const path = chatRelativePath(text, container);
			return path && isWorkspacePath(path) ? session.fileUrl(path, container) : null;
		};
	});
	$effect(() => {
		const current = controller?.chat;
		if (current && !current.loaded) untrack(() => void current.load());
	});

	function label(t: SideTab): { text: string; icon: "chat" | "loader" | "file" | "grid" | "layers"; spin: boolean; badge?: string; dot: boolean } {
		if (t.kind === "file") {
			const block = board.canvas.byId.get(t.id);
			return { text: block ? board.titleOf(block) : "File", icon: "file", spin: false, dot: false };
		}
		if (t.kind === "project") {
			const project = chats.projectOf(t.id);
			return { text: project?.title ?? "Project", icon: project?.working ? "loader" : "layers", spin: !!project?.working, dot: false };
		}
		if (t.kind === "block") {
			const block = board.canvas.byId.get(t.id);
			const chatId = t.chatId ?? blockChatIds[t.id];
			const working = (block?.type === "prototype" && !!board.canvas.prototypes.working(block)) || !!(chatId && session.chats.peek(chatId)?.running);
			return { text: block ? board.titleOf(block) : "Prototype", icon: working ? "loader" : block?.type === "spec" ? "file" : "grid", spin: working, dot: false };
		}
		const chat = session.chatTabs.chats.find((c) => c.id === t.id);
		if (!chat) return { text: "Chat", icon: "chat", spin: false, dot: false };
		const entry = chats.entry(chat);
		const docId = entry.docId;
		return { text: entry.label, icon: entry.working ? "loader" : "chat", spin: entry.working, badge: docId && docId !== board.docId ? board.docs.find((d) => d.id === docId)?.title || "Untitled" : undefined, dot: entry.fresh && chats.active !== tabKey(t) };
	}

	const onDoc = $derived(chats.chatsOn(board.docId));
	const others = $derived(tab?.kind === "chat" ? onDoc.filter((c) => c.id !== tab.id).length : onDoc.length);

	async function sendReply() {
		const text = reply.trim();
		const current = controller?.chat;
		if (!text) return;
		if (!current) {
			onask(text);
			reply = "";
			return;
		}
		reply = "";
		const ok = await current.send(text, { boardId: board.host.boardId(), ...(board.docId ? { docId: board.docId } : {}) });
		if (!ok) reply = text;
	}

	const suggestions = $derived(
		board.current
			? [`What's still missing before we write the spec?`, `Sum up what ${docTitle === "Untitled" ? "this doc" : docTitle} says`, "Which screens does this touch?"]
			: ["Sum up the docs of this board", "Which projects are still open, and where do they stand?", "What should we start next?"],
	);
	const project = $derived(tab?.kind === "project" ? chats.projectOf(tab.id) : null);
	const fileBlock = $derived(tab?.kind === "file" ? board.canvas.byId.get(tab.id) : undefined);
</script>

{#snippet filed(message: import("#lib/chat/chat.svelte.ts").ChatMessageDto)}
	{@const items = (message.filed?.items ?? []).map((item) => ({ id: item.blockId, title: item.title, folder: item.folder }))}
	<FiledCard
		rules={ruleLines}
		{items}
		doc={board.current?.title || null}
		linked={linked.has(message.id)}
		onrules={() => (rulesOpen = true)}
		onopen={(id) => board.openFile(id)}
		onlink={board.readOnly ? undefined : (ids) => {
			if (board.place(ids, "end")) linked = new Set([...linked, message.id]);
		}}
	/>
{/snippet}

{#if rulesOpen}
	<FilingRulesDialog rules={board.filingRules} defaults={DEFAULT_FILING_RULES} board={board.host.boardName()} readOnly={board.readOnly} onsave={(text) => (board.setFilingRules(text), (rulesOpen = false))} onclose={() => (rulesOpen = false)} />
{/if}

<aside class="relative flex h-full min-h-0 w-full flex-col border-l border-line bg-surface" aria-label="Chats" data-doc-chats>
	<div class="flex h-12 flex-none items-stretch border-b border-line" data-doc-chat-tabs>
		<div class="flex min-w-0 flex-1 items-stretch overflow-x-auto" role="tablist" aria-label="Chats and files">
			{#if chats.active === NEW_CHAT}
				<button type="button" role="tab" aria-selected="true" class="relative flex flex-none items-center gap-1.5 border-none bg-transparent px-3 text-small font-semibold text-fg" data-side-tab="new">
					<Icon name="chat" size={14} />New chat<span class="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent-text"></span>
				</button>
			{/if}
			{#each chats.tabs as t (tabKey(t))}
				{@const l = label(t)}
				{@const on = chats.active === tabKey(t)}
				<div class="group relative flex flex-none items-center" data-side-tab={tabKey(t)} data-active={on ? "" : undefined}>
					<button type="button" role="tab" aria-selected={on} class={["flex h-full max-w-[220px] items-center gap-1.5 border-none bg-transparent pl-3 pr-1 text-small", on ? "font-semibold text-fg" : "text-fg-muted hover:text-fg"]} onclick={() => chats.show(t)}>
						<Icon name={l.icon} size={14} class={l.spin ? "flex-none animate-spin" : "flex-none"} />
						<span class="min-w-0 truncate">{l.text}</span>
						{#if l.badge}<span class="flex-none rounded-control border border-line px-1 text-small font-normal text-fg-muted" data-tab-doc-badge>{l.badge}</span>{/if}
						{#if l.dot}<span class="size-1.5 flex-none rounded-full bg-accent-text" data-tab-new aria-label="New answer"></span>{/if}
					</button>
					<button type="button" class="mr-1 grid size-5 flex-none place-items-center rounded-control border-none bg-transparent p-0 text-fg-muted opacity-0 hover:bg-surface-hover group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Close ${l.text}`} onclick={() => chats.close(tabKey(t))}><Icon name="close" size={10} /></button>
					{#if on}<span class="pointer-events-none absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent-text"></span>{/if}
				</div>
			{/each}
		</div>
		<div class="flex flex-none items-center gap-0.5 px-1.5">
			<IconButton label="New chat on this doc" size={28} onclick={() => chats.newChat()}><Icon name="plus" size={14} /></IconButton>
			<span bind:this={historyAnchor}><IconButton label="All chats by doc" size={28} active={chats.historyOpen} onclick={() => (chats.historyOpen = !chats.historyOpen)}><Icon name="history" size={14} /></IconButton></span>
			{#if onclose}<IconButton label="Close chats" size={36} onclick={onclose}><Icon name="close" size={16} /></IconButton>{/if}
		</div>
	</div>

	{#if chats.elsewhere}
		<div class="flex flex-none items-center gap-2 border-b border-line bg-info-bg px-3 py-2 text-small text-info-text" data-chat-elsewhere>
			<Icon name="file-text" size={14} class="flex-none" />
			<span class="min-w-0 flex-1">This chat is on <strong>{chats.elsewhere.title}</strong>. You have {docTitle} open.</span>
			<button type="button" class="inline-flex h-7 flex-none items-center gap-1 rounded-control border border-line bg-bg px-2 text-small text-fg hover:bg-surface-hover" data-open-doc-chats onclick={() => chats.showDocChats()}><Icon name="chat" size={12} />{docTitle}'s chats</button>
		</div>
	{:else if tab?.kind !== "file" && board.current}
		<div class="flex h-8 flex-none items-center gap-2 border-b border-line px-3 text-small text-fg-muted" data-chat-on-doc>
			<Icon name="file-text" size={12} />On <span class="font-medium text-fg">{docTitle}</span>
			<span class="flex-1"></span>
			<button type="button" class="inline-flex items-center gap-1 border-none bg-transparent p-0 text-small text-fg-muted hover:text-fg" onclick={() => (chats.historyOpen = true)}>{others ? `${others} more chat${others === 1 ? "" : "s"} on it` : "no other chats"}<Icon name="chevron-down" size={10} /></button>
		</div>
	{/if}

	{#if chats.historyOpen}
		<div class="absolute right-2 top-14 z-20 flex max-h-[calc(100%-72px)] w-[min(360px,calc(100%-16px))] flex-col overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay" data-chat-history>
			<label class="m-2 flex h-9 flex-none items-center gap-2 rounded-control border border-line-strong bg-bg px-3">
				<Icon name="search" size={14} class="text-fg-muted" />
				<input class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none" placeholder="Find a chat" aria-label="Find a chat" value={chats.historyQuery} oninput={(event) => (chats.historyQuery = (event.currentTarget as HTMLInputElement).value)} onkeydown={(event) => event.key === "Escape" && (chats.historyOpen = false)} />
			</label>
			<div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
				{#each chats.history as group (group.docId ?? "none")}
					<h3 class="m-0 flex items-center gap-1.5 px-2 pb-1 pt-3 text-small font-semibold text-fg-muted" data-history-doc={group.docId ?? "none"}>
						<Icon name={group.docId ? "file-text" : "board"} size={12} />On {group.title}{group.current ? " · open now" : ""}
					</h3>
					{#each group.entries as entry (entry.chat.id)}
						<button type="button" class={["flex w-full items-center gap-2.5 rounded-control border-none px-2 py-1.5 text-left", entry.chat.id === tab?.id ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover"]} data-history-chat={entry.chat.id} onclick={() => chats.show({ kind: "chat", id: entry.chat.id })}>
							<Icon name={entry.working ? "loader" : "chat"} size={14} class={entry.working ? "flex-none animate-spin text-fg-muted" : "flex-none text-fg-muted"} />
							<span class="flex min-w-0 flex-1 flex-col"><span class="truncate text-small font-medium text-fg">{entry.label}</span><span class="truncate text-small text-fg-muted">{entry.detail}</span></span>
							{#if entry.fresh}<span class="size-1.5 flex-none rounded-full bg-accent-text"></span>{/if}
							{#if entry.open}<span class="flex-none text-small text-fg-muted">in a tab</span>{/if}
						</button>
					{/each}
				{:else}
					<p class="m-0 px-2 py-3 text-small text-fg-muted">{chats.historyQuery ? "No chat matches." : "No chats on this board yet."}</p>
				{/each}
			</div>
			<p class="m-0 flex flex-none items-start gap-1.5 border-t border-line px-3 py-2 text-small text-fg-muted"><Icon name="info" size={12} class="mt-0.5 flex-none" />A chat belongs to the doc it was started on, and opens with it.</p>
		</div>
	{/if}

	<div class="relative flex min-h-0 flex-1 flex-col" data-side-body={tab?.kind ?? "new"}>
		{#if tab?.kind === "file"}
			{#if fileBlock}
				<FilePreviewPane {board} block={fileBlock} fileUrl={(path) => session.fileUrl(path)} {me} oninsert={() => oninsert(fileBlock.id)} />
			{:else}
				<p class="m-0 p-4 text-small text-fg-muted">This file is not on the board any more.</p>
			{/if}
		{:else if !tab || chats.active === NEW_CHAT}
			<div class="flex min-h-0 flex-1 flex-col justify-end gap-2 p-3" data-chat-empty>
				<h3 class="m-0 text-body font-semibold">New chat on {docTitle}</h3>
				<p class="m-0 text-small text-fg-muted">Questions you send from the composer are answered here. Reply here to keep a thread going.</p>
				<div class="flex flex-col items-start gap-1.5 pt-1">
					{#each suggestions as text (text)}
						<button type="button" class="inline-flex min-h-8 items-center gap-2 rounded-control border border-line bg-bg px-2.5 py-1 text-left text-small text-fg hover:bg-surface-hover" data-chat-suggestion onclick={() => onask(text)}><Icon name="chat" size={12} class="flex-none text-fg-muted" />{text}</button>
					{/each}
				</div>
			</div>
		{:else}
			{#if project}
				<div class="flex flex-none items-center gap-2 border-b border-line px-3 py-2 text-small" data-project-tab>
					{#if project.working}<Spinner size={12} />{:else}<Icon name="layers" size={14} class="text-fg-muted" />{/if}
					<span class="min-w-0 flex-1 truncate">{project.working ? `Working${project.progress ? ` ${project.progress}` : ""}` : project.progress ? `Done ${project.progress}` : "Project"}</span>
					<button type="button" class="inline-flex h-7 items-center gap-1 rounded-control border border-line bg-bg px-2 text-small text-fg hover:bg-surface-hover" onclick={() => void goto(`/${session.orgSlug}/w/${session.workspace!.slug}/c/${project.slug}`)}><Icon name="external" size={12} />Open project</button>
				</div>
			{/if}
			{#if controller}
				{#key controller.chat}
					<div class="flex min-h-0 flex-1 flex-col">
						<ChatFeed chat={controller.chat} {me} intro="" board {filed} onanswer={() => controller?.chat.openQuestions && void controller.chat.answer(controller.chat.openQuestions.questions)} fileSrc={srcOf} runnerOnline={session.runnerOnline} />
					</div>
				{/key}
			{:else}
				<div class="grid flex-1 place-items-center text-fg-muted"><Spinner size={14} /></div>
			{/if}
		{/if}
	</div>

	{#if tab?.kind !== "file"}
		<form class="flex flex-none items-center gap-2 border-t border-line p-3" data-chat-reply onsubmit={(event) => (event.preventDefault(), void sendReply())}>
			<input class="h-10 min-w-0 flex-1 rounded-control border border-line-strong bg-bg px-3 text-body text-fg outline-none placeholder:text-fg-muted focus:border-accent" placeholder={controller ? "Reply in this chat" : `Ask about ${docTitle}`} aria-label="Reply in this chat" bind:value={reply} disabled={board.readOnly} />
			<IconButton label="Send reply" size={40} variant="outline" disabled={!reply.trim()} onclick={() => void sendReply()}><Icon name="send" size={14} /></IconButton>
		</form>
	{/if}
</aside>
