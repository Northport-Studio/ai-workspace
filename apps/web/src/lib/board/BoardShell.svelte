<script lang="ts">
	/*
	 * A board on screen: the open doc (or, with none open, all docs and projects) with the composer floating over it (or
	 * a file opened over it), its Files panel when "Files" is pressed, and the chats on the right. Its docs are in the
	 * workspace sidebar's tree, under the board. On a phone the Files panel is a bottom sheet, the composer a bottom
	 * sheet and the chats full screen.
	 */
	import { untrack } from "svelte";
	import { Sheet } from "@yard/shared/ui";
	import BoardComposer from "./BoardComposer.svelte";
	import BoardSpecPanel from "#lib/canvas/BoardSpecPanel.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { DOC_PANEL, docPanelWidth, FILES_PANEL, OVERLAY_BELOW } from "#lib/state/layout.svelte.ts";
	import type { BoardState } from "./board.svelte.ts";
	import type { DocComposerState } from "./composer.svelte.ts";
	import type { DocChatsState } from "./doc-chats.svelte.ts";
	import type { DocPageState } from "./doc-page.svelte.ts";
	import DocChats from "./DocChats.svelte";
	import FileMainPane from "./FileMainPane.svelte";
	import DocPage from "./DocPage.svelte";
	import BoardOverview from "./BoardOverview.svelte";
	import BoardFilesPanel from "./BoardFilesPanel.svelte";

	interface Props {
		session: WorkspaceSession;
		board: BoardState;
		page: DocPageState;
		chats: DocChatsState;
		composer: DocComposerState;
	}

	let { session, board, page, chats, composer }: Props = $props();

	let picker = $state<HTMLInputElement>();
	/** A phone: the board's files as a bottom sheet. */
	let filesSheet = $state(false);
	let chatsOpen = $state(false);
	// A file opened from the files sheet or a chat is shown full screen, in the main pane: the sheet and the chats give way.
	$effect(() => {
		if (phone && board.shown) {
			filesSheet = false;
			chatsOpen = false;
		}
	});
	// Another doc (one opened, or a new one) closes the file shown over the doc.
	let lastDoc: string | null | undefined;
	$effect(() => {
		const id = board.docId;
		if (lastDoc !== undefined && id !== lastDoc) untrack(() => board.closeFile());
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
	/** "Files N" in the bar: the panel beside the page, or a phone's sheet. */
	const files = $derived({ count: board.fileCount, open: phone ? filesSheet : layout.filesOpen, ontoggle: () => (phone ? (filesSheet = !filesSheet) : layout.toggleFiles()) });
	/** Below the overlay width the Files panel lies over the page instead of taking room beside it. */
	const filesOver = $derived(viewport.width < OVERLAY_BELOW);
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
		composer.mode = "ask";
		composer.text = text;
		void composer.send();
		chatsOpen = phone;
	}
</script>

<div class="relative flex min-h-0 min-w-0 flex-1" data-board-shell={board.docId ?? ""} bind:clientWidth={shellWidth}>
	<div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
		{#if openSpec}
			<!-- "Edit spec": the spec as a page over the doc, with the spec editor. -->
			<div class="absolute inset-0 z-20 flex flex-col bg-bg" data-spec-page>
				<BoardSpecPanel canvas={board.canvas} block={openSpec} variant="full" />
			</div>
		{/if}
		{#if board.shown}
			<FileMainPane {board} fileUrl={(path) => session.fileUrl(path)} me={session.user.id} back={board.current?.title || "Untitled"} oninsert={(id) => page.insert(id)} />
		{/if}
		{#if board.docId}
			<DocPage {board} docState={page} people={session.everyone} {saved} {phone} {files} chats={phone ? { count: chatCount, onopen: () => (chatsOpen = true) } : undefined} picked={{ count: board.picked.count, onclear: () => board.picked.clear() }}>
				{#snippet composer()}{@render composerView()}{/snippet}
			</DocPage>
		{:else}
			<BoardOverview {session} {board} {chats} {phone} {files}>
				{#snippet composer()}{@render composerView()}{/snippet}
			</BoardOverview>
		{/if}
	</div>

	{#if !phone && layout.filesOpen}
		<!-- The board's files, at the right of the page; over it in a narrow window. -->
		<div class={["flex min-h-0 flex-none", filesOver && "absolute inset-y-0 z-20 shadow-overlay"]} style:width="{FILES_PANEL}px" style:right={filesOver ? `${panelWidth}px` : undefined} data-files-panel>
			<BoardFilesPanel {session} onclose={() => layout.setFiles(false)} />
		</div>
	{/if}

	{#if !phone}
		<div class="relative flex min-h-0 flex-none" style:width="{panelWidth}px" data-doc-panel>
			<DocChats {session} {board} {chats} onask={ask} />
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
			<DocChats {session} {board} {chats} onask={ask} onclose={() => (chatsOpen = false)} />
		</div>
	{/if}
</div>

{#if phone && filesSheet}
	<Sheet title="Files" bare placement="bottom" data={{ "data-board-files-sheet": "" }} onclose={() => (filesSheet = false)}>
		<BoardFilesPanel {session} variant="sheet" onclose={() => (filesSheet = false)} onopened={() => (filesSheet = false)} />
	</Sheet>
{/if}

<input bind:this={picker} type="file" multiple hidden data-composer-files onchange={(event) => {
	const input = event.currentTarget as HTMLInputElement;
	composer.addFiles([...(input.files ?? [])]);
	input.value = "";
}} />

{#snippet composerView()}
	<BoardComposer {composer} onpickfiles={() => picker?.click()} {phone} />
{/snippet}
