<script lang="ts" module>
	/** What the frame gives the page inside it. */
	export interface LibraryFrame {
		/** "Saved", "Opening…", "Offline". */
		saved: string;
		phone: boolean;
		/** The chats on what is open, for a "Chats N" button. */
		chatCount: number;
		/** A phone: the chats full screen. */
		openChats: () => void;
		/** A phone: the chats are open full screen. */
		chatsOpen: boolean;
		/** A question to the chats beside the page: the chat column, or full screen on a phone. */
		ask: (text: string) => void;
		/** The chat column is hidden (⌘.); `showChats` brings it back. */
		chatHidden: boolean;
		showChats: () => void;
	}
</script>

<script lang="ts">
	/*
	 * A page of the library: a doc (`DocShell`), or a prototype (`PrototypePage`). The frame is
	 * what they share:
	 *
	 * - a file of the library opened over the page in the file dialog (`BlockFileDialog`),
	 * - the chats column on the right, resized by its left edge (`ResizeHandle`, the width kept by the layout), and
	 *   hidden with ⌘. where the page allows it,
	 * - on a phone the chats full screen, opened by the bar's "Chats N" (or the page's own head),
	 * - `ask(text)`: a suggested question goes to the chats (`askInLibrary`),
	 * - a breadcrumb bar (`crumbs`), with what was saved, who is here, and the page's own actions.
	 *
	 * The page inside it is `children`, given the frame's state.
	 */
	import type { Snippet } from "svelte";
	import { AvatarStack, Icon, IconButton, ResizeHandle, Sheet } from "@yard/shared/ui";
	import { formatKeys, KEYS } from "#lib/hotkeys.svelte.ts";
	import { DOC_PANEL, docPanelWidth } from "#lib/format/layout.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import BlockFileDialog from "./BlockFileDialog.svelte";
	import ChatPanel from "#lib/chat/ChatPanel.svelte";
	import { isPaneFrame } from "#lib/workspace/pane.svelte.ts";
	import type { DocChatsState } from "./doc-chats.svelte.ts";
	import type { LibraryState } from "./library.svelte.ts";
	import { sendContext } from "#lib/chat/send-context.ts";
	import { askInLibrary } from "./work-place.ts";

	/** The least the page beside the chats column keeps; narrower, the column is not drawn. */
	const PAGE_MIN = 360;

	interface Props {
		session: WorkspaceSession;
		library: LibraryState;
		chats: DocChatsState;
		phone: boolean;
		/** What a question asked from the page reads besides its words: this doc, this prototype. */
		context?: () => { blocks?: { sheetId: string | null; blockId: string }[]; docIds?: string[] };
		/** The chat column can be hidden (⌘.), as on a doc. */
		collapsible?: boolean;
		/** "Add to this doc" in the file dialog; absent where no doc can take it. */
		oninsert?: (blockId: string) => void;
		/** The breadcrumb of the bar over the page; left out, the page draws its own head. */
		crumbs?: Snippet;
		/** The page's own buttons in the bar, before what was saved and who is here. */
		actions?: Snippet;
		/** Whether the bar says what was saved. */
		showSaved?: boolean;
		/** A phone's head instead of the bar. */
		phoneHead?: Snippet<[LibraryFrame]>;
		/** Over the page, inside its column: a page that covers it (a spec opened from the doc). */
		cover?: Snippet;
		/** The column the page is in: its name and data attributes. */
		label?: string;
		barData?: Record<string, string>;
		/** On the frame itself. */
		data?: Record<string, string | undefined>;
		children: Snippet<[LibraryFrame]>;
	}

	let { session, library, chats, phone, context, collapsible = false, oninsert, crumbs, actions, showSaved = true, phoneHead, cover, label, barData = {}, data = {}, children }: Props = $props();

	const layout = $derived(session.layout);
	let chatsOpen = $state(false); // ui-state: the chats column is open on a phone
	// A file opened from a chat opens in the file dialog: on a phone the chats give way to it.
	$effect(() => {
		if (phone && library.shown) chatsOpen = false;
	});

	const saved = $derived(library.canvas.sync === "synced" ? "Saved" : library.canvas.sync === "connecting" ? "Opening…" : "Offline");
	const chatCount = $derived(chats.chatsOn(library.docId).length);
	// The row's width, measured: in a narrow pane the page has the whole pane and the chats column is not drawn, as in a
	// pane opened on its own (Expand has the chats).
	let rowWidth = $state(0); // ui-state: measured width
	const roomy = $derived(rowWidth === 0 || rowWidth >= DOC_PANEL.min + PAGE_MIN);
	const chatHidden = $derived(collapsible && !phone && roomy && layout.docChatHidden);
	$effect(() => {
		if (!collapsible) return;
		return session.registerHotkeys([{ keys: KEYS.docChat, label: "Hide or show the doc's chat", group: "Docs", whileTyping: true, when: () => !phone, run: () => layout.toggleDocChat() }]);
	});

	function ask(text: string) {
		const extra = context?.() ?? {};
		void askInLibrary(session, library, chats, { text, given: sendContext([...(extra.blocks ?? []).map((block) => ({ kind: "block", id: block.blockId, sheetId: block.sheetId })), ...(extra.docIds ?? []).map((id) => ({ kind: "doc", id }))]), attachments: [], choice: chats.agent.choice });
		chatsOpen = phone;
	}

	const frame = $derived<LibraryFrame>({ saved, phone, chatCount, openChats: () => (chatsOpen = true), chatsOpen, ask, chatHidden, showChats: () => layout.setDocChat(true) });

	// The chats column's left edge is dragged to resize it; the layout keeps the width asked for and fits it to the page.
	const panelWidth = $derived(docPanelWidth(rowWidth, layout.docPanelWidth));
	const panelMax = $derived(docPanelWidth(rowWidth, DOC_PANEL.max));
	let dragFrom = 0;
