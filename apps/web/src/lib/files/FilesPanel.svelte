<script lang="ts">
	/*
	 * The sidebar's Files section: the directory of the canvas on screen as a
	 * tree. The workspace home beside the workspace canvas; on a project's
	 * page that project's directory, with its worktrees as roots to unfold.
	 * A file opens in the Files view; it is not a second editor.
	 */
	import { Icon } from "@yard/shared/ui";
	import { rootLabel, type CodeRoot } from "#lib/code/roots.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { filesPanel } from "./panel.svelte.ts";
	import FilesViewMenu from "./FilesViewMenu.svelte";
	import PanelTree from "./PanelTree.svelte";
	import { fileView } from "./view-options.svelte.ts";

	interface Props {
		session: WorkspaceSession;
	}

	let { session }: Props = $props();

	const project = $derived(session.openContainerDto);
	// While the runner is still making the project's directory there is nothing to list.
	const pending = $derived(!!project && project.status === "creating" && project.agentState !== "running" && project.agentState !== "awaiting_input");
	const canvas = $derived(project?.slug ?? null);
	const root = $derived<CodeRoot>(project ? { scope: "container", container: project.slug } : { scope: "workspace" });
	const worktrees = $derived(
		(project?.repos ?? [])
			.filter((repo) => repo.mode === "worktree" && !repo.worktreeRemoved)
			.map((repo) => ({ key: `${project!.slug}/${repo.slug}`, slug: repo.slug, branch: repo.branch, root: { scope: "worktree", container: project!.slug, repo: repo.slug } satisfies CodeRoot })),
	);
	const open = $derived(filesPanel.open);
</script>

<section class="flex min-w-0 flex-none flex-col" aria-label="Files" data-files-panel={canvas ?? "workspace"} data-open={open ? "true" : "false"}>
	<div class="flex items-center gap-[4px] px-[6px] pb-[4px] pt-[10px] font-mono text-[10px] font-medium tracking-[.06em] text-fg-4">
		<button type="button" class="flex min-w-0 flex-1 items-center gap-[5px] border-none bg-transparent p-0 text-left text-inherit hover:text-fg-2" aria-expanded={open} aria-controls="files-panel-body" onclick={() => filesPanel.toggle()}>
			<Icon name={open ? "chevron-down" : "chevron-right"} size={10} class="flex-none" />
			<span class="flex-none">FILES</span>
			<span class="min-w-0 truncate normal-case tracking-normal text-fg-5" title={rootLabel(root)}>{rootLabel(root)}</span>
		</button>
		{#if open}
			<FilesViewMenu showHidden={fileView.showHidden} onshowhiddenchange={(value) => fileView.setShowHidden(value)} />
			<button type="button" class="flex-none border-none bg-transparent p-0 font-sans text-[11px] tracking-normal text-fg-4 hover:text-fg-2" title="Open the Files view" onclick={() => session.files.showFile(root)}>Open ↗</button>
		{/if}
	</div>
	{#if open}
		<div id="files-panel-body" class="flex min-w-0 flex-col">
			{#if pending}
				<div class="px-[8px] py-[5px] text-[12px] text-fg-5">The project's directory is being set up…</div>
			{:else}
				<!-- Keyed: each root has a tree of its own. -->
				{#key canvas}
					<PanelTree {session} {root} {canvas} label={project ? `Files of ${project.title}` : "Workspace files"} />
				{/key}
				{#each worktrees as worktree (worktree.key)}
					{@const unfolded = filesPanel.openRoots.has(worktree.key)}
					<button
						type="button"
						class="flex min-w-0 items-center gap-[6px] rounded-[6px] border-none bg-transparent py-[5px] pl-[8px] pr-[8px] text-left font-mono text-[12px] leading-[1.5] text-fg-3 hover:bg-white/4"
						aria-expanded={unfolded}
						data-files-worktree={worktree.slug}
						onclick={() => filesPanel.toggleRoot(worktree.key)}
					>
						<Icon name={unfolded ? "chevron-down" : "chevron-right"} size={10} class="flex-none" />
						<span class="min-w-0 flex-1 truncate">{worktree.slug}/</span>
						<span class="min-w-0 max-w-[45%] flex-none truncate text-[10.5px] text-fg-5" title={worktree.branch}>{worktree.branch}</span>
					</button>
					{#if unfolded}
						<div class="flex min-w-0 flex-col pl-[14px]">
							<PanelTree {session} root={worktree.root} {canvas} label={`Worktree ${worktree.slug}`} />
						</div>
					{/if}
				{/each}
			{/if}
		</div>
	{/if}
</section>
