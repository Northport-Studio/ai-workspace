<script lang="ts">
	/*
	 * Push to main: a direct checkout on the workspace branch, its commits not on origin yet, and the person's button
	 * to push them. Yard never pushes this branch by itself. A refused push (branch protection) says so and what to do
	 * instead. Stateless: everything comes in by props (`PushToMain` in push-to-main.svelte.ts holds it).
	 */
	import { Button, Icon, Spinner } from "@yard/shared/ui";
	import { plural } from "@yard/shared";
	import type { UnpushedCommit } from "./push-to-main.svelte.ts";

	interface Repo {
		slug: string;
		fullName: string;
		branch: string;
	}

	interface Props {
		repos: Repo[];
		/** Commits not on origin yet, per slug; absent while loading. */
		commits: Record<string, UnpushedCommit[]>;
		errors: Record<string, string>;
		refused: Record<string, string>;
		pushing: string | null;
		/** The checkout being moved to a worktree on the project's branch. */
		moving: string | null;
		readonly: boolean;
		onpush: (repo: Repo) => void;
		onmove: (repo: Repo) => void;
	}

	let { repos, commits, errors, refused, pushing, moving, readonly, onpush, onmove }: Props = $props();
</script>

{#each repos as repo (repo.slug)}
	{@const list = commits[repo.slug]}
	<section class="flex flex-col gap-3 border-b border-line px-5 py-4 max-sm:px-4" aria-labelledby={`push-main-${repo.slug}`} data-push-to-main={repo.slug}>
		<div class="flex flex-wrap items-center gap-2">
			<Icon name="git-branch" size={14} class="text-(--text-2)" />
			<h3 id={`push-main-${repo.slug}`} class="m-0 min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-bold">
				<span class="font-mono">{repo.branch}</span> of {repo.fullName}
			</h3>
			{#if list}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-push-to-main-count>{list.length ? `${plural(list.length, "commit")} not pushed` : "Nothing to push"}</span>{/if}
			{#if !readonly}
				<Button size="sm" variant="secondary" disabled={!list?.length || pushing !== null} loading={pushing === repo.slug} onclick={() => onpush(repo)}>Push to {repo.branch}</Button>
			{/if}
		</div>
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">This project works on the workspace branch itself. Yard never pushes it by itself: push these commits when you have looked at them.</p>
		{#if errors[repo.slug]}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text">{errors[repo.slug]}</p>
		{:else if !list}
			<Spinner size={14} />
		{:else if list.length}
			<ul class="m-0 flex list-none flex-col p-0" data-push-to-main-commits>
				{#each list as commit (commit.sha)}
					<li class="flex min-h-8 min-w-0 items-center gap-2 text-(length:--text-sm)/(--lh)">
						<span class="font-mono text-(--text-2)">{commit.short}</span>
						<span class="min-w-0 flex-1 truncate">{commit.message}</span>
						<span class="text-(--text-2) max-sm:hidden">{commit.author}</span>
					</li>
				{/each}
			</ul>
		{/if}
		{#if refused[repo.slug]}
			<div class="flex flex-col gap-2 rounded-(--r-3) border border-danger bg-danger-bg p-3" role="alert" data-push-refused>
				<p class="m-0 text-(length:--text-sm)/(--lh) font-bold text-danger-text">Push was refused</p>
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{refused[repo.slug]}</p>
				<p class="m-0 text-(length:--text-sm)/(--lh)">Move these commits to a branch and open a pull request.</p>
				{#if !readonly}
					<div><Button size="sm" variant="secondary" disabled={pushing !== null || moving !== null} loading={moving === repo.slug} title="The commits move to the project's own branch in a worktree; the repository's checkout goes back to the workspace branch." onclick={() => onmove(repo)}>Move to a branch</Button></div>
				{/if}
			</div>
		{/if}
	</section>
{/each}