</script>

<div class="relative flex min-h-0 min-w-0 flex-1" bind:clientWidth={rowWidth} data-library-frame {...data}>
	<section class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg" aria-label={label}>
		{#if cover}{@render cover()}{/if}
		{#if library.shown}
			<BlockFileDialog {session} {library} {oninsert} />
		{/if}
		{#if phone && phoneHead}
			{@render phoneHead(frame)}
		{:else if crumbs}
			<div class="flex h-12 flex-none items-center gap-2 border-b border-line bg-bg px-4" data-library-bar {...barData}>
				<nav aria-label="Breadcrumb" class="flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">{@render crumbs()}</nav>
				<span class="flex-1"></span>
				{#if actions}{@render actions()}{/if}
				{#if showSaved}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" role="status">{saved}</span>{/if}
				{#if session.everyone.length}<AvatarStack people={session.everyone} />{/if}
				{#if phone}
					<button type="button" class="inline-flex h-11 flex-none items-center gap-1.5 rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover)" aria-label="Chats, {chatCount}" data-phone-chats onclick={() => (chatsOpen = true)}><Icon name="message-square" size={18} />{chatCount}</button>
				{/if}
			</div>
		{/if}
		{@render children(frame)}
	</section>

	<!-- Opened in a pane, or in one too narrow for both, it has only that pane: Expand has the chats. -->
	{#if !phone && !chatHidden && roomy && !isPaneFrame()}
		<div class="relative flex min-h-0 flex-none" style:width="{panelWidth}px" data-doc-panel>
			<ChatPanel {session} doc={{ library, chats, onask: ask }} oncollapse={collapsible ? () => layout.setDocChat(false) : undefined} collapseShortcut={collapsible ? formatKeys(KEYS.docChat) : undefined} />
			<ResizeHandle
				direction="horizontal"
				overlay
				class="absolute inset-y-0 left-0 w-[5px]"
				label="Resize panel width"
				value={panelWidth}
				min={DOC_PANEL.min}
				max={panelMax}
				title="Drag to resize, double-click to reset"
				data={{ "data-doc-panel-resize": "" }}
				ondragstart={() => (dragFrom = panelWidth)}
				ondrag={(dx) => layout.resizeDocPanel(Math.min(panelMax, dragFrom - dx))}
				ondragend={() => layout.endDocPanelResize()}
				onreset={() => layout.resetDocPanelWidth()}
			/>
		</div>
	{:else if phone && chatsOpen}
		<!-- A phone's chats: the whole screen, as every phone sheet (focus stays inside, Escape closes it). -->
		<Sheet title="Chats" bare data={{ "data-phone-chats-open": "" }} onclose={() => (chatsOpen = false)}>
			<ChatPanel {session} doc={{ library, chats, onask: ask }} onclose={() => (chatsOpen = false)} />
		</Sheet>
	{/if}
</div>
