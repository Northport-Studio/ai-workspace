<script lang="ts">
	/*
	 * "Insert into a doc" outside the canvas: a button, and the project's docs to pick from when no doc was opened last
	 * (`DocInsert.picking`, `DocPicker.svelte`). The flow is `insert-into-doc.svelte.ts`; the prototype review draws the
	 * same picker.
	 */
	import { Button } from "@yard/shared/ui";
	import type { DocInsert } from "#lib/prototypes/doc-insert.svelte.ts";
	import DocPicker from "./DocPicker.svelte";

	interface Props {
		insert: DocInsert;
		variant?: "secondary" | "ghost";
		size?: "sm" | "md";
	}

	let { insert, variant = "ghost", size = "sm" }: Props = $props();

	let anchor = $state<HTMLElement | null>(null); // ui-state: the element the picker hangs from
	const label = $derived(insert.last ? `Insert into ${insert.last.title}` : "Insert into a doc");

	$effect(() => {
		void insert.load();
	});
</script>

<span class="inline-flex" bind:this={anchor}>
	<Button {variant} {size} icon="file-plus" loading={insert.busy} onclick={() => void insert.start()} data-insert-into-doc>{label}</Button>
</span>

{#if insert.picking && anchor}
	<DocPicker {insert} {anchor} />
{/if}
