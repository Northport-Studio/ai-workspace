<script lang="ts">
	/*
	 * The git view of one container: a card per worktree with its commits and
	 * diff, and the commit / push / pull request actions. Read-only checkouts
	 * are listed by name only.
	 */
	import { GitCard } from "@yard/shared/ui";
	import type { ContainerRepo } from "./sources.svelte.ts";
	import WorktreeCard from "./WorktreeCard.svelte";

	interface Props {
		workspaceId: string;
		container: { slug: string; title: string };
		repos: ContainerRepo[];
		/** View-only: a viewer, or the runner is offline. Diffs can be read; nothing can be changed. */
		readOnly: boolean;
		toast?: (text: string, tone?: "default" | "error") => void;
	}

	let { workspaceId, container, repos, readOnly, toast }: Props = $props();
</script>

<div class="flex flex-col gap-[12px]" data-git-view={container.slug}>
	{#each repos as repo (repo.slug)}
		{#if repo.worktreeRemoved}
			<!-- Cleaned up when the container was done; starting the container again checks it out from the remote. -->
			<GitCard repo={repo.fullName} branch={`${repo.branch} · checkout removed`} additions={repo.additions} deletions={repo.deletions} readonly actionLabel={repo.pr?.state === "merged" ? "Merged" : "Done"} onaction={() => {}} />
		{:else if repo.mode === "worktree"}
			<WorktreeCard {workspaceId} {container} {repo} {readOnly} {toast} />
		{:else}
			<GitCard repo={repo.fullName} branch={`${repo.branch} · read-only`} additions={0} deletions={0} readonly actionLabel="Read-only" onaction={() => {}} />
		{/if}
	{:else}
		<span class="text-[12.5px] text-ink-5">This container has no repositories.</span>
	{/each}
</div>
