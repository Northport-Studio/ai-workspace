<script lang="ts">
	import { Avatar, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";

	let {
		itemLabel = "Open project",
		tone = "default",
		checked = false,
		disabled = false,
		withIcon = false,
		show = "",
		shortcut = "",
	}: { itemLabel?: string; tone?: string; checked?: boolean; disabled?: boolean; withIcon?: boolean; show?: "" | "hover" | "pressed" | "focus"; shortcut?: string } = $props();
</script>

<!-- A menu drawn in place (Pane's `.p-menu.static`): the first row takes the controls, the rest show each kind of row. -->
<Menu anchor={null} inline width={260} label="Project actions" onclose={() => {}}>
	{#if withIcon}
		<MenuItem tone={tone as "default"} checked={checked ? true : undefined} {disabled} show={show || undefined} shortcut={shortcut || undefined} onselect={() => {}}>
			{#snippet leading()}<Avatar name="Northport" square accent letters={1} size={18} />{/snippet}
			{itemLabel}
		</MenuItem>
	{:else}
		<MenuItem icon="folder-open" tone={tone as "default"} checked={checked ? true : undefined} {disabled} show={show || undefined} shortcut={shortcut || undefined} onselect={() => {}}>{itemLabel}</MenuItem>
	{/if}
	<MenuItem icon="pencil" shortcut="F2" onselect={() => {}}>Rename</MenuItem>
	<MenuItem icon="copy" shortcut="⌘D" onselect={() => {}}>Duplicate</MenuItem>
	<MenuItem icon="share-2" hint="3 people" onselect={() => {}}>Share</MenuItem>
	<MenuItem icon="folder-input">
		Move to project
		{#snippet submenu()}
			<div class="p-mhead" role="presentation">Projects in Northport</div>
			<MenuItem checked onselect={() => {}}>Shed</MenuItem>
			<MenuItem checked={false} onselect={() => {}}>Ferry</MenuItem>
			<MenuItem checked={false} onselect={() => {}}>Harbor CMS</MenuItem>
		{/snippet}
	</MenuItem>
	<MenuDivider />
	<div class="p-mhead" role="presentation">Sort by</div>
	<MenuItem checked onselect={() => {}}>Newest</MenuItem>
	<MenuItem checked={false} onselect={() => {}}>Name</MenuItem>
	<MenuItem checked toggle onselect={() => {}}>Show archived</MenuItem>
	<MenuDivider />
	<MenuItem icon="archive" disabled onselect={() => {}}>Archive (nothing to archive)</MenuItem>
	<MenuItem icon="trash-2" tone="danger" onselect={() => {}}>Delete project…</MenuItem>
</Menu>
