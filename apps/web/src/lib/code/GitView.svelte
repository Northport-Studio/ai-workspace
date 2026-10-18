<script lang="ts">
	/*
	 * The git view of one container: a card per worktree with its commits and
	 * diff, and the commit / push / pull request actions. Read-only checkouts
	 * are listed by name and can be made writable; repositories of the
	 * workspace the container does not have can be added.
	 */
	import { Button, GitCard, Icon } from "@yard/shared/ui";
	import type { ContainerRepo } from "./sources.svelte.ts";
	import WorktreeCard from "./WorktreeCard.svelte";

	interface Props {
		workspaceId: string;
		container: { slug: string; title: string };
		repos: ContainerRepo[];
		/** View-only: a viewer, or the runner is offline. Diffs can be read; nothing can be changed. */
		readOnly: boolean;
		toast?: (text: string, tone?: "default" | "error") => void;
		/** Repositories of the workspace this container does not have yet. */
		addable?: { repoId: string; fullName: string }[];
		/** The repository being added or made writable, while that runs. */
		attaching?: string | null;
		/** Adds a repository (`worktree` also makes a read-only one writable). */
		onattach?: (repoId: string, mode: "worktree" | "readonly") => void;
		/** The worktree (its repository's slug) whose conflicts the agent is resolving right now. */
		resolving?: string | null;
		/** "Resolve with the agent" for a worktree. Resolves to whether the agent was asked. */
		onresolve?: (input: { repo: ContainerRepo; files: string[]; inProgress: boolean }) => Promise<boolean>;
		/** A phone: each worktree's commit list and changed files become pickers above the diff. */
		compact?: boolean;
	}

	let { workspaceId, container, repos, readOnly, toast, addable = [], attaching = null, onattach, resolving = null, onresolve, compact = false }: Props = $props();
	const canAttach = $derived(!readOnly && !!onattach);
</script>

<div class="flex flex-col gap-[12px]" data-git-view={container.slug}>
	{#each repos as repo (repo.slug)}
		{#if repo.worktreeRemoved}
			<!-- Cleaned up when the container was done; starting the container again checks it out from the remote. -->
			<GitCard repo={repo.fullName} branch={`${repo.branch}, checkout removed`} additions={repo.additions} deletions={repo.deletions} readonly actionLabel={repo.pr?.state === "merged" ? "Merged" : "Done"} onaction={() => {}} />
		{:else if repo.mode === "worktree"}
			<WorktreeCard {workspaceId} {container} {repo} {readOnly} {toast} resolving={resolving === repo.slug} {onresolve} {compact} />
		{:else}
			<GitCard
				repo={repo.fullName}
				branch={`${repo.branch}, read-only`}
				additions={0}
				deletions={0}
				readonly
				actionLabel={!canAttach ? "Read-only" : attaching === repo.repoId ? "Making writable…" : "Make writable"}
				onaction={() => canAttach && !attaching && onattach?.(repo.repoId, "worktree")}
			/>
		{/if}
	{:else}
		<span class="text-small text-fg-muted">This project has no repositories.</span>
	{/each}
	{#if canAttach && addable.length}
		<div class="flex flex-wrap items-center gap-[6px]" data-git-addable>
			<span class="text-small text-fg-muted">Add a worktree:</span>
			{#each addable as repo (repo.repoId)}
				<Button variant="ghost" size="sm" loading={attaching === repo.repoId} disabled={!!attaching} label={`Add a worktree of ${repo.fullName}`} onclick={() => onattach?.(repo.repoId, "worktree")}><Icon name="plus" size={16} />{repo.fullName}</Button>
			{/each}
		</div>
	{/if}
</div>
