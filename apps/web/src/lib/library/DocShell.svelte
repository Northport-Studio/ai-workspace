<script lang="ts">
	/*
	 * A library on screen: the open doc (or, with none open, all docs and projects) with "Start work" floating over it, a
	 * file opened over it in the file dialog, and the chats on the right (hidden with ⌘.). Its docs are in the workspace sidebar's tree,
	 * under the library, and its files in the workspace's Files panel. On a phone the work composer is a bottom sheet and
	 * the chats full screen.
	 */
	import { projectsLinkedTo } from "#lib/container/project-page.ts";
	import { untrack } from "svelte";
	import type { LinkedWork } from "@yard/shared/ui";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { containerProgress } from "#lib/container/progress.ts";
	import { hotkeys, KEYS, formatKeys } from "#lib/hotkeys.svelte.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { projectGroup, projectStatus } from "#lib/workspace/project-groups.ts";
	import BoardSpecPanel from "#lib/canvas/BoardSpecPanel.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { DOC_PANEL, docPanelWidth } from "#lib/state/layout.svelte.ts";
	import { SheetAccessState } from "#lib/state/sheets.svelte.ts";
	import SheetAccessDialog from "#lib/workspace/SheetAccessDialog.svelte";
	import type { LibraryState } from "./library.svelte.ts";
	import type { DocChatsState } from "./doc-chats.svelte.ts";
	import { docRepos } from "./doc-repos.ts";
	import { askInLibrary } from "./work-place.ts";
	import type { DocPageState } from "./doc-page.svelte.ts";
	import DocChats from "./DocChats.svelte";
	import BlockFileDialog from "./BlockFileDialog.svelte";
	import DocPage from "./DocPage.svelte";
	import { activityText } from "@yard/shared/chat";
	import { InvestigationBar } from "@yard/shared/ui";
	import { investigationOfDoc } from "#lib/workspace/investigations.ts";
	import { CONTINUE, investigationUi, type ContinueAs } from "#lib/workspace/investigation.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		library: LibraryState;
		page: DocPageState;
		chats: DocChatsState;
	}

	let { session, library, page, chats }: Props = $props();

	let chatsOpen = $state(false);
	// A file opened from a chat opens in the file dialog: on a phone the chats give way to it.
	$effect(() => {
		if (phone && library.shown) chatsOpen = false;
	});
	// Another doc (one opened, or a new one) closes the file shown over the doc.
	let lastDoc: string | null | undefined;
	$effect(() => {
		const id = library.docId;
		if (lastDoc !== undefined && id !== lastDoc) untrack(() => library.closeFile());
		lastDoc = id;
	});
	const phone = $derived(viewport.phone);
	const saved = $derived(library.canvas.sync === "synced" ? (session.dirty.length ? "Saved" : "Saved") : library.canvas.sync === "connecting" ? "Opening…" : "Offline");
	const chatCount = $derived(chats.chatsOn(library.docId).length);

	// ── An investigation's doc: a bar under the header says how it stands, and offers what comes next ──
	const investigation = $derived(investigationOfDoc(library.docId, session.sheets ?? null));
	const investigationKey = $derived(investigation?.sheetId ?? null);
	$effect(() => {
		const sheetId = investigationKey;
		if (!sheetId) return;
		untrack(() => (investigationUi.open = { session, sheetId, doc: true }));
		return () => {
			if (investigationUi.open?.sheetId === sheetId) investigationUi.open = null;
		};
	});
	/** What its agent is doing right now, for the bar. */
	const investigationStep = $derived.by(() => {
		const last = investigation?.state === "running" && investigation.chatId ? session.chats.peek(investigation.chatId)?.live?.activity.at(-1) : undefined;
		return last ? activityText(last) : null;
	});
	/** "Ask again" on a failed investigation: the question goes to its chat once more. */
	function askAgain() {
		if (!investigation?.chatId) return;
		const chat = session.chats.controller(investigation.chatId, null);
		void chat.send(investigation.title, { ...(library.docId ? { docId: library.docId } : {}) }).then((ok) => {
			if (!ok) session.toast(chat.problem?.message ?? "The question could not be sent again.", "error");
		});
	}

	const openSpec = $derived.by(() => {
		const id = library.canvas.specs.openId;
		const block = id ? library.canvas.byId.get(id) : undefined;
		return block?.type === "spec" ? block : null;
	});

	// The right panel's left edge is dragged to resize it; the layout keeps the width asked for and fits it to the library.
	const layout = $derived(session.layout);
	let shellWidth = $state(0);
	const panelWidth = $derived(docPanelWidth(shellWidth, layout.docPanelWidth));
	const panelMax = $derived(docPanelWidth(shellWidth, DOC_PANEL.max));
	let resizing = $state(false);
	let origin = { x: 0, width: 0 };
	function resizeDown(event: PointerEvent) {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		origin = { x: event.clientX, width: panelWidth };
		resizing = true;
	}
	function resizeUp() {
		if (!resizing) return;
		resizing = false;
		layout.endDocPanelResize();
	}
	function resizeKey(event: KeyboardEvent) {
		if (event.key === "Home") return (event.preventDefault(), layout.resetDocPanelWidth());
		if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
		event.preventDefault();
		layout.resizeDocPanel(Math.min(panelMax, panelWidth + (event.key === "ArrowLeft" ? 16 : -16)));
		layout.endDocPanelResize();
	}

	function ask(text: string) {
		void askInLibrary(session, library, chats, { text, blocks: [], docIds: library.docId ? [library.docId] : [], attachments: [], choice: chats.agent.choice });
		chatsOpen = phone;
	}
	// ── The doc's header: its repositories, the work started from it, the chat column hidden or shown ──
	const sources = $derived(sourcesOf(session.workspace!.id));
	$effect(() => sources.use());
	const repos = $derived.by(() => {
		const docId = library.docId;
		if (!docId) return [];
		const mounted = sources.repos.map((entry) => ({ id: entry.repo.id, fullName: entry.repo.fullName }));
		return docRepos(library, docId, mounted).map((repo) => ({ id: repo.repoId, name: repo.fullName, branch: sources.repos.find((entry) => entry.repo.id === repo.repoId)?.branch ?? undefined, on: repo.on, reason: repo.reason }));
	});
	/** Projects started from the doc, the active ones first. */
	const linked = $derived.by((): LinkedWork[] => {
		const docId = library.docId;
		if (!docId) return [];
		const rank = (group: string) => (group === "running" ? 0 : group === "needs_you" ? 1 : 2);
		return projectsLinkedTo(session.containers, "doc", docId)
			.sort((a, b) => rank(projectGroup(a)) - rank(projectGroup(b)) || b.updatedAt.localeCompare(a.updatedAt))
			.map((container) => {
				const status = projectStatus(container);
				const progress = containerProgress(container);
				return {
					id: container.id,
					title: container.title,
					state: status.label,
					tone: status.tone,
					progress: progress && progress.total > 0 ? progress.done / progress.total : null,
					step: progress && progress.total > 0 ? `step ${Math.min(progress.total, progress.done + 1)} of ${progress.total}` : undefined,
					onopen: () => session.openContainer(container.id, container.slug),
				};
			});
	});
	const chatHidden = $derived(!phone && layout.docChatHidden);
	$effect(() => hotkeys.register([{ keys: KEYS.docChat, label: "Hide or show the doc's chat", group: "Board", whileTyping: true, when: () => !phone, run: () => layout.toggleDocChat() }]));

	/** "Start work" in the doc's header: the composer opens with this doc (and its repositories) as chips. */
	const work = $derived(session.work);
	const startWork = $derived(!!work && !library.readOnly);
	/**
	 * The document that keeps these docs, when it is a restricted one kept apart: its access is the docs' (the workspace's
	 * own document has no row and is open to everyone in the workspace).
	 */
	const holder = $derived.by(() => {
		const home = library.host.homeId();
		const sheet = home ? session.sheets?.byId(home) : undefined;
		return sheet?.id && sheet.canManage ? sheet.id : null;
	});
	let access = $state.raw<SheetAccessState | null>(null);
	function openAccess() {
		const sheets = session.sheets;
		if (!sheets || !holder) return;
		access = new SheetAccessState(sheets, holder);
		void access.load();
	}
	function startDocWork() {
		work?.addDoc();
		work?.open();
	}
