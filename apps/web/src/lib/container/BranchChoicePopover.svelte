<script lang="ts">
	/*
	 * Where a new project starts in one repository: a new branch (from the workspace's, or another), or an existing
	 * one worked on as it is. Hung from a repository's chip in the work composer, or its row in the create dialog,
	 * while `choices.open` names it.
	 */
	import { Icon, Popover, ProjectBranchChoice } from "@yard/shared/ui";
	import { branchTags } from "#lib/canvas/repo-branch-tags.ts";
	import type { sourcesOf } from "#lib/code/sources.svelte.ts";
	import type { BranchChoices } from "./branch-choice.svelte.ts";

	interface Props {
		choices: BranchChoices;
		sources: ReturnType<typeof sourcesOf>;
		placement?: "top-start" | "bottom-start";
	}

	let { choices, sources, placement = "top-start" }: Props = $props();
</script>

{#if choices.open}
	{@const open = choices.open}
	{@const mounted = sources.repos.find((entry) => entry.repo.id === open.repoId)}
	{@const choice = choices.of(open.repoId)}
	{@const list = choices.list(open.repoId)}
	{@const projectBranches = sources.containers.flatMap((c) => (c.closedAt ? [] : c.repos.filter((r) => r.repoId === open.repoId && r.mode === "worktree" && !r.worktreeRemoved).map((r) => r.branch)))}
	<Popover anchor={open.anchor} {placement} width={380} padding={0} maxHeight={480} label="Where the project starts" onclose={() => (choices.open = null)}>
		<div class="flex flex-col" data-request-branch-popover={open.repoId}>
			<div class="flex flex-col border-b border-line px-3 py-2">
				<span class="text-body font-semibold text-fg">Where the project starts</span>
				<span class="truncate font-mono text-small text-fg-muted">{mounted?.repo.fullName ?? ""}</span>
			</div>
			<ProjectBranchChoice
				kinds={["new", "existing"]}
				defaultBranch={mounted?.branch ?? "main"}
				kind={choice.kind}
				branch={choice.kind === "new" ? "" : choice.branch}
				branches={choices.matching(open.repoId)}
				details={list.details}
				tags={branchTags({ names: list.names, defaultBranch: mounted?.repo.defaultBranch, pulls: list.pulls, projects: projectBranches })}
				loading={list.loading}
				error={list.error}
				query={choices.query}
				onquery={(value) => (choices.query = value)}
				onkind={(kind) => {
					choices.setKind(open.repoId, kind);
					if (kind === "new") choices.open = null;
				}}
				onpick={(name) => choices.pick(open.repoId, name)}
			/>
			{#if mounted}
				<p class="m-0 flex gap-2 border-t border-line px-3 py-2 text-small text-fg-muted" data-request-branch-into>
					<Icon name="merge" size={14} class="mt-0.5 flex-none" /><span>Either way, the pull request goes into <span class="font-mono text-fg">{mounted.branch || mounted.repo.defaultBranch}</span>, the main branch.</span>
				</p>
			{/if}
		</div>
	</Popover>
{/if}
