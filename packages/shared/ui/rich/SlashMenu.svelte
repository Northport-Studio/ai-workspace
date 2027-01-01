<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** One block the slash menu can insert. */
	export interface SlashItem {
		id: string;
		label: string;
		icon: IconName;
		/** Heading the row sits under ("Basic", "Media", "Yard"). */
		group: string;
		/** Muted text after the label ("Markdown: #"). */
		hint?: string;
		shortcut?: string;
	}

	/** The items whose label, id or hint holds the query (case ignored), groups kept in order. */
	export function filterSlash(items: readonly SlashItem[], query: string): SlashItem[] {
		const q = query.trim().toLowerCase();
		if (!q) return [...items];
		return items.filter((it) => it.label.toLowerCase().includes(q) || it.id.toLowerCase().includes(q) || it.hint?.toLowerCase().includes(q));
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import { menuMove } from "../controls/menu-keys.ts";

	interface Props {
		open: boolean;
		/** What follows the `/`; it filters the rows. */
		query: string;
		items: SlashItem[];
		/** Where it opens, in the positioned parent's coordinates (under the caret). */
		at?: { x: number; y: number };
		/** The editor keeps focus: Up/Down, Enter and Esc are read from the window while open. */
		listen?: boolean;
		onSelect: (id: string) => void;
		/** Esc: the `/query` stays as text. */
		onClose: () => void;
	}

	let { open, query, items, at, listen = true, onSelect, onClose }: Props = $props();

	let active = $state(0); // ui-state: the highlighted row, reset as the query changes
	const shown = $derived(filterSlash(items, query));
	const uid = $props.id();

	$effect(() => {
		void query;
		active = 0;
	});

	function keydown(e: KeyboardEvent) {
		if (!open || !listen) return;
		if (e.key === "Escape") onClose();
		else if (e.key === "Enter" && shown[active]) onSelect(shown[active]!.id);
		else {
			const next = menuMove(e.key, active, shown.length);
			if (next < 0 || e.key === "Home" || e.key === "End") return;
			active = next;
			document.getElementById(`${uid}-${next}`)?.scrollIntoView({ block: "nearest" });
		}
		e.preventDefault();
		e.stopPropagation();
	}
</script>

<svelte:window onkeydowncapture={keydown} />

{#if open}
	<div class="p-menu static" role="listbox" aria-label="Insert block" style:position={at ? "absolute" : undefined} style:left={at ? `${at.x}px` : undefined} style:top={at ? `${at.y}px` : undefined} style:z-index={at ? "60" : undefined} style:max-height="320px" style:overflow="auto">
		{#each shown as it, i (it.id)}
			{#if it.group !== shown[i - 1]?.group}<div class="p-mhead" role="presentation">{it.group}</div>{/if}
			<!-- svelte-ignore a11y_click_events_have_key_events -->
			<div class="p-mi" class:is-active={i === active} role="option" id="{uid}-{i}" tabindex="-1" aria-selected={i === active} onpointermove={() => (active = i)} onmousedown={(e) => e.preventDefault()} onclick={() => onSelect(it.id)}>
				<Icon name={it.icon} size={16} class="p-i" />
				<span>{it.label}</span>
				{#if it.hint}<span class="p-mi-meta">{it.hint}</span>{/if}
				{#if it.shortcut}<span class="p-shortcut">{it.shortcut}</span>{/if}
			</div>
		{:else}
			<div class="p-mhead" role="presentation">No blocks match "{query}"</div>
		{/each}
	</div>
{/if}
