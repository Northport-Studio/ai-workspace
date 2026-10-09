<script lang="ts">
	/*
	 * The chat, docked on the bottom bar like a messenger's chats: minimised it is only its tab in the bar
	 * (`CanvasDock`); open it is a 340px panel standing on the bar's bottom edge at the right, 480px tall (or the room
	 * there is), its head in place of its tab; expanded it is 560px wide, from just under the toolbar row to the
	 * bottom edge. It is never moved or resized by hand. ⇧⌘J minimises and opens it.
	 * It never covers the focused element: when focus lands under it, it minimises (WCAG 2.2 Focus Not Obscured).
	 * On a phone an open chat is a full-height sheet.
	 */
	import { afterNavigate } from "$app/navigation";
	import { formatKeys, hotkeys } from "#lib/hotkeys.svelte.ts";
	import { Sheet } from "@yard/shared/ui";
	import { CHAT_PANEL, type WorkspaceLayout } from "#lib/state/layout.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import ChatSidebar from "./ChatSidebar.svelte";

	interface Props {
		session: WorkspaceSession;
		layout: WorkspaceLayout;
		/** The frame it is docked in (the content and the bottom bar): its size bounds the panel. */
		bounds: { width: number; height: number };
		/** The frame element, to find the toolbar row an expanded panel starts under. */
		frame?: HTMLElement;
	}

	let { session, layout, bounds, frame }: Props = $props();

	const KEYS = "Mod+Shift+J";
	const shortcut = formatKeys(KEYS);
	const minimised = $derived(layout.chat === "minimised");
	const expanded = $derived(layout.chat === "expanded");
	let windowEl = $state<HTMLElement | null>(null);

	$effect(() =>
		hotkeys.register([{ keys: KEYS, label: "Minimise or open the chat", group: "Workspace", whileTyping: true, run: () => layout.toggleChat() }]),
	);

	const margin = CHAT_PANEL.margin;
	const width = $derived(Math.max(0, Math.min(expanded ? CHAT_PANEL.expanded.width : CHAT_PANEL.open.width, bounds.width - 2 * margin)));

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
	const height = $derived(expanded ? bounds.height - top : Math.min(CHAT_PANEL.open.height, Math.max(120, bounds.height - margin)));

	// Focus Not Obscured: something outside the panel took focus and lies under it, so the panel gets out of the way.
	$effect(() => {
		const onFocus = (event: FocusEvent) => {
			const target = event.target as HTMLElement | null;
			if (viewport.phone || !windowEl || !target || windowEl.contains(target) || layout.chat === "minimised" || !(target instanceof HTMLElement)) return;
			// The bottom bar's own tabs sit beside the panel, never under it.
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

{#if viewport.phone}
	{#if minimised}
		<!-- Its tab is in the bottom bar; this keeps the chat loaded and following its agent behind it. -->
		<ChatSidebar {session} {shortcut} headless onminimise={() => layout.setChat("minimised")} />
	{:else}
		{@const agentName = session.chatScope ? "Project agent" : "Workspace agent"}
		<Sheet title={agentName} bare data={{ "data-chat-sheet": "", "data-chat-window": "open" }} onclose={() => layout.setChat("minimised")}>
			<ChatSidebar {session} {shortcut} sheet onminimise={() => layout.setChat("minimised")} />
		</Sheet>
	{/if}
{:else if minimised}
	<!-- Only its tab, in the bottom bar. The chat keeps loading and following its agent behind it. -->
	<ChatSidebar {session} {shortcut} headless onminimise={() => layout.setChat("minimised")} />
{:else}
	<section
		bind:this={windowEl}
		aria-label="Chat"
		class="absolute bottom-0 z-30 flex flex-col overflow-hidden rounded-t-panel border border-b-0 border-line bg-surface shadow-overlay"
		style="right:{margin}px;width:{width}px;height:{height}px"
		data-chat-window={expanded ? "expanded" : "open"}
		data-chat-expanded={expanded || undefined}
	>
		<ChatSidebar {session} {shortcut} {expanded} onminimise={() => layout.setChat("minimised")} ontogglefull={() => layout.toggleChatExpanded()} />
	</section>
{/if}
