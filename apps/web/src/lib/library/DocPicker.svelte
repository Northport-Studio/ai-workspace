<script lang="ts">
	/*
	 * The project's docs to put something in (`DocInsert.picking`), hung from `anchor`: the Insert into a doc button,
	 * a chat message, a file's preview. Picking one places the thing at its end (`DocInsert.into`).
	 */
	import { Icon, Menu, MenuItem } from "@yard/shared/ui";
	import type { DocInsert } from "#lib/prototypes/doc-insert.svelte.ts";

	interface Props {
		insert: DocInsert;
		anchor: HTMLElement;
		placement?: "bottom-start" | "bottom-end";
	}

	let { insert, anchor, placement = "bottom-start" }: Props = $props();
</script>

<Menu {anchor} {placement} width={280} label="Insert into a doc" onclose={() => insert.cancel()}>
	{#each insert.docs as doc (doc.id)}
		<MenuItem onselect={() => void insert.into(doc)}>
			{#snippet leading()}<Icon name="file-text" size={14} class="text-(--text-2)" />{/snippet}
			<span class="min-w-0 flex-1 truncate" data-insert-doc={doc.id}>{doc.title}</span>
		</MenuItem>
	{/each}
</Menu>
