<script lang="ts">
	/*
	 * The Files bulk bar (A11): over two or more selected rows, Download zip, Copy paths, Attach to item and Move to
	 * Trash; "Attach to item" opens a finder over the project's items. Pane's `BulkBar` floats at the bottom of the
	 * folder; the page hands the selection and a `FilesBulk`.
	 */
	import { BulkBar, Palette } from "@yard/shared/ui";
	import { BULK_ACTIONS, type FilesBulk } from "./bulk.svelte.ts";

	interface Props {
		bulk: FilesBulk;
		count: number;
		/** The folder is busy (a move or a trash in flight). */
		busy?: boolean;
		onaction: (id: string) => void;
		onclear: () => void;
		/** Draw the floating bar; off, only the item finder (Attach to an item… from the inspector's menu). */
		bar?: boolean;
	}

	let { bulk, count, busy = false, onaction, onclear, bar = true }: Props = $props();

	const actions = $derived(BULK_ACTIONS(busy || !!bulk.busy));
	const text = $derived(bulk.busy === "zip" ? `Zipping ${count}…` : bulk.busy === "attach" ? "Attaching…" : `${count} selected`);
	const items = $derived(bulk.choices.map((c) => ({ id: c.id, label: c.title || c.key, type: c.key, icon: "circle-dot" as const })));
</script>

{#if bar}<BulkBar {count} {text} {actions} placement="float" {onaction} {onclear} data-files-bulk="" />{/if}

<Palette
	open={bulk.choosing}
	query={bulk.query}
	placeholder="Attach to which item?"
	label="Attach to item"
	{items}
	loading={bulk.choicesLoading}
	onQuery={(q) => void bulk.search(q)}
	onSelect={(item) => {
		const choice = bulk.choices.find((c) => c.id === item.id);
		if (choice) void bulk.attach(choice);
	}}
	onClose={() => bulk.cancelChoose()}
>
	{#snippet empty()}<p class="p-c3 m-0 p-4">{bulk.query ? "No item by that name." : "This project has no items yet."}</p>{/snippet}
</Palette>
