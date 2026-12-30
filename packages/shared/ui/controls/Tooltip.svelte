<script lang="ts">
	import { onDestroy, type Snippet } from "svelte";
	import { portal, type Placement } from "../anchor.ts";
	import { floating } from "./floating.ts";

	interface Props {
		text: string;
		/** The keys that do the same ("⌘K"), drawn muted after the text (Pane's `.p-shortcut`). */
		shortcut?: string;
		placement?: Placement;
		/** Longer text wraps (Pane's `.p-tooltip.wrap`) instead of staying on one line. */
		wrap?: boolean;
		/** The trigger: a button, icon button or any focusable element. */
		children: Snippet;
	}

	let { text, shortcut, placement = "top", wrap = false, children }: Props = $props();

	const uid = $props.id();
	const DELAY = 400;
	// ui-state: the trigger's wrapper, the tip is placed against it.
	let host = $state<HTMLSpanElement | null>(null);
	// ui-state: whether the tip shows (after a hover delay, or at once on keyboard focus).
	let shown = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	function show(delay: number) {
		clearTimeout(timer);
		timer = setTimeout(() => (shown = true), delay);
	}

	function hide() {
		clearTimeout(timer);
		shown = false;
	}

	onDestroy(() => clearTimeout(timer));
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && shown && hide()} />

<span
	bind:this={host}
	role="presentation"
	style:display="inline-flex"
	aria-describedby={shown ? uid : undefined}
	onpointerenter={() => show(DELAY)}
	onpointerleave={hide}
	onpointerdown={hide}
	onfocusin={(e) => (e.target as HTMLElement).matches(":focus-visible") && show(0)}
	onfocusout={hide}
>
	{@render children()}
</span>

{#if shown && text}
	<span use:portal use:floating={{ anchor: host, placement, gap: 6 }} id={uid} role="tooltip" class={["p-tooltip", wrap && "wrap"]}>
		{text}{#if shortcut}<span class="p-shortcut">{shortcut}</span>{/if}
	</span>
{/if}
