<script lang="ts" module>
	/** One row of a key-value list. */
	export interface KeyValueRow {
		key: string;
		value: string;
		/** Monospace value (ids, hashes, paths). */
		mono?: boolean;
		/** The value edits in place; `onEdit` gets the new text. */
		editable?: boolean;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";

	interface Props {
		rows: KeyValueRow[];
		/** `grid` puts keys beside values, `stack` above them (narrow inspectors). */
		layout?: "grid" | "stack";
		/** Key column width: 96 or 140px. */
		keyWidth?: 96 | 140;
		onEdit?: (key: string, value: string) => void;
		/** Custom value renderer. */
		value?: Snippet<[KeyValueRow]>;
		class?: string;
	}

	let { rows, layout = "grid", keyWidth = 96, onEdit, value, class: klass = "" }: Props = $props();

	let editing = $state<string | null>(null); // ui-state: the row being edited in place

	function commit(row: KeyValueRow, text: string) {
		editing = null;
		if (text !== row.value) onEdit?.(row.key, text);
	}

	function keydown(e: KeyboardEvent, row: KeyValueRow) {
		const input = e.currentTarget as HTMLInputElement;
		if (e.key === "Enter") commit(row, input.value);
		else if (e.key === "Escape") {
			e.stopPropagation();
			editing = null;
		}
	}
</script>

<dl class="p-kv {klass}" class:wide={keyWidth === 140} class:stack={layout === "stack"}>
	{#each rows as row (row.key)}
		<dt>{row.key}</dt>
		<dd class:mono={row.mono}>
			{#if value}
				{@render value(row)}
			{:else if row.editable && editing === row.key}
				<span class="p-inline-edit is-editing">
					<!-- svelte-ignore a11y_autofocus -->
					<input value={row.value} aria-label={row.key} autofocus onkeydown={(e) => keydown(e, row)} onblur={(e) => commit(row, e.currentTarget.value)} />
				</span>
			{:else if row.editable}
				<span
					class="p-inline-edit"
					role="button"
					tabindex="0"
					aria-label="Edit {row.key}"
					onclick={() => (editing = row.key)}
					onkeydown={(e) => {
						if (e.key === "Enter" || e.key === "F2") {
							e.preventDefault();
							editing = row.key;
						}
					}}>{row.value}</span
				>
			{:else}
				{row.value}
			{/if}
		</dd>
	{/each}
</dl>
