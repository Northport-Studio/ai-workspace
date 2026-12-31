<script lang="ts" module>
	export interface SidebarFolder {
		name: string;
		href: string;
		active: boolean;
		/** A dot folder, drawn only with Hidden files on. */
		hidden?: boolean;
	}

	export interface SidebarProject {
		name: string;
		key: string;
		href: string;
	}

	/** A repository mounted in the project (A13): its folder `repos/<slug>`, and the branch checked out. */
	export interface SidebarRepo {
		name: string;
		href: string;
		branch: string;
		active: boolean;
	}

	export type FilesAt = "folder" | "history" | "trash" | "conflicts" | "recent" | "starred" | "tray";

	/** An item of the project to drop files on: dropped files attach to it (A11). */
	export interface SidebarDropItem {
		id: string;
		key: string;
		title: string;
		href: string;
	}

	/**
	 * The column's head and its object, machine and org groups (A6): what the route gives beyond the folders. Each
	 * part is left out while it is unknown.
	 */
	export interface SidebarMore {
		/** Opens Find a file (⌘O). */
		onsearch?: () => void;
		/** Makes a folder in the open one, named in place. */
		onnewfolder?: () => void;
		starredCount?: number | null;
		/** How many entries each top folder shows, by its address; missing until read. */
		folderCounts?: Record<string, number>;
		/** "Yard objects · in <project>/.yard": typed folders with their counts. */
		objects?: ObjectGroup[];
		yardPath?: string;
		/** The latest items, each a drop target for files. */
		items?: SidebarDropItem[];
		ondropitem?: (item: SidebarDropItem, paths: string[]) => void;
		/** "Synced to": the project's machines. */
		machines?: SyncMachine[];
		manageHref?: string | null;
		/** "<org> · org folder": the org's other projects. */
		orgName?: string | null;
		orgHref?: string | null;
		orgProjects?: number | null;
	}
</script>

<script lang="ts">
	import { Icon, SidebarGroup, SidebarItem } from "@yard/shared/ui";
	import { FILES_DRAG, dragPaths } from "./move-drag.ts";
	import type { ObjectGroup } from "./project-objects.svelte.ts";
	import type { SyncMachine } from "./sync.ts";

	/**
	 * The Files page's own column (A6): the project's top folders, then History and Trash (A12). With the `all`
	 * scope it lists the projects instead, each opening its own files. Stateless: links in, nothing kept.
	 */
	let {
		title,
		rootHref,
		folders = [],
		projects = [],
		repos = [],
		historyHref = null,
		trashHref = null,
		trashCount = null,
		conflictsHref = null,
		conflictsCount = null,
		recentHref = null,
		starredHref = null,
		trayHref = null,
		trayCount = null,
		at,
		more = {},
	}: {
		/** The project's name, or "All projects". */
		title: string;
		rootHref: string | null;
		folders?: SidebarFolder[];
		projects?: SidebarProject[];
		/** The project's repositories, each opening its folder (A13). */
		repos?: SidebarRepo[];
		historyHref?: string | null;
		trashHref?: string | null;
		trashCount?: number | null;
		/** The open conflicts (`~conflicts`), and how many; the count is drawn strong while any wait. */
		conflictsHref?: string | null;
		conflictsCount?: number | null;
		/** The gathered lists folded in from Everything (A14). */
		recentHref?: string | null;
		starredHref?: string | null;
		trayHref?: string | null;
		trayCount?: number | null;
		/** Which place is open: the folder view, History, Trash or a gathered list. */
		at: FilesAt;
		more?: SidebarMore;
	} = $props();

	// ui-state: the item row a Files drag is over.
	let over = $state<string | null>(null);

	function dragover(event: DragEvent, id: string) {
		if (!event.dataTransfer?.types.includes(FILES_DRAG)) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = "link";
		over = id;
	}
	function dropOn(event: DragEvent, item: SidebarDropItem) {
		over = null;
		const paths = dragPaths(event.dataTransfer);
		if (!paths.length) return;
		event.preventDefault();
		more.ondropitem?.(item, paths);
	}
</script>

