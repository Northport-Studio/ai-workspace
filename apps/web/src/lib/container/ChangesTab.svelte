<script lang="ts">
	/*
	 * The Changes tab of a project's page: where its branches are on the way to merged (the Git ladder in one line),
	 * Git | Review digest, the pull requests of its worktrees, then Git (`git`: the app's Git view, with its commits,
	 * changed files and diff) or the review digest (`digestView`). Pushing and opening pull requests stay the header's
	 * next step (`SpecActions`).
	 */
	import type { Snippet } from "svelte";
	import { Icon, Status } from "@yard/shared/ui";
	import type { ContainerRepoDto } from "#lib/state/containers.svelte.ts";
	import { worktreeLine, type GitLadderStep } from "./project-page.ts";

	interface Props {
		ladder: GitLadderStep[];
		repos: ContainerRepoDto[];
		/** The review digest shows instead of Git. */
		digest: boolean;
		gitHref: string;
		digestHref: string;
		phone: boolean;
		git: Snippet;
		digestView: Snippet;
	}

	let { ladder, repos, digest, gitHref, digestHref, phone, git, digestView }: Props = $props();

	const STEP = { commit: "Commit", push: "Push", pr: "Open PR", merge: "Merge" } as const;
	/** The worktrees with a pull request, or pushed: what the Pull requests card lists. */
	const pulls = $derived(repos.filter((repo) => repo.mode === "worktree" && (repo.pr || repo.pushed)));
	const SWITCH = "inline-flex min-h-8 items-center gap-1.5 rounded-control px-2.5 text-small font-medium text-fg-muted no-underline hover:text-fg aria-[current=page]:bg-surface aria-[current=page]:text-fg aria-[current=page]:shadow-sm max-sm:min-h-11";
</script>

<div class="flex min-w-0 flex-col gap-4" data-changes-tab={digest ? "digest" : "git"}>
	<div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
		{#if ladder.length > 0}
			<div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1" data-git-ladder-strip>
				<span class="text-body font-bold text-fg">Steps to merged</span>
				{#each ladder as step, i (step.id)}
					{#if i > 0 && !phone}<span class="h-px w-4 bg-line-strong" aria-hidden="true"></span>{/if}
					<span class={["inline-flex items-center gap-1.5 text-small", step.state === "current" ? "font-bold text-fg" : step.state === "done" ? "text-fg" : "text-fg-muted"]} title={`${step.title}: ${step.sub}`} aria-current={step.state === "current" ? "step" : undefined} data-git-step={step.id} data-step-state={step.state}>
						<Icon name={step.state === "done" ? "check-circle" : "circle"} size={16} class={step.state === "done" ? "text-ok-text" : step.state === "current" ? "text-fg" : "text-fg-muted"} />{STEP[step.id]}
					</span>
				{/each}
			</div>
		{:else}
			<span class="flex-1"></span>
		{/if}
		<nav aria-label="Changes view" class="flex flex-none items-center gap-0.5 rounded-control border border-line bg-bg-subtle p-0.5" data-changes-switch>
			<a href={gitHref} class={SWITCH} aria-current={digest ? undefined : "page"}><Icon name="branch" size={16} />Git</a>
			<a href={digestHref} class={SWITCH} aria-current={digest ? "page" : undefined}>Review digest</a>
		</nav>
	</div>

	{#if pulls.length > 0}
		<section class="flex min-w-0 flex-col rounded-panel border border-line bg-surface" aria-label="Pull requests" data-changes-pulls={pulls.length}>
			<div class="flex min-h-11 items-center gap-2 border-b border-line py-1 pl-4 pr-4">
				<h2 class="m-0 min-w-0 flex-1 text-body font-bold text-fg">Pull requests</h2>
				<span class="text-small text-fg-muted">{pulls.filter((repo) => repo.pr?.state === "open").length} open</span>
			</div>
			{#each pulls as repo (repo.slug)}
				{@const line = worktreeLine(repo)}
				<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2 last:border-b-0" data-changes-pull={repo.slug}>
					<Icon name={repo.pr ? "pull-request" : "branch"} size={18} class="flex-none text-fg-muted" />
					<span class="flex min-w-0 flex-1 basis-[220px] flex-col">
						<span class="text-body font-medium text-fg [overflow-wrap:anywhere]">{repo.pr ? `#${repo.pr.number} ${repo.fullName}` : repo.fullName}</span>
						<span class="text-small text-fg-muted [overflow-wrap:anywhere]"><span class="font-mono">{repo.branch}</span>{repo.pr ? "" : ", pushed, no pull request"}</span>
					</span>
					{#if line.pr}<Status label={line.pr.label} tone={line.pr.tone} />{/if}
					{#if line.pr}<a href={line.pr.url} target="_blank" rel="noopener noreferrer" class="inline-flex min-h-6 items-center text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11">Open on GitHub</a>{/if}
				</div>
			{/each}
		</section>
	{/if}

	{#if digest}{@render digestView()}{:else}{@render git()}{/if}
</div>
