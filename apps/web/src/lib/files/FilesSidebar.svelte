<script lang="ts" module>
	import type { FilesView } from "./listing.ts";

	export type FilesAt = FilesView["view"];

	/** A folder of the tree, as deep as it is open. */
	export interface SidebarFolder {
		path: string;
		name: string;
		href: string;
		depth: number;
		/** It holds folders of its own: it has a chevron. */
		parent: boolean;
		open: boolean;
		active: boolean;
		/** Yard's own, or a dot folder: muted. */
		muted?: boolean;
	}

	export interface SidebarProject {
		name: string;
		key: string;
		href: string;
	}

	/** The places beside the folders; one without an address or a reason to show is left out. */
	export interface SidebarPlace {
		at: FilesAt;
		label: string;
		icon: IconName;
		href: string;
		count?: number;
		/** Something waits there (open conflicts). */
		strong?: boolean;
	}
</script>

<script lang="ts">
	import { Icon, SidebarGroup, SidebarItem, type IconName } from "@yard/shared/ui";
	import { FILES_DRAG, dragPaths } from "./move-drag.ts";

	/**
	 * Files' part of the sidebar: the places (All files, Recent, Starred, Items, Repositories, Trash), then the
	 * project's folders as a tree. Files dragged onto a folder move there; onto Items they ask which item to attach to.
	 * With the `all` scope it lists the projects, each opening its own files. Stateless: links in, every change out.
	 */
	let {
		title,
		places = [],
		folders = [],
		projects = [],
		at,
		ontoggle = () => {},
		onmove = () => {},
		onattach = () => {},
	}: {
		/** The project's name, over its folders. */
		title: string;
		places?: SidebarPlace[];
		folders?: SidebarFolder[];
		projects?: SidebarProject[];
		at: FilesAt;
		/** Opens or folds a folder in the tree. */
		ontoggle?: (path: string) => void;
		onmove?: (paths: string[], folder: string) => void;
		onattach?: (paths: string[]) => void;
	} = $props();

	// ui-state: what a Files drag is over, a folder's path or a place.
	let over = $state<string | null>(null);

	const target = (id: string, drop: (paths: string[]) => void, effect: "move" | "link") => ({
		ondragover: (event: DragEvent) => {
			if (!event.dataTransfer?.types.includes(FILES_DRAG)) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = effect;
			over = id;
		},
		ondragleave: () => over === id && (over = null),
		ondrop: (event: DragEvent) => {
			over = null;
			const paths = dragPaths(event.dataTransfer);
			if (!paths.length) return;
			event.preventDefault();
			drop(paths);
		},
	});
	const isDrop = (place: SidebarPlace) => place.at === "items" || place.at === "folder";
	const isOver = (place: SidebarPlace) => isDrop(place) && over === (place.at === "items" ? "~items" : "");
	const dropOn = (place: SidebarPlace) => (place.at === "items" ? target("~items", onattach, "link") : target("", (paths) => onmove(paths, ""), "move"));
</script>

<div class="files-side" data-files-side>
	{#if places.length}
		<SidebarGroup aria-label="Files">
			{#each places as place (place.at)}
				<div class="slot" class:over={isOver(place)} role="presentation" {...isDrop(place) ? dropOn(place) : {}} data-files-place={place.at}>
					<SidebarItem label={place.label} icon={place.icon} href={place.href} active={at === place.at && !folders.some((f) => f.active)} count={place.count || undefined} strong={place.strong} />
				</div>
			{/each}
		</SidebarGroup>
	{/if}
	{#if folders.length}
		<SidebarGroup label={title} aria-label="Folders">
			{#each folders as folder (folder.path)}
				<div class="slot tree" class:over={over === folder.path} class:muted={folder.muted} style:--lvl={folder.depth} role="presentation" {...target(folder.path, (paths) => onmove(paths, folder.path), "move")} data-files-tree={folder.path}>
					{#if folder.parent}
						<button type="button" class="tw" class:open={folder.open} aria-expanded={folder.open} aria-label={folder.open ? `Close ${folder.name}` : `Open ${folder.name}`} onclick={() => ontoggle(folder.path)}><Icon name="chevron-right" size="sm" /></button>
					{/if}
					<SidebarItem label={folder.name} icon={folder.open && folder.parent ? "folder-open" : "folder"} href={folder.href} active={folder.active} title={folder.name} />
				</div>
			{/each}
		</SidebarGroup>
	{/if}
	{#if projects.length}
		<SidebarGroup label="Projects">
			{#each projects as project (project.href)}
				<SidebarItem label={project.name} icon="folder" href={project.href} count={project.key} />
			{/each}
		</SidebarGroup>
	{/if}
</div>

<style>
	.files-side {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}
	.slot {
		position: relative;
		border-radius: var(--r-2);
	}
	.slot.over {
		box-shadow: inset 0 0 0 1px var(--accent);
		background: var(--select-soft);
	}
	.tree :global(.p-nav-item) {
		padding-left: calc(22px + var(--lvl, 0) * 14px);
	}
	.tree.muted :global(.p-nav-item) {
		color: var(--text-3);
	}
	.tw {
		position: absolute;
		left: calc(3px + var(--lvl, 0) * 14px);
		top: 50%;
		display: grid;
		place-items: center;
		width: 18px;
		height: 18px;
		margin-top: -9px;
		border-radius: var(--r-1);
		color: var(--text-3);
		cursor: pointer;
	}
	.tw:hover {
		background: var(--hover);
		color: var(--text);
	}
	.tw.open :global(svg) {
		transform: rotate(90deg);
	}
</style>