<nav class="files-side" aria-label="Files">
	{#if rootHref && (more.onsearch || more.onnewfolder)}
		<div class="head">
			{#if more.onsearch}
				<button type="button" class="p-search sm find" onclick={more.onsearch} data-files-side-search>
					<Icon name="search" size="sm" /><span class="p-c2">Find a file</span><span class="p-kbd">⌘O</span>
				</button>
			{/if}
			{#if more.onnewfolder}
				<button type="button" class="p-ib" aria-label="New folder" title="New folder (⇧⌘N)" onclick={more.onnewfolder} data-files-side-newfolder><Icon name="folder-plus" size="sm" /></button>
			{/if}
		</div>
	{/if}
	{#if rootHref}
		<SidebarGroup label={title}>
			<SidebarItem label="All files" icon="folder-open" href={rootHref} active={at === "folder" && !folders.some((f) => f.active)} />
			{#each folders as folder (folder.href)}
				<SidebarItem label={folder.name} icon={folder.hidden ? "folder-cog" : "folder"} href={folder.href} active={folder.active} count={more.folderCounts?.[folder.href]} sub />
			{/each}
		</SidebarGroup>
	{/if}
	{#if more.objects?.length}
		<SidebarGroup label="Yard objects · in {more.yardPath ?? ".yard"}">
			{#each more.objects as group (group.kind)}
				<a class="p-nav-item obj" href={group.href} data-files-objects={group.kind}>
					<span class="p-bicon" data-type={group.type}><Icon name={group.icon} size="sm" /></span>
					<span class="p-nav-label">{group.label}</span>
					<span class="p-nav-count p-num">{group.count}</span>
				</a>
			{/each}
		</SidebarGroup>
	{/if}
	{#if more.items?.length}
		<SidebarGroup label="Drop to attach">
			{#each more.items as item (item.id)}
				<div class={["p-drop", "drop-row", { "is-over": over === item.id }]} role="presentation" ondragover={(e) => dragover(e, item.id)} ondragleave={() => over === item.id && (over = null)} ondrop={(e) => dropOn(e, item)} data-files-drop-item={item.key}>
					<SidebarItem label={item.title} icon="circle-dot" href={item.href} count={item.key} />
					<span class="p-drop-hint mid"><Icon name="paperclip" size="sm" />Into {item.key} attachments</span>
				</div>
			{/each}
		</SidebarGroup>
	{/if}
	{#if repos.length}
		<SidebarGroup label="Repositories">
			{#each repos as repo (repo.href)}
				<SidebarItem label={repo.name} icon="git-branch" href={repo.href} active={repo.active} count={repo.branch} />
			{/each}
		</SidebarGroup>
	{/if}
	{#if recentHref || starredHref || trayHref}
		<SidebarGroup>
			{#if recentHref}<SidebarItem label="Recent" icon="clock" href={recentHref} active={at === "recent"} />{/if}
			{#if starredHref}<SidebarItem label="Starred" icon="star" href={starredHref} active={at === "starred"} count={more.starredCount || undefined} />{/if}
			{#if trayHref}<SidebarItem label="Tray" icon="inbox" href={trayHref} active={at === "tray"} count={trayCount || undefined} />{/if}
		</SidebarGroup>
	{/if}
	{#if projects.length}
		<SidebarGroup label="Projects">
			{#each projects as project (project.href)}
				<SidebarItem label={project.name} icon="folder" href={project.href} count={project.key} />
			{/each}
		</SidebarGroup>
	{/if}
	{#if more.machines?.length}
		<SidebarGroup label="Synced to">
			{#snippet action()}{#if more.manageHref}<a class="p-c3 manage" href={more.manageHref} data-files-manage-machines>Manage</a>{/if}{/snippet}
			{#each more.machines as machine (machine.id)}
				<div class={["p-syncrow", "sync", { "is-off": !machine.online }]} data-files-machine={machine.id}>
					<Icon name={machine.icon} size="sm" />
					<span class="p-syncrow-name">{machine.name}</span>
					{#if machine.primary}<span class="p-badge primary">Primary</span>{/if}
					<span class="p-syncrow-meta">{machine.meta}</span>
				</div>
			{/each}
		</SidebarGroup>
	{/if}
	{#if more.orgName && more.orgHref}
		<SidebarGroup label="{more.orgName} · org folder">
			<SidebarItem label={more.orgProjects ? `${more.orgProjects} other ${more.orgProjects === 1 ? "project" : "projects"}` : "All projects"} icon="folder" href={more.orgHref} data-files-org-folder />
		</SidebarGroup>
	{/if}
	{#if historyHref || trashHref}
		<div class="p-side-foot">
			{#if historyHref}<SidebarItem label="History" icon="history" href={historyHref} active={at === "history"} />{/if}
			{#if conflictsHref}<SidebarItem label="Conflicts" icon="git-merge" href={conflictsHref} active={at === "conflicts"} count={conflictsCount || undefined} strong={!!conflictsCount} data-files-conflicts-link />{/if}
			{#if trashHref}<SidebarItem label="Trash" icon="trash-2" href={trashHref} active={at === "trash"} count={trashCount ?? undefined} />{/if}
		</div>
	{/if}
</nav>

<style>
	.files-side {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 8px 6px;
		min-height: 0;
		overflow: auto;
		border-right: 1px solid var(--line);
		background: var(--panel);
	}
	.head {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 0 2px;
	}
	.find {
		flex: 1;
		min-width: 0;
		border: 0;
		font: inherit;
		cursor: pointer;
		text-align: start;
	}
	.find .p-kbd {
		margin-left: auto;
	}
	.obj {
		text-decoration: none;
		color: inherit;
	}
	.sync {
		padding: 0 8px;
	}
	.manage {
		margin-left: auto;
		text-decoration: none;
	}
</style>
