<script lang="ts">
	/**
	 * What is left of a list row that was removed (deleted, archived, marked into a state the list hides): one line in
	 * its place, `"Plan" deleted`, with Undo and a thin bar that empties while Undo is offered. Whoever offers the Undo
	 * owns the time (it ends the row by taking it out of the list); the row only says when the pointer or the focus is on
	 * it (`onhold`), so the time stands still meanwhile, and stops its bar. It collapses when it leaves, at once when
	 * motion is reduced, and its bar does not move then (base.css stops CSS animations).
	 */
	import { onMount } from "svelte";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import { collapse } from "../motion.ts";

	interface Props {
		/** What happened, with the item's name: `"Plan" deleted`. */
		text: string;
		/** Trash for a delete, archive for an archive, check for a mark. */
		icon?: IconName;
		/** How long Undo is offered: the bar empties over it. */
		ms: number;
		/** Undo's keys as shown ("⌘Z") and for assistive technology ("Meta+Z"). */
		keys?: string;
		ariaKeys?: string;
		onundo: () => void;
		/** The pointer (or focus) came to the row (true) or left it (false). */
		onhold?: (by: "pointer" | "focus", held: boolean) => void;
		/** Undo takes the focus when the row shows: the removal was made from a control that is gone with its row. */
		focus?: boolean;
		/** The row is leaving while the focus is in it: the list moves the focus on (its root is still in the page). */
		onleave?: (row: HTMLElement) => void;
		/** The root element: `li` inside a list. */
		tag?: "li" | "div";
		data?: Record<string, string>;
	}

	let { text, icon = "trash", ms, keys, ariaKeys, onundo, onhold, focus = false, onleave, tag = "div", data = {} }: Props = $props();

	let row = $state<HTMLElement>();
	let undoButton = $state<HTMLButtonElement>();
	let held = $state(new Set<"pointer" | "focus">());
	/**
	 * Undo got the focus by itself (`focus`), not because someone went to it: that does not hold the time, or a row
	 * removed from the keyboard would wait for ever. Once the focus leaves and comes back, it holds.
	 */
	let autoFocused = false;

	function hold(by: "pointer" | "focus", on: boolean) {
		if (held.has(by) === on) return;
		const next = new Set(held);
		if (on) next.add(by);
		else next.delete(by);
		held = next;
		onhold?.(by, on);
	}
	/** Focus left the row, not only moved inside it. */
	const leaving = (event: FocusEvent) => !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null);

	onMount(() => {
		// After the menu that removed the row has handed the focus back to its (gone) button.
		if (focus)
			requestAnimationFrame(() => {
				if (!undoButton?.isConnected) return;
				autoFocused = true;
				undoButton.focus();
			});
		return () => {
			if (row && row.contains(document.activeElement)) onleave?.(row);
		};
	});
</script>

<svelte:element
	this={tag}
	bind:this={row}
	out:collapse
	role="status"
	class="relative flex min-h-10 items-center gap-2 overflow-hidden bg-(--hover) py-1 pr-2 pl-3.5 text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:min-h-11"
	data-removed-row
	onpointerenter={() => hold("pointer", true)}
	onpointerleave={() => hold("pointer", false)}
	onfocusin={() => !autoFocused && hold("focus", true)}
	onfocusout={(event: FocusEvent) => {
		if (!leaving(event)) return;
		autoFocused = false;
		hold("focus", false);
	}}
	onkeydown={(event: KeyboardEvent) => {
		// A key pressed in the row (Tab, Shift+Tab, Space) is someone there: from now on the focus holds the time.
		if (!autoFocused || event.key === "Enter" || event.key === " ") return;
		autoFocused = false;
		hold("focus", true);
	}}
	{...data}
>
	<Icon name={icon} size={16} class="flex-none" />
	<span class="min-w-0 flex-1 truncate" data-removed-text>{text}</span>
	<button
		bind:this={undoButton}
		type="button"
		class="inline-flex h-8 flex-none items-center gap-1.5 rounded-(--r-2) px-2.5 font-medium text-accent-text transition-colors hovered:bg-(--press) pressed:bg-(--press) max-sm:h-11"
		aria-label={keys ? `Undo (${keys})` : "Undo"}
		aria-keyshortcuts={ariaKeys}
		data-removed-undo
		onclick={onundo}
	>
		<Icon name="undo-2" size={16} />Undo{#if keys}<span class="font-normal text-(--text-2) max-sm:hidden" aria-hidden="true">{keys}</span>{/if}
	</button>
	<span class="removed-bar pointer-events-none absolute bottom-0 left-0 h-0.5 w-full origin-left bg-line-strong" style:animation-duration="{ms}ms" style:animation-play-state={held.size ? "paused" : "running"} aria-hidden="true" data-removed-bar></span>
</svelte:element>

<style>
	.removed-bar {
		animation-name: removed-bar;
		animation-timing-function: linear;
		animation-fill-mode: forwards;
	}
	@keyframes removed-bar {
		from {
			transform: scaleX(1);
		}
		to {
			transform: scaleX(0);
		}
	}
</style>