</script>

<div class="relative flex min-h-0 min-w-0 flex-1" data-library-shell={library.docId ?? ""} bind:clientWidth={shellWidth}>
	<div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
		{#if openSpec}
			<!-- "Edit spec": the spec as a page over the doc, with the spec editor. -->
			<div class="absolute inset-0 z-20 flex flex-col bg-bg" data-spec-page>
				<BoardSpecPanel canvas={library.canvas} block={openSpec} variant="full" />
			</div>
		{/if}
		{#if library.shown}
			<BlockFileDialog {session} {library} oninsert={library.current ? (id) => page.insert(id) : undefined} />
		{/if}
		{#if library.docId}
			<DocPage
				{library}
				docState={page}
				people={session.everyone}
				{saved}
				{phone}
				chats={phone ? { count: chatCount, onopen: () => (chatsOpen = true) } : undefined}
				picked={{ count: library.picked.count, onclear: () => library.picked.clear() }}
				repos={{ list: repos, ontoggle: (id, on) => library.setRepo(library.docId!, id, on), onconnect: () => void openSettings("repositories") }}
				chatHidden={chatHidden ? { count: chatCount, onshow: () => layout.setDocChat(true) } : null}
				{linked}
				onstartwork={startWork ? startDocWork : undefined}
				onaccess={holder ? openAccess : undefined}
				band={investigation ? investigationBand : undefined}
			/>
			{#snippet investigationBand()}
				{#if investigation}
					<InvestigationBar
						doc
						state={investigation.state}
						step={investigationStep}
						blocks={investigation.blocksPosted}
						error={investigation.error}
						actions={session.canEdit ? CONTINUE.map((item) => ({ id: item.as, label: item.label, hint: item.hint.replace("this tab", "this doc") })) : []}
						busy={investigationUi.busy?.startsWith(`${investigation.sheetId}:`) ? investigationUi.busy.split(":")[1] : null}
						onaction={(id) => void investigationUi.continueAs(id as ContinueAs)}
						onaskagain={session.canEdit ? askAgain : undefined}
					/>
				{/if}
			{/snippet}
		{/if}
	</div>

	{#if !phone && !chatHidden}
		<div class="relative flex min-h-0 flex-none" style:width="{panelWidth}px" data-doc-panel>
			<DocChats {session} {library} {chats} onask={ask} oncollapse={() => layout.setDocChat(false)} collapseShortcut={formatKeys(KEYS.docChat)} />
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<div
				role="separator"
				aria-orientation="vertical"
				aria-label="Resize panel width"
				aria-valuenow={Math.round(panelWidth)}
				aria-valuemin={DOC_PANEL.min}
				aria-valuemax={Math.round(panelMax)}
				tabindex="0"
				title="Drag to resize, double-click to reset"
				class={["absolute inset-y-0 left-0 z-10 w-[5px] cursor-ew-resize touch-none select-none transition-colors duration-150 hover:bg-accent-subtle focus-visible:bg-accent-subtle focus-visible:-outline-offset-2", resizing && "bg-accent-subtle"]}
				data-doc-panel-resize
				onpointerdown={resizeDown}
				onpointermove={(event) => resizing && layout.resizeDocPanel(Math.min(panelMax, origin.width - (event.clientX - origin.x)))}
				onpointerup={resizeUp}
				onpointercancel={resizeUp}
				onlostpointercapture={resizeUp}
				ondblclick={() => layout.resetDocPanelWidth()}
				onkeydown={resizeKey}
			></div>
		</div>
	{:else if chatsOpen}
		<div class="fixed inset-0 z-50 flex flex-col bg-surface pt-[var(--safe-top)]" data-phone-chats-open>
			<DocChats {session} {library} {chats} onask={ask} onclose={() => (chatsOpen = false)} />
		</div>
	{/if}
</div>

{#if access}
	<SheetAccessDialog {access} kind="doc" onclose={() => (access = null)} />
{/if}
