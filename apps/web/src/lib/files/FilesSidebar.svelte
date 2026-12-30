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
</script>

<script lang="ts">
	import { SidebarGroup, SidebarItem } from "@yard/shared/ui";

	/**
	 * The Files page's own column (A6): the project's top folders, then History and Trash (A12). With the `all`
	 * scope it lists the projects instead, each opening its own files. Stateless: links in, nothing kept.
	 */
	let {
		title,
		rootHref,
		folders = [],
		projects = [],
		historyHref = null,
		trashHref = null,
		trashCount = null,
		at,
	}: {
		/** The project's name, or "All projects". */
		title: string;
		rootHref: string | null;
		folders?: SidebarFolder[];
		projects?: SidebarProject[];
		historyHref?: string | null;
		trashHref?: string | null;
		trashCount?: number | null;
		/** Which place is open: the folder view, History or Trash. */
		at: "folder" | "history" | "trash";
	} = $props();
</script>

<nav class="files-side" aria-label="Files">
	{#if rootHref}
		<SidebarGroup label={title}>
			<SidebarItem label="All files" icon="folder-open" href={rootHref} active={at === "folder" && !folders.some((f) => f.active)} />
			{#each folders as folder (folder.href)}
				<SidebarItem label={folder.name} icon={folder.hidden ? "folder-cog" : "folder"} href={folder.href} active={folder.active} sub />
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
	{#if historyHref || trashHref}
		<SidebarGroup>
			{#if historyHref}<SidebarItem label="History" icon="history" href={historyHref} active={at === "history"} />{/if}
			{#if trashHref}<SidebarItem label="Trash" icon="trash-2" href={trashHref} active={at === "trash"} count={trashCount ?? undefined} />{/if}
		</SidebarGroup>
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
</style>
