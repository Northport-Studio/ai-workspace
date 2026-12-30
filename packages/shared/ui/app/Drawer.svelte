<script lang="ts">
	/*
	 * A panel that slides in from the left over a scrim, for navigation on a phone (the projects). It is part of the
	 * stone frame, like the sidebar it stands in for.
	 * It closes on the scrim, Escape and a swipe to the left; the focus stays inside it while it is open
	 * and goes back to where it was (the button that opened it) when it closes.
	 */
	import { onMount, type Snippet } from "svelte";
	import { portal } from "../anchor.ts";
	import { dialogZ, focusables, isTopmost, onDialogsChange, registerDialog, trapTab } from "../dialog-stack.ts";

	interface Props {
		/** Accessible name of the drawer. */
		label: string;
		onclose: () => void;
		children: Snippet;
		/** `data-*` attributes for the drawer, for tests. */
		data?: Record<string, string>;
	}

	let { label, onclose, children, data = {} }: Props = $props();

	let panel = $state<HTMLDivElement>();
	let z = $state(50);
	/** How far a swipe to the left has pulled the drawer (px, ≤ 0). */
	let pull = $state(0);
	// Every part of it says `pan-y` again (a scrolling list resets it): across is ours, a swipe to close; along is the list scrolling.
	let swipe: { id: number; x: number; y: number; horizontal: boolean | null } | null = null;

	onMount(() => {
		const entry = registerDialog();
		z = dialogZ(entry.id);
		const unsubscribe = onDialogsChange(() => (z = dialogZ(entry.id)));
		const previous = document.activeElement as HTMLElement | null;
		queueMicrotask(() => (panel ? (focusables(panel)[0] ?? panel).focus() : undefined));
		const onKey = (event: KeyboardEvent) => {
			if (!isTopmost(entry.id) || !panel) return;
			if (event.key === "Escape") {
				event.stopPropagation();
				onclose();
			} else trapTab(event, panel);
		};
		document.addEventListener("keydown", onKey, true);
		return () => {
			document.removeEventListener("keydown", onKey, true);
			unsubscribe();
			entry.release();
			previous?.focus?.();
		};
	});

	function down(event: PointerEvent) {
		if (event.pointerType === "mouse") return;
		swipe = { id: event.pointerId, x: event.clientX, y: event.clientY, horizontal: null };
	}

	function move(event: PointerEvent) {
		if (!swipe || event.pointerId !== swipe.id) return;
		const dx = event.clientX - swipe.x;
		const dy = event.clientY - swipe.y;
		// The first few pixels decide: across is a swipe, along is the list scrolling.
		if (swipe.horizontal === null && Math.abs(dx) + Math.abs(dy) > 8) swipe.horizontal = Math.abs(dx) > Math.abs(dy);
		if (swipe.horizontal) pull = Math.min(0, dx);
	}

	function up(event: PointerEvent) {
		if (!swipe || event.pointerId !== swipe.id) return;
		const width = panel?.offsetWidth ?? 300;
		const far = pull < -Math.min(80, width / 3);
		swipe = null;
		pull = 0;
		if (far) onclose();
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div use:portal={true} class="fixed inset-0 bg-scrim" style="z-index:{z}" data-drawer-scrim onclick={onclose}>
	<div
		bind:this={panel}
		role="dialog"
		aria-modal="true"
		aria-label={label}
		tabindex="-1"
		class={["frame-stone absolute bottom-0 left-0 top-0 flex w-[min(320px,85vw)] flex-col overflow-hidden bg-(--panel) pb-[var(--safe-bottom)] pl-[var(--safe-left)] pt-[var(--safe-top)] text-fg shadow-overlay outline-none touch-pan-y [&_*]:touch-pan-y", pull === 0 && "transition-transform duration-150"]}
		style="transform:translateX({pull}px)"
		data-drawer
		data-tap-region={label}
		{...data}
		onclick={(event) => event.stopPropagation()}
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
	>
		{@render children()}
	</div>
</div>
