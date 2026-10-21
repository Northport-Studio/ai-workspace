<script lang="ts">
	/*
	 * The chat, docked on the bottom bar: minimised it is only the chat button in the bar (`CanvasDock`); open it is
	 * a panel standing on the bar's bottom edge at the right; expanded it is wider, from just under the toolbar row
	 * to the bottom edge. Its chats are tabs inside it. ⇧⌘J minimises and opens it.
	 * It stays anchored at the bottom right and is resized by its left edge, its top edge and its top-left corner
	 * (expanded: the left edge only); a double-click on one of them gives the default size back. What was asked for is
	 * kept per browser (`layout.chatSize`); what is drawn is fitted to the frame.
	 * It never covers the focused element: when focus lands under it, it minimises (WCAG 2.2 Focus Not Obscured).
	 * On a phone an open chat is a full-height sheet.
	 * On a wide window (`docked`) it is a column at the right of the page instead: nothing lies under it, its left edge
	 * resizes it, and minimising it leaves the chat button in the bottom bar as everywhere else.
	 */
	import { untrack } from "svelte";
	import { afterNavigate } from "$app/navigation";
	import { formatKeys, hotkeys } from "#lib/hotkeys.svelte.ts";
	import { Icon, IconButton, Sheet } from "@yard/shared/ui";
	import { CHAT_DOCK, CHAT_PANEL, chatDockWidth, chatWidth, type WorkspaceLayout } from "#lib/state/layout.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { ChatPin } from "./chat-pin.ts";
	import ChatSidebar from "./ChatSidebar.svelte";

	interface Props {
		session: WorkspaceSession;
		layout: WorkspaceLayout;
		/** The frame it is docked in (the content and the bottom bar): its size bounds the panel. */
		bounds: { width: number; height: number };
		/** The frame element, to find the toolbar row an expanded panel starts under. */
		frame?: HTMLElement;
		/** A column beside the page (a wide window) instead of a panel over it; `bounds.width` is then the row it shares with the page. */
		docked?: boolean;
		/** What the chat's context line says after "Context: " (`chatPlaceLabel`). */
		place?: string;
		/** The page has its chat as part of it (`PageWithChat`): docked it is a fixed column that cannot be put away, else a sheet. */
		pin?: ChatPin | null;
	}

	let { session, layout, bounds, frame, docked = false, place, pin = null }: Props = $props();
	/**
	 * The page's "Context N" tab. Read through this, never `pin.context`: a page drops its context (or its pin) while the
	 * tab's markup can still update once before its `{#if}` removes it, and a bare read crashed the project page.
	 */
	const pinContext = $derived(pin?.context ?? null);
	/** The pinned column's tab: the chat, or the page's context list. */
	const pinTab = $derived(pinContext ? session.chatPinTab : "chat");
	$effect(() => {
		if (!pinContext && session.chatPinTab !== "chat") session.chatPinTab = "chat";
	});
	// A page with its chat as a sheet (below the docking width) opens on the page, not under the sheet: the chat button brings it up.
	const sheetPinned = $derived(!!pin && !docked && !viewport.phone);
	$effect(() => {
		if (sheetPinned) untrack(() => layout.chat !== "minimised" && layout.setChat("minimised"));
	});

	const KEYS = "Mod+Shift+J";
	const shortcut = formatKeys(KEYS);
	const minimised = $derived(layout.chat === "minimised");
	const expanded = $derived(layout.chat === "expanded");
	let windowEl = $state<HTMLElement | null>(null);

	/** Collapses the docked column to its rail and opens it again, as ⌘B does the left sidebar. */
	const COLLAPSE_KEYS = "Mod+Shift+B";
	const collapseShortcut = formatKeys(COLLAPSE_KEYS);
	/** The docked column can collapse: a wide window, the chat open, not a page's own column. */
	const collapsible = $derived(docked && !pin && !minimised && !viewport.phone);

	$effect(() =>
		hotkeys.register([
			{ keys: KEYS, label: "Minimise or open the chat", group: "Workspace", whileTyping: true, run: () => layout.toggleChat() },
			{ keys: COLLAPSE_KEYS, label: "Collapse or show the chat column", group: "Workspace", when: () => collapsible, run: () => layout.toggleChatCollapsed() },
		]),
	);

	const margin = CHAT_PANEL.margin;
	const width = $derived(docked ? chatDockWidth(bounds.width, layout.chatSize) : chatWidth(layout.chat, bounds.width, layout.chatSize));

	/** Where the toolbar row of the page ends, from the top of the frame: an expanded panel starts just under it. */
	let rowBottom = $state(48);
	function measure() {
		const row = frame?.querySelector<HTMLElement>("[data-view-row]");
		if (!frame || !row) return;
		rowBottom = Math.max(0, row.getBoundingClientRect().bottom - frame.getBoundingClientRect().top);
	}
	afterNavigate(() => requestAnimationFrame(measure));
	$effect(() => {
		void bounds.width;
		void bounds.height;
		void layout.chat;
		measure();
	});
	const top = $derived(Math.min(rowBottom + margin, Math.max(0, bounds.height - 120)));
	/** The tallest an open panel gets: the frame, less a margin above it (or what there is, in a very low frame). */
	const maxHeight = $derived(Math.max(120, bounds.height - margin));
	const height = $derived(expanded ? bounds.height - top : Math.min(Math.max(CHAT_PANEL.min.height, layout.chatSize.height ?? CHAT_PANEL.open.height), maxHeight));

	// ── Resizing: the panel stays anchored bottom-right, so dragging left or up makes it larger ──
	type Handle = "left" | "top" | "corner";
	const NUDGE = 16;
	const maxWidth = $derived(docked ? chatDockWidth(bounds.width, { dockWidth: CHAT_DOCK.max }) : Math.max(0, bounds.width - 2 * margin));
	/** An expanded panel is never narrower than the open one. */
	const minWidth = $derived(docked ? CHAT_DOCK.min : Math.min(maxWidth, expanded ? chatWidth("open", bounds.width, layout.chatSize) : CHAT_PANEL.min.width));
	const minHeight = $derived(Math.min(CHAT_PANEL.min.height, maxHeight));
	const handles = $derived<Handle[]>(expanded ? ["left"] : ["left", "top", "corner"]);
	let dragging = $state<Handle | null>(null);
	/** Where the pointer went down, and the size drawn then. */
	let origin = { x: 0, y: 0, width: 0, height: 0 };

	/** Asks for a size, no larger than the frame allows now; the layout keeps it above the minimum. */
	function ask(handle: Handle, wantedWidth: number, wantedHeight: number) {
		if (handle !== "top") layout.resizeChat(docked ? "dockWidth" : expanded ? "expandedWidth" : "width", Math.max(minWidth, Math.min(wantedWidth, maxWidth)));
		if (handle !== "left" && !expanded && !docked) layout.resizeChat("height", Math.min(wantedHeight, maxHeight));
	}

	function down(event: PointerEvent, handle: Handle) {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		origin = { x: event.clientX, y: event.clientY, width, height };
		dragging = handle;
	}

	function move(event: PointerEvent) {
		if (dragging) ask(dragging, origin.width - (event.clientX - origin.x), origin.height - (event.clientY - origin.y));
	}

	function up() {
		if (!dragging) return;
		dragging = null;
		layout.endChatResize();
	}

	/** Arrows move the edge the way they point: left and up make the panel larger. Home gives the default size back. */
	function keydown(event: KeyboardEvent, handle: Handle) {
		if (event.key === "Home") {
			event.preventDefault();
			return layout.resetChatSize();
		}
		const wider = handle === "top" ? 0 : event.key === "ArrowLeft" ? NUDGE : event.key === "ArrowRight" ? -NUDGE : 0;
		const taller = handle === "left" ? 0 : event.key === "ArrowUp" ? NUDGE : event.key === "ArrowDown" ? -NUDGE : 0;
		if (!wider && !taller) return;
		event.preventDefault();
		ask(wider && taller ? "corner" : wider ? "left" : "top", width + wider, height + taller);
		layout.endChatResize();
	}

	// Focus Not Obscured: something outside the panel took focus and lies under it, so the panel gets out of the way.
	$effect(() => {
		const onFocus = (event: FocusEvent) => {
			const target = event.target as HTMLElement | null;
			if (viewport.phone || docked || !windowEl || !target || windowEl.contains(target) || layout.chat === "minimised" || !(target instanceof HTMLElement)) return;
			// The bottom bar's board tabs sit beside the panel, never under it.
			if (target.closest("[data-canvas-dock]")) return;
			const a = target.getBoundingClientRect();
			const b = windowEl.getBoundingClientRect();
			// Entirely under the panel (what WCAG 2.2 Focus Not Obscured forbids); a large element only partly behind it is still seen.
			const covered = a.width > 0 && a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
			// Only when the panel is what lies on top there: a menu or dialog opened from the chat floats above it.
			const onTop = covered ? document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2) : null;
			if (onTop && windowEl.contains(onTop)) layout.setChat("minimised");
		};
		document.addEventListener("focusin", onFocus);
		return () => document.removeEventListener("focusin", onFocus);
	});
