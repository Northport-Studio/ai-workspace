<script lang="ts">
	/*
	 * A board on screen: the open doc (or, with none open, all docs and projects) with the composer floating over it, and the chats (and files opened beside
	 * them) on the right. The side nav is the workspace sidebar's board level (`WorkspaceNavHost`). On a phone the side
	 * nav is a drawer behind ☰, the composer a bottom sheet and the chats full screen.
	 */
	import { DocComposer, Drawer, Icon, IconButton } from "@yard/shared/ui";
	import BoardSpecPanel from "#lib/canvas/BoardSpecPanel.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { DOC_PANEL, docPanelWidth } from "#lib/state/layout.svelte.ts";
	import type { BoardState } from "./board.svelte.ts";
	import type { DocComposerState } from "./composer.svelte.ts";
	import type { DocChatsState } from "./doc-chats.svelte.ts";
	import type { DocPageState } from "./doc-page.svelte.ts";
	import AgentPickerPopover from "#lib/chat/AgentPickerPopover.svelte";
	import DocChats from "./DocChats.svelte";
	import DocPage from "./DocPage.svelte";
	import BoardOverview from "./BoardOverview.svelte";
	import WorkspaceNavHost from "#lib/workspace/WorkspaceNavHost.svelte";
	import { NavLevel } from "#lib/workspace/nav-level.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		board: BoardState;
		page: DocPageState;
		chats: DocChatsState;
		composer: DocComposerState;
	}

	let { session, board, page, chats, composer }: Props = $props();

	let picker = $state<HTMLInputElement>();
	let drawer = $state(false);
	let chatsOpen = $state(false);
	/** The drawer's own level: the board's docs and files, or "← workspace" for the places. */
	const drawerLevel = new NavLevel();
	// A file opened from the drawer is shown with the chats, full screen.
	$effect(() => {
		if (phone && board.shown) {
			drawer = false;
			chatsOpen = true;
		}
	});
	// Another doc (one opened, or a new one) is shown behind the drawer: the drawer gives way to it.
	let lastDoc: string | null | undefined;
	$effect(() => {
		const id = board.docId;
		if (lastDoc !== undefined && id !== lastDoc) drawer = false;
		lastDoc = id;
	});
	const phone = $derived(viewport.phone);
	const saved = $derived(board.canvas.sync === "synced" ? (session.dirty.length ? "Saved" : "Saved") : board.canvas.sync === "connecting" ? "Opening…" : "Offline");
	const chatCount = $derived(chats.chatsOn(board.docId).length);

	const openSpec = $derived.by(() => {
		const id = board.canvas.specs.openId;
		const block = id ? board.canvas.byId.get(id) : undefined;
		return block?.type === "spec" ? block : null;
	});

	// The right panel's left edge is dragged to resize it; the layout keeps the width asked for and fits it to the board.
	const layout = $derived(session.layout);
	let shellWidth = $state(0);
	const panelWidth = $derived(docPanelWidth(shellWidth, layout.docPanelWidth, chats.activeTab?.kind === "file"));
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
		composer.mode = "ask";
		composer.text = text;
		void composer.send();
		chatsOpen = phone;
	}
</script>

