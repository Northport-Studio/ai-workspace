<script lang="ts">
	/*
	 * What can be done with one row of a file tree: open it, put it on a
	 * canvas, copy or move it between a project and the workspace, copy its
	 * path, delete it. The same menu in every tree; what it offers depends on
	 * where the file lives. Downloading and copying the path work read-only too.
	 */
	import { Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { isImagePath, type CodeRoot } from "#lib/code/roots.ts";
	import type { WorkspaceFiles } from "./files.svelte.ts";

	interface Props {
		files: WorkspaceFiles;
		root: CodeRoot;
		node: { path: string; dir: boolean };
		/** The row the menu hangs off. */
		anchor: HTMLElement | null;
		/** "Open in Files", where the tree is not the Files view itself. */
		onopen?: () => void;
		/** "Extract as code block", where the tree is a repository's explorer on a canvas. */
		onextract?: () => void;
		onclose: () => void;
	}

	let { files, root, node, anchor, onopen, onextract, onclose }: Props = $props();

	/** Second step: which project. */
	let pick = $state<"copy" | "move" | "canvas" | null>(null); // ui-state: the sub-menu picked
	/** Set while the first step hands over to the second: that press must not close the menu. */
	let handing = false;

	const inProject = $derived(root.scope === "container" || root.scope === "worktree");
	const ownCanvas = $derived(files.canvasFor(root));
	/** Projects this could go to: every open one but the file's own. */
	const projects = $derived(files.projects.filter((project) => !(inProject && project.slug === root.container)));
	const movable = $derived(files.canMoveFrom(root));
	const source = $derived({ root, path: node.path, dir: node.dir });
	/** Why this row cannot be deleted from here; null when it can. */
	/** The project worktree this folder is (its own checkout at the top of the project), offering branch rename and removal. */
	const worktree = $derived(node.dir && files.canEdit ? files.worktreeAt(root, node.path) : null);
	const undeletable = $derived(files.removeRefusal(root) ?? (files.isProtected(root, node.path) ? "Kept by Yard." : null));

	function step(next: typeof pick) {
		handing = true;
		pick = next;
	}

	function close() {
		if (handing) {
			handing = false;
			return;
		}
		onclose();
	}

	function toggleToCanvas() {
		handing = true;
		files.setCopiesToCanvas(!files.copiesToCanvas);
	}

	function toProject(slug: string) {
		const mode = pick;
		if (mode === "canvas") void files.addToCanvas(source, { canvas: slug });
		else void files.transfer(source, { scope: "container", container: slug }, mode === "move");
	}
</script>

<!-- Keyed: the second step is a menu of its own, focused on its first row. -->
{#key pick}
	<Menu {anchor} placement="bottom-start" label={pick ? "Choose a project" : `Actions for ${node.path.split("/").pop()}`} onclose={close}>
		{#if pick}
			<span class="px-[8px] pb-[4px] pt-[6px] text-(length:--text-sm) font-medium text-(--text-2)">{pick === "copy" ? "Copy to project" : pick === "move" ? "Move to project" : "Add to the canvas of"}</span>
			{#each projects as project (project.id)}
				<MenuItem onselect={() => toProject(project.slug)}>{project.title}</MenuItem>
			{/each}
		{:else}
			{#if onopen && !node.dir}
				<MenuItem onselect={onopen}>Open in Files</MenuItem>
			{/if}
			{#if !files.canEdit}
				<MenuItem disabled onselect={() => {}}>{files.readOnlyReason ?? "Read-only."}</MenuItem>
			{:else}
				{#if !node.dir}
					{#if onextract}
						<MenuItem onselect={onextract}>Extract as code block</MenuItem>
						<MenuItem onselect={() => void files.addToCanvas(source)}>Add to canvas as a file</MenuItem>
					{:else}
						<MenuItem onselect={() => void files.addToCanvas(source)}>Add to canvas</MenuItem>
					{/if}
					{#if isImagePath(node.path)}
						<MenuItem onselect={() => void files.useAsLogo(root, node.path)}>Use as workspace logo</MenuItem>
					{/if}
					{#if ownCanvas !== null}
						<MenuItem onselect={() => void files.addToCanvas(source, { canvas: null })}>Add to workspace canvas</MenuItem>
					{:else if projects.length === 1}
						<MenuItem onselect={() => void files.addToCanvas(source, { canvas: projects[0]!.slug })}>Add to canvas of {projects[0]!.title}</MenuItem>
					{:else if projects.length > 1}
						<MenuItem onselect={() => step("canvas")}><span class="flex items-center justify-between gap-2">Add to project canvas<Icon name="chevron-right" size={16} class="flex-none text-(--text-2)" /></span></MenuItem>
					{/if}
					<MenuDivider />
				{/if}
				{#if root.scope !== "workspace"}
					<MenuItem onselect={() => void files.transfer(source, { scope: "workspace" })}>Copy to workspace</MenuItem>
					{#if movable}
						<MenuItem onselect={() => void files.transfer(source, { scope: "workspace" }, true)}>Move to workspace</MenuItem>
					{/if}
					<!-- A choice for the two rows above, not an action: the menu stays open. Remembered on this browser. -->
					<span class="contents" data-menu-to-canvas>
						<MenuItem checked={files.copiesToCanvas} onselect={toggleToCanvas}><span class="text-(length:--text-sm) text-(--text-2)">Add to the workspace canvas</span></MenuItem>
					</span>
				{/if}
				{#if !inProject}
					{#if projects.length === 1}
						<MenuItem onselect={() => void files.transfer(source, { scope: "container", container: projects[0]!.slug })}>Copy to {projects[0]!.title}</MenuItem>
						{#if movable}
							<MenuItem onselect={() => void files.transfer(source, { scope: "container", container: projects[0]!.slug }, true)}>Move to {projects[0]!.title}</MenuItem>
						{/if}
					{:else if projects.length > 1}
						<MenuItem onselect={() => step("copy")}><span class="flex items-center justify-between gap-2">Copy to project<Icon name="chevron-right" size={16} class="flex-none text-(--text-2)" /></span></MenuItem>
						{#if movable}
							<MenuItem onselect={() => step("move")}><span class="flex items-center justify-between gap-2">Move to project<Icon name="chevron-right" size={16} class="flex-none text-(--text-2)" /></span></MenuItem>
						{/if}
					{:else if root.scope === "workspace"}
						<MenuItem disabled onselect={() => {}}>No project to copy to yet</MenuItem>
					{/if}
				{/if}
			{/if}
			<MenuDivider />
			{#if !node.dir}
				<MenuItem onselect={() => files.download(root, node.path)}>{#snippet leading()}<Icon name="download" size={16} class="flex-none text-(--text-2)" />{/snippet}Download</MenuItem>
			{:else}
				<MenuItem onselect={() => void files.downloadFolder(root, node.path)}>{#snippet leading()}<Icon name="download" size={16} class="flex-none text-(--text-2)" />{/snippet}Download as zip</MenuItem>
			{/if}
			<MenuItem onselect={() => void files.copyPath(root, node.path)}>{#snippet leading()}<Icon name="copy" size={16} class="flex-none text-(--text-2)" />{/snippet}Copy path</MenuItem>
			{#if worktree}
				<MenuDivider />
				<span class="contents" data-menu-worktree>
					<MenuItem icon="pencil" disabled={worktree.pushed} hint={worktree.pushed ? "Pushed" : undefined} onselect={() => files.worktrees.start("rename", worktree)}>Rename branch…</MenuItem>
					<MenuItem icon="trash-2" tone="danger" onselect={() => files.worktrees.start("remove", worktree)}>Remove worktree…</MenuItem>
				</span>
			{/if}
			{#if files.canEdit && !undeletable}
				<span class="contents" data-menu-delete>
					<MenuItem tone="danger" onselect={() => files.askRemove(root, [node.path])}>{#snippet leading()}<Icon name="trash-2" size={16} class="flex-none" />{/snippet}{node.dir ? "Delete folder…" : "Delete…"}</MenuItem>
				</span>
			{/if}
		{/if}
	</Menu>
{/key}
