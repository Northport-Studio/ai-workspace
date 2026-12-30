<script lang="ts">
	import Checkbox from "../Checkbox.svelte";
	import TextField from "../TextField.svelte";

	/** The bar over a picker's lists: a search and "Selected only (N)". The picker narrows its lists by both. */
	interface Props {
		query: string;
		placeholder?: string;
		onlySelected: boolean;
		/** How many are selected, shown in the filter's label. */
		count: number;
		oninput: (value: string) => void;
		ontoggle: () => void;
	}

	let { query, placeholder = "Search by name", onlySelected, count, oninput, ontoggle }: Props = $props();
</script>

<div class="flex flex-none items-center gap-3 border-t border-line px-4 py-2" data-picker-bar>
	<div class="min-w-0 flex-1"><TextField value={query} size="sm" type="search" {placeholder} {oninput} /></div>
	<label class="flex flex-none items-center gap-1 text-(length:--text-sm)/(--lh) text-fg" data-picker-only-selected>
		<Checkbox checked={onlySelected} label="Selected only" onchange={() => ontoggle()} />
		<span aria-hidden="true">Selected only ({count})</span>
	</label>
</div>
