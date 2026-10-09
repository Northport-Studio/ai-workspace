<script lang="ts">
	/*
	 * The chat as a floating window over the view: open by default at the bottom right, moved by its head, resized from
	 * its top edge, its left edge and its top-left corner (by pointer or arrow keys), expanded to the full height of the
	 * view (its width kept) and minimised to a small bar (⇧⌘J) that still shows what the agent does and takes a message.
	 * It never covers the focused element: when focus lands under it, it minimises (WCAG 2.2 Focus Not Obscured).
	 * On a phone it is a 48px bar across the bottom, above the footer, that opens the chat as a full-screen sheet.
	 */
	import { untrack } from "svelte";
	import { formatKeys, hotkeys } from "#lib/hotkeys.svelte.ts";
	import { Icon, Sheet, Status } from "@yard/shared/ui";
	import { CHAT_MIN, type WorkspaceLayout } from "#lib/state/layout.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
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
	const expanded = $derived(layout.chat === "expanded");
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
	/** Expanded, it reaches from 8px under the top of the view down to its usual bottom. */
	const room = $derived(Math.max(CHAT_MIN.height, bounds.height - rect.bottom - 8));
	const height = $derived(expanded ? room : Math.min(rect.height, room));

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

	type Edge = "top" | "left" | "corner";

	/** Resizes from the top edge, the left edge or the top-left corner: the bottom-right corner stays where it is. */
	function resize(edge: Edge, event: PointerEvent) {
		if (event.button !== 0) return;
		event.preventDefault();
		// Dragging the height of an expanded window gives it that height: it is a plain window again.
		if (expanded && edge !== "left") layout.setChat("open");
		const start = { x: event.clientX, y: event.clientY, width: width, height: height };
		const onMove = (e: PointerEvent) =>
			layout.setChatRect(
				{
					...layout.chatRect,
					width: edge === "top" ? start.width : start.width - (e.clientX - start.x),
					height: edge === "left" ? layout.chatRect.height : start.height - (e.clientY - start.y),
				},
				bounds,
			);
		const onUp = () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			layout.saveChatRect();
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
	}

	/** Keyboard resizing for the handles: the arrows across the edge grow or shrink the window by 20px. */
	function resizeKey(edge: Edge, event: KeyboardEvent) {
		const steps: Record<string, [number, number]> = { ArrowLeft: [20, 0], ArrowRight: [-20, 0], ArrowUp: [0, 20], ArrowDown: [0, -20] };
		const step = steps[event.key];
		if (!step || (edge === "top" && step[1] === 0) || (edge === "left" && step[0] === 0)) return;
		event.preventDefault();
		if (expanded && step[1] !== 0) layout.setChat("open");
		layout.setChatRect({ ...layout.chatRect, width: width + step[0], height: (step[1] !== 0 ? height : layout.chatRect.height) + step[1] }, bounds);
		layout.saveChatRect();
	}

	// Focus Not Obscured: something outside the window took focus and lies under it, so the window gets out of the way.
	$effect(() => {
		const onFocus = (event: FocusEvent) => {
			const target = event.target as HTMLElement | null;
			if (viewport.phone || !windowEl || !target || windowEl.contains(target) || layout.chat === "minimised" || !(target instanceof HTMLElement)) return;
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

{#if viewport.phone}
	{@const chat = session.chat}
	{@const agentName = session.chatScope ? "Project agent" : "Workspace agent"}
	{@const asking = !!chat?.openQuestions}
	{#if minimised}
		<!-- One full-width bar of 48px; the frame puts it right above the footer. Open, the sheet covers the screen instead. -->
		<section bind:clientHeight={shown} aria-label="Chat" class="flex h-12 flex-none border-t border-line bg-surface" data-chat-window="minimised" data-chat-bar-phone data-tap-region="chat bar">
			<div class="flex min-w-0 flex-1" data-chat-bar data-chat-status={chat?.status}>
				<button type="button" class="flex min-w-0 flex-1 items-center gap-2 border-none bg-transparent px-4 text-left text-body text-fg hover:bg-surface-hover" aria-haspopup="dialog" aria-label="Open chat: {agentName} {!chat ? '' : asking ? 'is waiting for your answer' : chat.running ? 'is working' : 'is ready'}" onclick={() => layout.setChat("open")}>
					{#if asking}<Status variant="icon" tone="warn" label="Needs input" />{:else if chat?.running}<Status variant="icon" tone="info" label="Working" />{:else}<Icon name="chat" size={16} class="flex-none text-fg-muted" />{/if}
					<span class="min-w-0 flex-1 truncate"><b class="font-bold">{agentName}</b> <span class="text-fg-muted">{!chat ? "" : asking ? "is waiting for your answer" : chat.running ? "is working" : "is ready"}</span></span>
					{#if asking}<span class="flex-none rounded-control bg-warn-bg px-2 text-small font-medium text-warn-text" data-chat-question-badge>Question</span>{/if}
					<Icon name="chevron-up" size={16} class="flex-none text-fg-muted" />
				</button>
			</div>
		</section>
		<ChatSidebar {session} {shortcut} headless onminimise={() => layout.setChat("minimised")} onexpand={() => layout.setChat("open")} />
	{:else}
		<Sheet title={agentName} bare data={{ "data-chat-sheet": "", "data-chat-window": "open" }} onclose={() => layout.setChat("minimised")}>
			<ChatSidebar {session} {shortcut} sheet onminimise={() => layout.setChat("minimised")} onexpand={() => layout.setChat("open")} />
		</Sheet>
	{/if}
{:else}
<section
	bind:this={windowEl}
	bind:clientHeight={shown}
	aria-label="Chat"
	class="absolute z-30 flex flex-col overflow-hidden rounded-panel border border-line bg-surface shadow-overlay"
	style="right:{rect.right}px;bottom:{rect.bottom}px;width:{width}px;{minimised ? '' : `height:${height}px`}"
	data-chat-window={minimised ? "minimised" : "open"}
	data-chat-expanded={expanded || undefined}
>
	{#if !minimised}
		<!-- Drag handles on the top and left edges (a visible grip in the middle of each) and the top-left corner. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			role="slider"
			tabindex="0"
			aria-label="Resize the chat's height"
			aria-orientation="vertical"
			aria-valuemin={CHAT_MIN.height}
			aria-valuemax={Math.round(room)}
			aria-valuenow={Math.round(height)}
			aria-valuetext="{Math.round(height)} pixels high"
			class="group absolute inset-x-4 top-0 z-10 flex h-2 cursor-ns-resize touch-none justify-center focus-visible:-outline-offset-2"
			data-chat-resize="top"
			onpointerdown={(event) => resize("top", event)}
			onkeydown={(event) => resizeKey("top", event)}
		><span class="mt-0.5 h-1 w-10 rounded-full bg-line-strong transition-colors duration-150 group-hover:bg-fg-muted" aria-hidden="true"></span></div>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			role="slider"
			tabindex="0"
			aria-label="Resize the chat's width"
			aria-orientation="horizontal"
			aria-valuemin={CHAT_MIN.width}
			aria-valuemax={Math.round(Math.max(CHAT_MIN.width, bounds.width - 16))}
			aria-valuenow={Math.round(width)}
			aria-valuetext="{Math.round(width)} pixels wide"
			class="group absolute inset-y-4 left-0 z-10 flex w-2 cursor-ew-resize touch-none items-center focus-visible:-outline-offset-2"
			data-chat-resize="left"
			onpointerdown={(event) => resize("left", event)}
			onkeydown={(event) => resizeKey("left", event)}
		><span class="ml-0.5 h-10 w-1 rounded-full bg-line-strong transition-colors duration-150 group-hover:bg-fg-muted" aria-hidden="true"></span></div>
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			role="slider"
			tabindex="0"
			aria-label="Resize the chat"
			aria-valuenow={Math.round(width)}
			aria-valuetext="{Math.round(width)} by {Math.round(height)} pixels"
			class="absolute left-0 top-0 z-10 size-4 cursor-nwse-resize touch-none pointer-coarse:size-6 focus-visible:-outline-offset-2"
			data-chat-resize="corner"
			onpointerdown={(event) => resize("corner", event)}
			onkeydown={(event) => resizeKey("corner", event)}
		></div>
	{/if}
	<ChatSidebar {session} {shortcut} {minimised} {expanded} onminimise={() => layout.setChat("minimised")} onexpand={() => layout.setChat("open")} ontogglefull={() => layout.toggleChatExpanded()} ondragstart={move} />
</section>
{/if}
