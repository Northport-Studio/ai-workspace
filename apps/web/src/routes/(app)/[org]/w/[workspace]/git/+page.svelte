<script lang="ts">
	/* Git across the workspace: every container that has worktrees, with their commits, diffs and pull requests. */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { Banner, EmptyState, PaperPane, Spinner } from "@yard/shared/ui";
	import CodeToolbar from "#lib/code/CodeToolbar.svelte";
	import GitView from "#lib/code/GitView.svelte";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";

	const shell = useShell();
	const workspaceId = $derived(shell.workspace.id);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);

	const sources = $derived(sourcesOf(workspaceId));
	$effect(() => sources.use());
	$effect(() => untrack(() => shell.setView("git")));

	const containers = $derived(sources.containers.filter((container) => container.repos.some((repo) => repo.mode === "worktree" && !repo.worktreeRemoved)));
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="git">
	<CodeToolbar canvasHref={base} view="git" />

	<PaperPane flush class="flex-1">
		<div class="flex min-h-0 flex-1 flex-col gap-[18px] overflow-auto px-[16px] py-[14px]">
			{#if !shell.runnerOnline}
				<Banner tone="amber">The runner is offline. Worktrees can be read again when it is back.</Banner>
			{:else if !sources.loaded}
				<div class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner />Loading worktrees…</div>
			{:else if sources.error && containers.length === 0}
				<Banner tone="red">{sources.error}</Banner>
			{:else}
				{#each containers as container (container.id)}
					<section class="flex flex-col gap-[8px]" data-git-container={container.slug}>
						<div class="flex items-baseline gap-[8px]">
							<h2 class="m-0 min-w-0 truncate text-small font-semibold text-fg">{container.title}</h2>
							<span class="flex-none font-mono text-small text-fg-muted">~/{container.slug}</span>
						</div>
						<GitView {workspaceId} container={{ slug: container.slug, title: container.title }} repos={container.repos} readOnly={!shell.canEdit} toast={(text, tone) => shell.toast(text, tone)} />
					</section>
				{:else}
					<EmptyState class="border-line-strong text-fg-muted">No project worktrees yet.</EmptyState>
				{/each}
			{/if}
		</div>
	</PaperPane>
</div>
