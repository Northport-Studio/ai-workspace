<script lang="ts">
	/*
	 * The chat as a floating window over the view: open by default at the bottom right, moved by its head, resized from
	 * its top-left corner, minimised to a small bar (⇧⌘J) that still shows what the agent does and takes a message.
	 * It never covers the focused element: when focus lands under it, it minimises (WCAG 2.2 Focus Not Obscured).
	 */
	import { untrack } from "svelte";
	import { formatKeys, hotkeys } from "#lib/hotkeys.svelte.ts";
	import { CHAT_MIN, type WorkspaceLayout } from "#lib/state/layout.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import ChatSidebar from "./ChatSidebar.svelte";

	interface Props {
		session: WorkspaceSession;
		layout: WorkspaceLayout;
		/** The view it floats over: its size bounds the window. */
		bounds: { width: number; height: number };
		/** How tall the window is now: on a narrow view the board lifts its selection bar above it. */
		height?: number;
	}

	let { session, layout, bounds, height: shown = $bindable(0) }: Props = $props();

	const KEYS = "Mod+Shift+J";
	const shortcut = formatKeys(KEYS);
	const minimised = $derived(layout.chat === "minimised");
	let windowEl = $state<HTMLElement | null>(null);

	$effect(() =>
		hotkeys.register([{ keys: KEYS, label: "Minimise or open the chat", group: "Workspace", whileTyping: true, run: () => layout.toggleChat() }]),
	);

	// The window stays inside the view when the window or the view gets smaller.
	$effect(() => {
		const size = { width: bounds.width, height: bounds.height };
		if (size.width > 0 && size.height > 0) untrack(() => layout.setChatRect(layout.chatRect, size));
	});

	const rect = $derived(layout.chatRect);
	const width = $derived(Math.min(rect.width, Math.max(CHAT_MIN.width, bounds.width - 16)));
	const height = $derived(Math.min(rect.height, Math.max(CHAT_MIN.height, bounds.height - rect.bottom - 8)));

	/** Moves the window with the pointer, from where the head was pressed. */
	function move(event: PointerEvent) {
		if (event.button !== 0) return;
		event.preventDefault();
		const start = { x: event.clientX, y: event.clientY, right: rect.right, bottom: rect.bottom };
		const onMove = (e: PointerEvent) => layout.setChatRect({ ...layout.chatRect, right: start.right - (e.clientX - start.x), bottom: start.bottom - (e.clientY - start.y) }, bounds);
		const onUp = () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			layout.saveChatRect();
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
	}

	/** Resizes from the top-left corner: the bottom-right corner stays where it is. */
	function resize(event: PointerEvent) {
		if (event.button !== 0) return;
		event.preventDefault();
		const start = { x: event.clientX, y: event.clientY, width: rect.width, height: rect.height };
		const onMove = (e: PointerEvent) => layout.setChatRect({ ...layout.chatRect, width: start.width - (e.clientX - start.x), height: start.height - (e.clientY - start.y) }, bounds);
		const onUp = () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			layout.saveChatRect();
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
	}

	/** Keyboard resizing for the corner handle: arrows grow or shrink the window by 20px. */
	function resizeKey(event: KeyboardEvent) {
		const step = { ArrowLeft: [20, 0], ArrowRight: [-20, 0], ArrowUp: [0, 20], ArrowDown: [0, -20] }[event.key];
		if (!step) return;
		event.preventDefault();
		layout.setChatRect({ ...layout.chatRect, width: layout.chatRect.width + step[0]!, height: layout.chatRect.height + step[1]! }, bounds);
		layout.saveChatRect();
	}

	// Focus Not Obscured: something outside the window took focus and lies under it, so the window gets out of the way.
	$effect(() => {
		const onFocus = (event: FocusEvent) => {
			const target = event.target as HTMLElement | null;
			if (!windowEl || !target || windowEl.contains(target) || layout.chat !== "open" || !(target instanceof HTMLElement)) return;
			const a = target.getBoundingClientRect();
			const b = windowEl.getBoundingClientRect();
			// Entirely under the window (what WCAG 2.2 Focus Not Obscured forbids); a large element only partly behind it is still seen.
			const covered = a.width > 0 && a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
			// Only when the window is what lies on top there: a menu or dialog opened from the chat floats above it.
			const top = covered ? document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2) : null;
			if (top && windowEl.contains(top)) layout.setChat("minimised");
		};
		document.addEventListener("focusin", onFocus);
		return () => document.removeEventListener("focusin", onFocus);
	});
</script>

<section
	bind:this={windowEl}
	bind:clientHeight={shown}
	aria-label="Chat"
	class="absolute z-30 flex flex-col overflow-hidden rounded-panel border border-line bg-surface shadow-overlay"
	style="right:{rect.right}px;bottom:{rect.bottom}px;width:{width}px;{minimised ? '' : `height:${height}px`}"
	data-chat-window={minimised ? "minimised" : "open"}
>
	{#if !minimised}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			role="slider"
			tabindex="0"
			aria-label="Resize the chat"
			aria-valuenow={Math.round(width)}
			aria-valuetext="{Math.round(width)} by {Math.round(height)} pixels"
			class="absolute left-0 top-0 z-10 size-4 cursor-nwse-resize"
			onpointerdown={resize}
			onkeydown={resizeKey}
		></div>
	{/if}
	<ChatSidebar {session} {shortcut} {minimised} onminimise={() => layout.setChat("minimised")} onexpand={() => layout.setChat("open")} ondragstart={move} />
</section>
