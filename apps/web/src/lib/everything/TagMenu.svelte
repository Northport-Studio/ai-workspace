<!--
	The selection bar's "Tag…" (R4→R13): the workspace's tags, and a new one by name. Marking links the selected things
	from the tag; nothing moves. Opens while `list.tagging` is set.
-->
<script lang="ts">
	import { Button, Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import type { FilesList } from "#lib/files/files-list.svelte.ts";

	let { list }: { list: FilesList } = $props();

	let name = $state(""); // ui-state: the new tag's name, typed in the menu
	const tags = $derived(list.tags?.list ?? []);
</script>

{#if list.tagging && list.tags}
	<Menu anchor={list.tagging.anchor} placement="top-start" width={280} label="Tag" onclose={() => (list.tagging = null)}>
		{#each tags as tag (tag.id)}
			<MenuItem onselect={() => void list.toTag({ id: tag.id })}>
				{#snippet leading()}<Icon name="tag" size={16} class="flex-none text-(--text-2)" />{/snippet}
				<span class="truncate" data-everything-tag-target={tag.id}>{tag.title}</span>
			</MenuItem>
		{/each}
		{#if tags.length}<MenuDivider />{/if}
		<form class="flex items-center gap-2 px-2 py-1" onsubmit={(event) => (event.preventDefault(), name.trim() && void list.toTag({ title: name }), (name = ""))}>
			<input class="h-8 min-w-0 flex-1 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-fg" aria-label="New tag's name" placeholder="New tag…" bind:value={name} onkeydown={(event) => event.stopPropagation()} data-everything-new-tag />
			<Button type="submit" variant="secondary" size="sm" disabled={!name.trim()}>Add</Button>
		</form>
	</Menu>
{/if}
