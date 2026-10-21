<script lang="ts">
	/*
	 * The right column of a library: chat tabs (each on the doc it was started on) and the work started from the work
	 * composer, on the shared `ChatTabs` with "+", the history (every chat of the library by doc) and the button that hides
	 * the column. Under them, what a chat here reads and does; at the bottom the chat composer, on "This doc".
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { DEFAULT_FILING_RULES } from "@yard/shared/canvas";
	import { ChatScopeBand, ChatTabs, ChatTerminalBanner, Composer, FiledCard, FilingRulesDialog, Icon, IconButton, Spinner, type ChatTab, type ComposerAttachSource } from "@yard/shared/ui";
	import AgentPickerPopover from "#lib/chat/AgentPickerPopover.svelte";
	import ChatFeed from "#lib/chat/ChatFeed.svelte";
	import { offersTerminal, showChatTerminal } from "#lib/chat/chat-terminal.ts";
	import NextStepCards from "#lib/chat/NextStepCards.svelte";
	import { dragKinds, refsOfDrop, type WorkRef } from "@yard/shared/ui";
	import { dropIntoChat, refusedText } from "#lib/chat/drop-context.ts";
	import { attachEntries, hereHeading, type AttachPlace } from "#lib/chat/attach-items.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { chatCommands } from "#lib/chat/composer-commands.ts";
	import type { ChatController } from "#lib/chat/chat.svelte.ts";
	import { appendDictated } from "#lib/chat/dictation.svelte.ts";
	import { chatFilesOf } from "#lib/chat/file-links.svelte.ts";
	import { chatRelativePath } from "#lib/chat/file-refs.ts";
	import { canCaptureScreen, captureScreen } from "#lib/chat/screen-capture.ts";
	import { homePath } from "#lib/code/roots.ts";
	import { isWorkspacePath } from "@yard/shared/doc";
	import { api, unwrap } from "#lib/api.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { LibraryState } from "./library.svelte.ts";
	import { NEW_CHAT, tabKey, type DocChatsState, type SideTab } from "./doc-chats.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		library: LibraryState;
		chats: DocChatsState;
		/** A suggested question was pressed (an empty chat): it is asked from the composer. */
		onask: (text: string) => void;
		/** A phone: full screen, with a close button. */
		onclose?: () => void;
		/** The button at the end of the tabs: the column is hidden. */
		oncollapse?: () => void;
		collapseShortcut?: string;
	}

	let { session, library, chats, onask, onclose, oncollapse, collapseShortcut }: Props = $props();

	const me = $derived(session.user.id);
	const tab = $derived(chats.activeTab);
	// With no doc open (all docs and projects), the chats are on the library.
	const docTitle = $derived(library.current ? library.current.title || "Untitled" : "this library");
	let rulesOpen = $state(false);
	/** Linked from a "Filed" card in this page's life, by message. */
	let linked = $state.raw<ReadonlySet<string>>(new Set());
	const ruleLines = $derived(
		library.filingRules
			.split("\n")
			.map((line) => line.replace(/^\s*[-*]\s*/, "").replace(/`/g, "").trim())
			.filter(Boolean),
	);

	/** A block's chat (a prototype's) is found when its tab has none yet. */
	let blockChatIds = $state.raw<Record<string, string>>({});
	$effect(() => {
		const current = tab;
		if (current?.kind !== "block" || current.chatId || blockChatIds[current.id]) return;
		untrack(() => {
			const block = library.canvas.byId.get(current.id);
			void unwrap(api.POST("/v1/workspaces/{ws}/block-chats", { params: { path: { ws: session.workspace!.id } }, body: { blockId: current.id, sheetId: session.sheetId, title: (block ? library.titleOf(block) : "Prototype").slice(0, 200) } })).then(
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
		if (t.kind === "project") {
			const project = chats.projectOf(t.id);
			return { text: project?.title ?? "Project", icon: project?.working ? "loader" : "layers", spin: !!project?.working, dot: false };
		}
		if (t.kind === "block") {
			const block = library.canvas.byId.get(t.id);
			const chatId = t.chatId ?? blockChatIds[t.id];
			const working = (block?.type === "prototype" && !!library.canvas.prototypes.working(block)) || !!(chatId && session.chats.peek(chatId)?.running);
			return { text: block ? library.titleOf(block) : "Prototype", icon: working ? "loader" : block?.type === "spec" ? "file" : "grid", spin: working, dot: false };
		}
		const chat = session.chatTabs.chats.find((c) => c.id === t.id);
		if (!chat) return { text: "Chat", icon: "chat", spin: false, dot: false };
		const entry = chats.entry(chat);
		const docId = entry.docId;
		return { text: entry.label, icon: entry.working ? "loader" : "chat", spin: entry.working, badge: docId && docId !== library.docId ? library.docs.find((d) => d.id === docId)?.title || "Untitled" : undefined, dot: entry.fresh && chats.active !== tabKey(t) };
	}

	/** The tabs as `ChatTabs` shows them: a new chat first while one is being written. */
	const tabList = $derived<ChatTab[]>([
		...(chats.active === NEW_CHAT ? [{ id: NEW_CHAT, label: "New chat", owner: session.user.name, ownerId: me, mine: true, icon: "chat" as const }] : []),
		...chats.tabs.map((t): ChatTab => {
			const l = label(t);
			return { id: tabKey(t), label: l.text, owner: session.user.name, ownerId: me, mine: true, closable: true, icon: l.icon, spin: l.spin, badge: l.badge, fresh: l.dot };
		}),
	]);
	function selectTab(id: string) {
		const found = chats.tabs.find((t) => tabKey(t) === id);
		if (found) chats.show(found);
	}

	const onDoc = $derived(chats.chatsOn(library.docId));
	const others = $derived(tab?.kind === "chat" ? onDoc.filter((c) => c.id !== tab.id).length : onDoc.length);

	// ── The reply composer: the agent and model, files, dictation, /commands ─────────
	const agent = $derived(chats.agent);
	let pickerAnchor = $state<HTMLElement | null>(null);
	/** Waiting for a block's or a project's chat to be found: nothing can be written yet. */
	const waiting = $derived(!!tab && tab.kind !== "chat" && !controller);
	/** The chat the reply box writes in: none yet for a new chat. */
	const replyChat = $derived(controller?.chat);
	const draft = $derived(controller ? controller.chat.draft : chats.draft);
	function setDraft(value: string) {
		if (controller) controller.chat.draft = value;
		else chats.draft = value;
	}
	/** Where the message is written: a chat with no doc yet is kept with it. */
	const where = $derived({ ...(library.docId ? { docId: library.docId } : {}) });

	/** The chat a reply goes to: the one shown, or for a new chat one made now, with what was written moved into it. */
	async function ensureChat(): Promise<ChatController | null> {
		if (controller) return controller.chat;
		if (waiting) return null;
		const id = await chats.create();
		if (!id) return null;
		const chat = session.chats.controller(id, null);
		chat.draft = chats.draft;
		chats.draft = "";
		return chat;
	}

	async function sendReply(steer = false) {
		const chat = await ensureChat();
		if (!chat) return;
		const choice = { ...agent.choice, ...where };
		if (steer) await chat.steerDraft(choice);
		else await chat.submit(choice);
	}

	/** Things dropped on the reply box: context of the next reply. */
	async function dropRefs(refs: WorkRef[]) {
		if (library.readOnly || waiting || refs.length === 0) return;
		const chat = await ensureChat();
		if (!chat) return;
		const refused = dropIntoChat(chat, refs.map((ref) => ((ref.kind === "block" || ref.kind === "prototype") && ref.sheetId === undefined ? { ...ref, sheetId: session.sheetId ?? null } : ref)), (repoId) => sourcesOf(session.workspace!.id).repos.find((mounted) => mounted.repo.id === repoId)?.repo.slug);
		if (refused.length) session.toast(refusedText(refused));
	}

	// Blocks dragged from the canvas (pointer drags, not browser ones) are told to it by the canvas (`data-chat-drop`).
	let blocksOver = $state(false);
	$effect(() => {
		const zone = composerEl;
		if (!zone) return;
		const over = (event: Event) => (blocksOver = (event as CustomEvent<boolean>).detail);
		const drop = (event: Event) => void dropRefs((event as CustomEvent<WorkRef[]>).detail);
		zone.addEventListener("workrefover", over);
		zone.addEventListener("workrefdrop", drop);
		return () => {
			zone.removeEventListener("workrefover", over);
			zone.removeEventListener("workrefdrop", drop);
		};
	});
	// What the reply reads besides the doc: a canvas or its blocks are not in the doc, so they are read from where they are.
	const droppedChips = $derived([
		...(replyChat?.monitors ?? []).map((chip) => ({ id: chip.id, label: chip.label, icon: "activity" as const })),
		...(replyChat?.context ?? []).map((chip) => ({ id: chip.id, label: chip.label, icon: "square-dashed" as const, from: "Canvases" })),
		...(replyChat?.dropped ?? []).map((item) => ({ id: item.id, label: item.label, icon: item.kind === "doc" ? ("file-text" as const) : ("board" as const), from: item.kind === "doc" ? (item.id === library.docId ? undefined : "Docs") : "Canvases" })),
	]);
	/** The doc itself, always read: the first chip, which cannot be taken out. */
	const placeChip = $derived({ id: "doc", label: docTitle, icon: "file-text" as const, accent: true, fixed: true });

	// The paperclip's search, the same as in every chat: what is in this doc first, the rest of the workspace as links.
	const attachPlace = $derived<AttachPlace>(library.docId ? { kind: "doc", docId: library.docId } : { kind: "workspace" });
	const attachList = $derived(
		attachEntries(attachPlace, {
			docs: (session.sheets?.library.docs ?? []).filter((doc) => !doc.archived),
			prototypes: (session.sheets?.library.prototypes ?? []).filter((row) => !row.archived),
			canvases: (session.sheets?.canvases ?? []).flatMap((sheet) => (sheet.id ? [{ id: sheet.id, name: sheet.name }] : [])),
			blocks: session.pinnedIndex.contextual.map((entry) => ({ id: entry.block.id, title: entry.title, sheetId: entry.sheet.id, type: entry.block.type, tab: entry.tab })),
		}),
	);
	function attachItem(key: string) {
		const entry = attachList.find((candidate) => candidate.item.id === key);
		if (entry) void dropRefs([entry.ref]);
	}

	async function attach(files: File[]) {
		(await ensureChat())?.attach(files);
	}

	const project = $derived(tab?.kind === "project" ? chats.projectOf(tab.id) : null);

	// ── The agent as its own CLI in a terminal session ("Open in terminal"), as in the workspace chat ──
	/** The chat shown is the person's own (a doc's or a project's, not a block's): its agent's terminal is offered. */
	const canTerminal = $derived(!library.readOnly && session.canEdit && session.runnerOnline && tab?.kind !== "block" && offersTerminal(replyChat, agent.provider));
	const projectSlug = $derived(controller?.container ? (session.containers.find((c) => c.id === controller.container)?.slug ?? null) : null);
	async function showTerminal() {
		const chat = replyChat;
		if (!chat || !(await showChatTerminal(session, chat, agent.body, projectSlug))) return;
		onclose?.();
	}
	/** `@` offers the files of the chat's directory: the project's for its tab (once its directory is made), else the workspace's. */
	const files = $derived(tab?.kind === "project" ? (project?.made ? chatFilesOf(session.workspace!.id, project.slug) : null) : chatFilesOf(session.workspace!.id, null));
	$effect(() => {
		const current = files;
		if (current) return untrack(() => current.use());
	});
	async function mention(path: string) {
		const chat = await ensureChat();
		const root = project ? ({ scope: "container", container: project.slug } as const) : ({ scope: "workspace" } as const);
		chat?.addPaths([{ name: path.split("/").pop() || path, path: homePath(root, path) }]);
	}

	function dictate() {
		chats.dictation.toggle((phrase) => setDraft(appendDictated(draft, phrase)));
	}

	async function screenshot() {
		const shot = await captureScreen().catch(() => null);
		if (shot) await attach([shot]);
		else session.toast("No screenshot: the screen was not shared.", "error");
	}
	const attachFrom = $derived<ComposerAttachSource[]>(canCaptureScreen() ? [{ id: "screenshot", label: "A screenshot", icon: "monitor", run: () => void screenshot() }] : []);

	let composerEl = $state<HTMLElement>();
	const composerButton = (name: string) => composerEl?.querySelector<HTMLElement>(`[data-composer-${name}]`) ?? null;
	const commands = $derived.by(() => {
		const chat = controller?.chat;
		return chatCommands({
			running: !!chat?.running,
			stop: () => void chat?.stop(),
			model: () => (pickerAnchor = composerButton("model")),
			attach: () => composerButton("picker")?.click(),
			screenshot: canCaptureScreen() ? () => void screenshot() : undefined,
			newChat: () => chats.newChat(),
			newChatSummary: `Start another chat on ${docTitle}`,
			discard: () => {
				setDraft("");
				for (const entry of chat?.attachments ?? []) chat?.removeAttachment(entry.id);
			},
		});
	});

	const queued = $derived(
		(controller?.chat.queue ?? []).map((item) => ({
			id: item.id,
			text: `${item.held ? "Waiting for AI usage: " : ""}${item.author.id === me ? item.text : `${item.author.name}: ${item.text}`}`,
			removable: item.author.id === me || session.isOwner,
			steerable: !!controller?.chat.live?.canSteer && item.steerable && !item.pending && (item.author.id === me || session.isOwner),
			steering: item.steering,
			editable: item.editable && !item.pending && (item.author.id === me || session.isOwner),
			editing: controller?.chat.editing?.id === item.id,
		})),
	);

	const suggestions = $derived(
		library.current
			? [`What's still missing before we write the spec?`, `Sum up what ${docTitle === "Untitled" ? "this doc" : docTitle} says`, "Which screens does this touch?"]
			: ["Sum up the docs of this library", "Which projects are still open, and where do they stand?", "What should we start next?"],
	);
</script>

{#snippet filed(message: import("#lib/chat/chat.svelte.ts").ChatMessageDto)}
	{@const items = (message.filed?.items ?? []).map((item) => ({ id: item.blockId, title: item.title, folder: item.folder }))}
	<FiledCard
		rules={ruleLines}
		{items}
		doc={library.current?.title || null}
		linked={linked.has(message.id)}
		onrules={() => (rulesOpen = true)}
		onopen={(id) => library.openFile(id)}
		onlink={library.readOnly ? undefined : (ids) => {
			if (library.place(ids, "end")) linked = new Set([...linked, message.id]);
		}}
	/>
{/snippet}

{#if rulesOpen}
	<FilingRulesDialog rules={library.filingRules} defaults={DEFAULT_FILING_RULES} place={library.host.homeName()} readOnly={library.readOnly} onsave={(text) => (library.setFilingRules(text), (rulesOpen = false))} onclose={() => (rulesOpen = false)} />
{/if}

<aside class="relative flex h-full min-h-0 w-full flex-col border-l border-line bg-surface" aria-label="Chats" data-doc-chats>
	<!-- Whose room this is: the doc's. A project's tab here is that project's room, and says so. -->
	<ChatScopeBand kind={project ? "project" : "doc"} title={project ? project.title : library.current ? docTitle : "Docs"} path={[session.workspace?.name ?? "", project ? "Work" : "Docs", ...(project ? [project.title] : library.current ? [docTitle] : [])]} live={!!replyChat?.running} />
	<div class="flex flex-none items-center" data-doc-chat-tabs>
		<div class="min-w-0 flex-1">
			<ChatTabs tabs={tabList} selected={chats.active} onselect={selectTab} onclose={(id) => (id === NEW_CHAT ? undefined : chats.close(id))} onnew={() => chats.newChat()} newAt="end" onhistory={() => (chats.historyOpen = !chats.historyOpen)} historyOpen={chats.historyOpen} historyLabel="All chats by doc" {oncollapse} {collapseShortcut} tall refOf={(id) => {
				const t = chats.tabs.find((other) => tabKey(other) === id);
				return t?.kind === "chat" ? { kind: "chat", id: t.id, label: label(t).text } : t?.kind === "project" ? { kind: "project", id: t.id, label: label(t).text } : null;
			}} />
		</div>
		{#if canTerminal && replyChat}
			<span class="flex h-12 flex-none items-center border-b border-line pr-1.5" data-chat-open-terminal><IconButton label={replyChat.inTerminal ? "Show the terminal" : replyChat.terminalPending ? "Terminal opens after this turn" : "Open in terminal"} size={36} disabled={replyChat.openingTerminal} active={replyChat.inTerminal || replyChat.terminalPending} onclick={() => void showTerminal()}><Icon name="terminal" size={16} /></IconButton></span>
		{/if}
		{#if onclose}<span class="flex h-12 flex-none items-center border-b border-line pr-1.5"><IconButton label="Close chats" size={36} onclick={onclose}><Icon name="close" size={16} /></IconButton></span>{/if}
	</div>

	{#if chats.elsewhere}
		<div class="flex flex-none items-center gap-2 border-b border-line bg-info-bg px-3 py-2 text-small text-info-text" data-chat-elsewhere>
			<Icon name="file-text" size={14} class="flex-none" />
			<span class="min-w-0 flex-1">This chat is on <strong>{chats.elsewhere.title}</strong>. You have {docTitle} open.</span>
			<button type="button" class="inline-flex h-7 flex-none items-center gap-1 rounded-control border border-line bg-bg px-2 text-small text-fg hover:bg-surface-hover" data-open-doc-chats onclick={() => chats.showDocChats()}><Icon name="chat" size={12} />{docTitle}'s chats</button>
		</div>
	{:else if library.current}
		<!-- What a chat here reads and does; the other chats on the doc are in the history. -->
		<div class="flex flex-none items-start gap-2 border-b border-line px-3 py-2 text-small text-fg-muted" data-chat-on-doc>
			<Icon name="file-text" size={12} class="mt-0.5 flex-none" /><span class="min-w-0 flex-1" data-chat-focus>Focused on this doc · reads the workspace, repos and files · edits the doc</span>
			{#if others}<button type="button" class="inline-flex flex-none items-center gap-1 border-none bg-transparent p-0 text-small text-fg-muted hover:text-fg" onclick={() => (chats.historyOpen = true)}>{others} more<Icon name="chevron-down" size={10} /></button>{/if}
		</div>
	{/if}

	{#if chats.historyOpen}
		<div class="absolute right-2 top-14 z-20 flex max-h-[calc(100%-72px)] w-[min(360px,calc(100%-16px))] flex-col overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay" data-chat-history>
			<label class="m-2 flex h-9 flex-none items-center gap-2 rounded-control border border-line-strong bg-bg px-3">
				<Icon name="search" size={14} class="text-fg-muted" />
				<input class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none" placeholder="Find a chat" aria-label="Find a chat" value={chats.historyQuery} oninput={(event) => (chats.historyQuery = (event.currentTarget as HTMLInputElement).value)} onkeydown={(event) => event.key === "Escape" && (chats.historyOpen = false)} />
			</label>
			<div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
				{#each chats.history as group, g (`${group.docId ?? "none"}:${g}`)}
					<h3 class="m-0 flex items-center gap-1.5 px-2 pb-1 pt-3 text-small font-semibold text-fg-muted" data-history-doc={group.docId ?? "none"}>
						<Icon name={group.docId ? "file-text" : "chat"} size={12} />On {group.title}{group.current ? " · open now" : ""}
					</h3>
					{#each group.entries as entry, e (`${entry.chat.id}:${e}`)}
						<button type="button" class={["flex w-full items-center gap-2.5 rounded-control border-none px-2 py-1.5 text-left", entry.chat.id === tab?.id ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover"]} data-history-chat={entry.chat.id} onclick={() => chats.show({ kind: "chat", id: entry.chat.id })}>
							<Icon name={entry.working ? "loader" : "chat"} size={14} class={entry.working ? "flex-none animate-spin text-fg-muted" : "flex-none text-fg-muted"} />
							<span class="flex min-w-0 flex-1 flex-col"><span class="truncate text-small font-medium text-fg">{entry.label}</span><span class="truncate text-small text-fg-muted">{entry.detail}</span></span>
							{#if entry.fresh}<span class="size-1.5 flex-none rounded-full bg-accent-text"></span>{/if}
							{#if entry.open}<span class="flex-none text-small text-fg-muted">in a tab</span>{/if}
						</button>
					{/each}
				{:else}
					<p class="m-0 px-2 py-3 text-small text-fg-muted">{chats.historyQuery ? "No chat matches." : "No chats on this library yet."}</p>
				{/each}
			</div>
			<p class="m-0 flex flex-none items-start gap-1.5 border-t border-line px-3 py-2 text-small text-fg-muted"><Icon name="info" size={12} class="mt-0.5 flex-none" />A chat belongs to the doc it was started on, and opens with it.</p>
		</div>
	{/if}

	<div class="relative flex min-h-0 flex-1 flex-col" data-side-body={tab?.kind ?? "new"}>
		{#if !tab || chats.active === NEW_CHAT}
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
						<ChatFeed chat={controller.chat} {me} intro="" docs {filed} onanswer={() => controller?.chat.openQuestions && void controller.chat.answer(controller.chat.openQuestions.questions)} fileSrc={srcOf} runnerOnline={session.runnerOnline}>
							{#snippet actions(message)}<NextStepCards {message} canAct={session.canEdit} />{/snippet}
						</ChatFeed>
					</div>
				{/key}
			{:else}
				<div class="grid flex-1 place-items-center text-fg-muted"><Spinner size={14} /></div>
			{/if}
		{/if}
	</div>

	<div bind:this={composerEl} class="flex flex-none flex-col gap-2 border-t border-line p-3" data-chat-reply data-chat-drop>
		{#if replyChat?.inTerminal || replyChat?.terminalPending}
			<ChatTerminalBanner onshow={replyChat.terminalId && replyChat.mine ? () => void showTerminal() : undefined} onend={replyChat.mine && !library.readOnly ? () => void replyChat.endTerminal() : undefined} ending={replyChat.endingTerminal} pending={!replyChat.inTerminal && replyChat.terminalPending} />
		{/if}
		<Composer
			value={draft}
			placeholder={controller ? "Reply in this chat" : library.current ? "Ask, or tell it what to change in this doc…" : `Ask about ${docTitle}`}
			rows={1}
			maxHeight={200}
			working={!!replyChat?.working}
			disabled={library.readOnly || waiting}
			busy={replyChat?.live?.queuedReason === "load" ? "Runner busy" : null}
			modelLabel={agent.label}
			attachments={replyChat?.attachments ?? []}
			{queued}
			oninput={setDraft}
			onsend={() => void sendReply()}
			onstop={() => void replyChat?.stop()}
			onattach={(list) => void attach(list)}
			{attachFrom}
			onremoveattachment={(id) => replyChat?.removeAttachment(id)}
			onpickmodel={(anchor) => (pickerAnchor = pickerAnchor ? null : anchor)}
			onremovequeued={replyChat ? (id) => void replyChat.unqueue(id) : undefined}
			onclearqueued={replyChat ? () => void replyChat.clearQueue(session.isOwner) : undefined}
			onsteerqueued={replyChat ? (id) => void replyChat.steer(id) : undefined}
			oneditqueued={replyChat ? (id) => replyChat.editQueued(id) : undefined}
			editing={!!replyChat?.editing}
			oncanceledit={() => replyChat?.cancelEdit()}
			onsteer={replyChat?.mine && replyChat.live?.canSteer ? () => void sendReply(true) : undefined}
			{commands}
			files={files?.paths ?? []}
			onmention={(path) => void mention(path)}
			chips={[...(library.current && !project ? [placeChip] : []), ...droppedChips]}
			attachItems={library.readOnly || waiting ? [] : attachList.map((entry) => entry.item)}
			attachHere={hereHeading(attachPlace)}
			onattachitem={attachItem}
			reads={project ? undefined : { icon: "file-text", what: library.current ? "this doc" : "this library", rest: "Drop anything here to attach it." }}
			dropText={{ title: "Drop to attach it to this message", body: "If it is not in this doc, it stays where it is: the agent reads a link to it." }}
			onremovechip={(id) => replyChat?.removeContext(id)}
			accepts={(types) => dragKinds(types).items}
			ondropdata={(data) => void dropRefs(refsOfDrop(data))}
			dropHint={blocksOver && !library.readOnly && !waiting}
			onaddchip={() => composerButton("mention")?.click()}
			dictation={{ listening: chats.dictation.listening, supported: chats.dictation.supported, busy: chats.dictation.transcribing, ontoggle: dictate }}
		/>
	</div>
</aside>

{#if pickerAnchor}<AgentPickerPopover {agent} anchor={pickerAnchor} onclose={() => (pickerAnchor = null)} />{/if}

