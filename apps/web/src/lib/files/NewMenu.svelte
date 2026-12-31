<script lang="ts" module>
	import type { IconName } from "@yard/shared/ui/icons.ts";

	export type NewKind = "doc" | "proto" | "item" | "flow" | "canvas" | "folder" | "upload" | "repo";

	/** Yard's own objects: made by their app, saved as a bundle in `.yard/`. */
	export const NEW_OBJECTS: { kind: NewKind; label: string; suffix: string; icon: IconName; type: string }[] = [
		{ kind: "doc", label: "Doc", suffix: ".ydoc", icon: "file-text", type: "doc" },
		{ kind: "proto", label: "Prototype", suffix: ".yproto", icon: "frame", type: "proto" },
		{ kind: "item", label: "Item", suffix: ".item", icon: "circle-dot", type: "item" },
		{ kind: "flow", label: "Automation", suffix: ".flow", icon: "workflow", type: "flow" },
		{ kind: "canvas", label: "Canvas", suffix: ".ycanvas", icon: "layout-template", type: "canvas" },
	];
</script>

<script lang="ts">
	import { Button, Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";

	/**
	 * The Files page's New button (A8): Yard's objects first (each made by its app and saved in `.yard`), then what
	 * goes in the folder open here: a folder (⇧⌘N) or uploaded files (⌘U). Stateless but for whether it is open.
	 */
	let {
		folder,
		disabled = false,
		open: shown = false,
		inline = false,
		onnew,
	}: {
		/** The open folder's name, for the second group's title. */
		folder: string;
		disabled?: boolean;
		/** Drawn open (the design system's sheets). */
		open?: boolean;
		/** With `open`: drawn in place, not floating. */
		inline?: boolean;
		onnew: (kind: NewKind) => void;
	} = $props();

	// ui-state: the button the menu hangs off while it is open.
	let anchor = $state<HTMLElement | null>(null);
	let opened = $state(false); // ui-state: whether the menu is open
	const isOpen = $derived(opened || shown);

	function pick(kind: NewKind) {
		opened = false;
		onnew(kind);
	}
</script>

<span class="new" data-files-new>
	<Button
		variant="primary"
		size="sm"
		icon="plus"
		haspopup="menu"
		expanded={isOpen}
		{disabled}
		onclick={(e) => {
			anchor = e.currentTarget as HTMLElement;
			opened = !opened;
		}}>New<Icon name="chevron-down" size="sm" /></Button
	>
	{#if isOpen}
		<Menu {anchor} {inline} label="New" width={260} onclose={() => (opened = false)} data={{ "data-files-new-menu": "" }}>
			<div class="p-mhead" role="presentation">Yard objects · saved in .yard</div>
			{#each NEW_OBJECTS as o (o.kind)}
				<MenuItem onselect={() => pick(o.kind)} hint={o.suffix}>
					{#snippet leading()}<span class="p-bicon" data-type={o.type}><Icon name={o.icon} size="sm" /></span>{/snippet}
					{o.label}
				</MenuItem>
			{/each}
			<MenuDivider />
			<div class="p-mhead" role="presentation">In {folder || "this folder"}</div>
			<MenuItem icon="folder-plus" shortcut="⇧⌘N" onselect={() => pick("folder")}>Folder</MenuItem>
			<MenuItem icon="upload" shortcut="⌘U" onselect={() => pick("upload")}>Upload files…</MenuItem>
			<MenuDivider />
			<MenuItem icon="git-branch" onselect={() => pick("repo")}>Add repo…</MenuItem>
		</Menu>
	{/if}
</span>

<style>
	.new {
		display: inline-flex;
		position: relative;
	}
</style>
