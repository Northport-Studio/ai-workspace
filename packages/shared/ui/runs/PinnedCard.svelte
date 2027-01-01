<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	export interface PinnedRow {
		id: string;
		label: string;
		href: string;
		icon?: IconName;
	}
</script>

<script lang="ts">
	// The Pinned card (W25, W41): the person's pins, the same list the sidebar's Pinned reads. Rows drag to a new place
	// (`onmove`), and something dropped on the card is handed to `ondrop` (its text: a link or an object's key).
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		rows: PinnedRow[];
		title?: string;
		onopen?: (row: PinnedRow) => void;
		onunpin?: (row: PinnedRow) => void;
		/** A row dragged before the `to`th row. */
		onmove?: (id: string, to: number) => void;
		/** Something dropped on the card: its `text/uri-list` or `text/plain`. */
		ondrop?: (text: string) => void;
		/** "+ Pin something". */
		onadd?: () => void;
		class?: string;
	}

	let { rows, title = "Pinned", onopen, onunpin, onmove, ondrop, onadd, class: klass = "" }: Props = $props();

	let dragging = $state<string | null>(null); // ui-state: the row being dragged
	let over = $state(false); // ui-state: something is held over the card

	function drop(event: DragEvent, to: number | null) {
		event.preventDefault();
		over = false;
		const id = dragging;
		dragging = null;
		if (id) {
			if (to !== null) onmove?.(id, to);
			return;
		}
		const text = event.dataTransfer?.getData("text/uri-list") || event.dataTransfer?.getData("text/plain");
		if (text) ondrop?.(text.trim());
	}
</script>

<section
	class={cx("p-card y-pinned", over && "is-over", klass)}
	aria-label={title}
	ondragover={(e) => {
		if (!ondrop && !dragging) return;
		e.preventDefault();
		over = true;
	}}
	ondragleave={() => (over = false)}
	ondrop={(e) => drop(e, rows.length)}
>
	<header class="p-card-head">
		<Icon name="pin" class="p-i sm text-(--text-3)" /><span>{title}</span>
		<span class="p-c3 p-num">{rows.length || ""}</span>
		{#if onadd}<span class="p-card-actions"><button type="button" class="p-btn ghost sm" onclick={onadd}><Icon name="plus" class="p-i sm" />Pin something</button></span>{/if}
	</header>
	{#if rows.length}
		<div class="p-list" role="list">
			{#each rows as row, i (row.id)}
				<div
					class={cx("p-row y-pin", dragging === row.id && "is-dragging")}
					role="listitem"
					draggable={onmove ? "true" : undefined}
					ondragstart={(e) => {
						dragging = row.id;
						e.dataTransfer?.setData("text/plain", row.href);
					}}
					ondragend={() => (dragging = null)}
					ondrop={(e) => {
						e.stopPropagation();
						drop(e, i);
					}}
				>
					<Icon name={row.icon ?? "file-text"} class="p-i sm text-(--text-2)" />
					<a class="min-w-0 flex-1 truncate" href={row.href} onclick={() => onopen?.(row)}>{row.label}</a>
					{#if onunpin}<button type="button" class="p-ib sm y-unpin" aria-label="Unpin {row.label}" onclick={() => onunpin(row)}><Icon name="x" class="p-i sm" /></button>{/if}
				</div>
			{/each}
		</div>
	{:else}
		<p class="p-card-body p-c3 m-0">Drop anything here to pin it</p>
	{/if}
</section>

<style>
	.y-pinned.is-over {
		box-shadow: 0 0 0 2px var(--accent);
	}
	.y-pin a {
		color: inherit;
		text-decoration: none;
	}
	.y-pin a:hover {
		text-decoration: underline;
	}
	.y-unpin {
		visibility: hidden;
	}
	.y-pin:hover .y-unpin,
	.y-unpin:focus-visible {
		visibility: visible;
	}
</style>