</script>

{#snippet edge()}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			role="separator"
			aria-orientation="vertical"
			aria-label="Resize chat width"
			aria-valuenow={Math.round(width)}
			aria-valuemin={Math.round(minWidth)}
			aria-valuemax={Math.round(maxWidth)}
			tabindex="0"
			title="Drag to resize, double-click to reset"
			class={["absolute inset-y-0 left-0 z-10 w-[5px] cursor-ew-resize touch-none select-none transition-colors duration-150 hover:bg-accent-subtle focus-visible:bg-accent-subtle focus-visible:-outline-offset-2", dragging === "left" && "bg-accent-subtle"]}
			data-chat-resize="left"
			onpointerdown={(event) => down(event, "left")}
			onpointermove={move}
			onpointerup={up}
			onpointercancel={up}
			onlostpointercapture={up}
			ondblclick={() => layout.resetChatSize()}
			onkeydown={(event) => keydown(event, "left")}
		></div>
{/snippet}

{#snippet pinTabs(closable = false)}
	{#if pinContext}
		<div class="flex h-10 flex-none items-stretch gap-1 border-b border-line px-2" role="tablist" aria-label="Chat and context" data-chat-pin-tabs>
			{#each [{ id: "chat" as const, label: "Chat" }, { id: "context" as const, label: `Context ${pinContext?.count ?? 0}` }] as tab (tab.id)}
				<button type="button" role="tab" aria-selected={pinTab === tab.id} class={["relative flex items-center border-none bg-transparent px-3 text-body", pinTab === tab.id ? "font-semibold text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent-text" : "text-fg-muted hover:text-fg"]} data-chat-pin-tab={tab.id} onclick={() => (session.chatPinTab = tab.id)}>{tab.label}</button>
			{/each}
			<!-- A sheet's close button is in the chat's head: on the Context tab, where that is hidden, it is here. -->
			{#if closable && pinTab === "context"}<span class="flex-1"></span><span class="flex items-center"><IconButton label="Close" size={44} onclick={() => layout.setChat("minimised")}><Icon name="close" size={20} /></IconButton></span>{/if}
		</div>
	{/if}
{/snippet}

{#if viewport.phone || (pin && !docked)}
	{#if minimised}
		<!-- The chat button is in the bottom bar; this keeps the chat loaded and following its agent behind it. -->
		<ChatSidebar {session} {shortcut} headless onminimise={() => layout.setChat("minimised")} />
	{:else}
		{@const agentName = session.chatScope ? "Project agent" : session.chatCanvasId ? "Canvas agent" : "Workspace agent"}
		<Sheet title={agentName} bare data={{ "data-chat-sheet": "", "data-chat-window": "open" }} onclose={() => layout.setChat("minimised")}>
			{@render pinTabs(true)}
			<div class={["flex min-h-0 flex-1 flex-col", pinTab === "context" && "hidden"]}><ChatSidebar {session} {shortcut} {place} {pin} sheet onminimise={() => layout.setChat("minimised")} /></div>
			{#if pinContext && pinTab === "context"}<div class="min-h-0 flex-1 overflow-y-auto" data-chat-pin-context>{@render pinContext?.body()}</div>{/if}
		</Sheet>
	{/if}
{:else if docked && pin}
	<!-- Part of the page: a column that is always there. Its left edge resizes it. -->
	<aside bind:this={windowEl} aria-label="Chat" class="relative flex min-h-0 flex-none flex-col border-l border-line bg-surface" style="width:{width}px" data-chat-window="open" data-chat-docked data-chat-pinned>
		{@render pinTabs()}
		<div class={["flex min-h-0 flex-1 flex-col", pinTab === "context" && "hidden"]}><ChatSidebar {session} {shortcut} {place} {pin} fixed onminimise={() => {}} /></div>
		{#if pinContext && pinTab === "context"}<div class="min-h-0 flex-1 overflow-y-auto" data-chat-pin-context>{@render pinContext?.body()}</div>{/if}
		{@render edge()}
	</aside>
{:else if minimised}
	<!-- Only the chat button, in the bottom bar. The chat keeps loading and following its agent behind it. -->
	<ChatSidebar {session} {shortcut} headless onminimise={() => layout.setChat("minimised")} />
{:else if docked && layout.chatCollapsed}
	<!-- Collapsed, as the left sidebar collapses: a rail of the chats, each with what its agent is doing. -->
	<aside bind:this={windowEl} aria-label="Chat" class="relative flex min-h-0 flex-none flex-col border-l border-line bg-surface" data-chat-window="collapsed" data-chat-docked>
		<ChatSidebar {session} {shortcut} {place} collapsed {collapseShortcut} oncollapse={(collapsed) => layout.setChatCollapsed(collapsed)} onminimise={() => layout.setChat("minimised")} />
	</aside>
{:else if docked}
	<!-- A column of the page's row: the page ends where it starts, so nothing is ever under it. -->
	<aside bind:this={windowEl} aria-label="Chat" class="relative flex min-h-0 flex-none flex-col border-l border-line bg-surface" style="width:{width}px" data-chat-window="open" data-chat-docked>
		<ChatSidebar {session} {shortcut} {place} {collapseShortcut} oncollapse={(collapsed) => layout.setChatCollapsed(collapsed)} onminimise={() => layout.setChat("minimised")} />
		{@render edge()}
	</aside>
{:else}
	<section
		bind:this={windowEl}
		aria-label="Chat"
		class="absolute bottom-0 z-30 flex flex-col overflow-hidden rounded-t-panel border border-b-0 border-line bg-surface shadow-overlay"
		style="right:{margin}px;width:{width}px;height:{height}px"
		data-chat-window={expanded ? "expanded" : "open"}
		data-chat-expanded={expanded || undefined}
	>
		<ChatSidebar {session} {shortcut} {place} {expanded} onminimise={() => layout.setChat("minimised")} ontogglefull={() => layout.toggleChatExpanded()} />
		<!-- The resize handles lie on the panel's border, a few pixels thick, clear of the head's buttons; last in the tab order. -->
		{#each handles as handle (handle)}
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<div
				role="separator"
				aria-orientation={handle === "left" ? "vertical" : handle === "top" ? "horizontal" : undefined}
				aria-label={handle === "left" ? "Resize chat width" : handle === "top" ? "Resize chat height" : "Resize chat"}
				aria-valuenow={Math.round(handle === "top" ? height : width)}
				aria-valuemin={Math.round(handle === "top" ? minHeight : minWidth)}
				aria-valuemax={Math.round(handle === "top" ? maxHeight : maxWidth)}
				aria-valuetext={handle === "corner" ? `${Math.round(width)} by ${Math.round(height)} pixels` : undefined}
				tabindex="0"
				title="Drag to resize, double-click to reset"
				class={[
					"absolute z-10 touch-none select-none transition-colors duration-150 hover:bg-accent-subtle focus-visible:bg-accent-subtle focus-visible:-outline-offset-2",
					handle === "left" && "bottom-0 left-0 top-3 w-[5px] cursor-ew-resize",
					handle === "top" && "left-3 right-0 top-0 h-[5px] cursor-ns-resize",
					handle === "corner" && "left-0 top-0 size-4 cursor-nwse-resize",
					handle === "left" && expanded && "!top-0",
					dragging === handle && "bg-accent-subtle",
				]}
				data-chat-resize={handle}
				onpointerdown={(event) => down(event, handle)}
				onpointermove={move}
				onpointerup={up}
				onpointercancel={up}
				onlostpointercapture={up}
				ondblclick={() => layout.resetChatSize()}
				onkeydown={(event) => keydown(event, handle)}
			></div>
		{/each}
	</section>
{/if}