<div class="relative flex min-h-0 min-w-0 flex-1" data-board-shell={board.docId ?? ""} bind:clientWidth={shellWidth}>
	<div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
		{#if phone}
			<header class="frame-stone flex h-14 flex-none items-center gap-1 bg-bg px-1 text-fg" data-board-phone-head data-tap-region>
				<IconButton label="Docs and files" size={44} onclick={() => (drawer = true)}><Icon name="menu" size={18} /></IconButton>
				<div class="flex min-w-0 flex-1 flex-col px-1">
					<span class="truncate text-small text-fg-muted" data-phone-board>{board.host.boardName()}{board.current && board.current.naming !== "named" ? " · naming…" : board.picked.count ? ` · ${board.picked.count} picked` : ""}</span>
					<span class="truncate text-body font-semibold">{board.current ? board.current.title || "Untitled" : "All docs and projects"}</span>
				</div>
				<button type="button" class="relative grid size-11 flex-none place-items-center rounded-control border-none bg-transparent text-fg" aria-label={`Chats on this doc: ${chatCount}`} data-phone-chats onclick={() => (chatsOpen = true)}>
					<Icon name="chat" size={18} />
					{#if chatCount}<span class="absolute right-0.5 top-0.5 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-small font-semibold leading-5 text-accent-contrast">{chatCount}</span>{/if}
				</button>
				<IconButton label="Docs and files" size={44} onclick={() => (drawer = true)}><Icon name="dots" size={18} /></IconButton>
			</header>
		{/if}
		{#if openSpec}
			<!-- "Edit spec": the spec as a page over the doc, with the spec editor. -->
			<div class="absolute inset-0 z-20 flex flex-col bg-bg" data-spec-page>
				<BoardSpecPanel canvas={board.canvas} block={openSpec} variant="full" />
			</div>
		{/if}
		{#if board.docId}
			<DocPage {board} docState={page} people={session.everyone} {saved} {phone} picked={{ count: board.picked.count, onclear: () => board.picked.clear() }}>
				{#snippet composer()}{@render composerView()}{/snippet}
			</DocPage>
		{:else}
			<BoardOverview {session} {board} {chats} {phone}>
				{#snippet composer()}{@render composerView()}{/snippet}
			</BoardOverview>
		{/if}
	</div>

	{#if !phone}
		<div class="relative flex min-h-0 flex-none" style:width="{panelWidth}px" data-doc-panel>
			<DocChats {session} {board} {chats} onask={ask} oninsert={(id) => page.insert(id)} />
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
			<DocChats {session} {board} {chats} onask={ask} oninsert={(id) => page.insert(id)} onclose={() => (chatsOpen = false)} />
		</div>
	{/if}
</div>

{#if phone && drawer}
	<Drawer label="Docs and files" data={{ "data-board-drawer": "" }} onclose={() => (drawer = false)}>
		<WorkspaceNavHost {session} open variant="drawer" base={`/${session.orgSlug}/w/${session.workspace?.slug ?? session.slug}`} place="board" level={drawerLevel} ontoggle={(open) => (drawer = open)} onpeople={() => {}} />
	</Drawer>
{/if}

<input bind:this={picker} type="file" multiple hidden data-composer-files onchange={(event) => {
	const input = event.currentTarget as HTMLInputElement;
	composer.addFiles([...(input.files ?? [])]);
	input.value = "";
}} />

{#snippet composerView()}
	<DocComposer
		text={composer.text}
		ontext={(value) => (composer.text = value)}
		placeholder={composer.placeholder}
		chip={composer.chip}
		context={composer.context}
		contextOpen={composer.contextOpen}
		oncontextopen={(open) => ((composer.contextOpen = open), open && ((composer.attachOpen = false), composer.openSearch(false)))}
		onremovecontext={(id) => composer.removeContext(id)}
		notRead={composer.notRead}
		attachments={composer.attachmentViews}
		onremoveattachment={(id) => composer.removeAttachment(id)}
		onretry={(id) => composer.retry(id)}
		transcribed={composer.transcribed}
		attachOpen={composer.attachOpen}
		onattachopen={(open) => ((composer.attachOpen = open), open && (composer.contextOpen = false))}
		onattach={(kind) => void composer.attachFrom(kind, () => picker?.click())}
		search={{ open: composer.search.open, query: composer.search.query, items: composer.searchItems, active: composer.search.active }}
		onsearch={(open) => composer.openSearch(open)}
		onsearchquery={(query) => (composer.search = { ...composer.search, query, active: 0 })}
		onsearchpick={(id) => composer.pick(id)}
		onsearchmove={(by) => composer.moveSearch(by)}
		modes={composer.modes}
		mode={composer.mode}
		onmode={(mode) => (composer.mode = mode)}
		specify={{ open: composer.specifyOpen, prefs: composer.prefs, summary: composer.specifySummary }}
		onspecify={(open) => (composer.specifyOpen = open)}
		onprefs={(prefs) => composer.setPrefs(prefs)}
		canSend={composer.canSend}
		sending={composer.sending}
		onsend={() => void composer.send()}
		onstop={() => void composer.stop()}
		offline={!composer.online}
		queued={composer.queued && composer.online}
		expanded={composer.expanded}
		onexpand={() => (composer.expanded = !composer.expanded)}
		modelLabel={composer.takesModel ? chats.agent.label : undefined}
		onpickmodel={(anchor) => (composer.modelAnchor = composer.modelAnchor ? null : anchor)}
		dictating={composer.dictation.listening}
		ondictate={() => composer.dictate()}
		onfiles={(files) => composer.addFiles(files)}
		{phone}
		disabled={board.readOnly}
	/>
{/snippet}

{#if composer.modelAnchor}<AgentPickerPopover agent={chats.agent} anchor={composer.modelAnchor} onclose={() => (composer.modelAnchor = null)} />{/if}

