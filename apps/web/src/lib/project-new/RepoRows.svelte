<script lang="ts">
	/*
	 * "Attach repos" (plan O5): the org's repos, each ticked to attach with the branch its worktree takes, and the
	 * template's new repos and forks, which are made from the project's settings once it exists. Stateless.
	 */
	import type { ProjectTemplateRepo } from "@yard/shared/contract";
	import { Badge, Icon } from "@yard/shared/ui";
	import type { RepoRow } from "./new-project.ts";

	interface Props {
		repos: RepoRow[];
		/** The template's repos that are not the org's yet. */
		later?: ProjectTemplateRepo[];
		reposHref: string;
		onattach: (repoId: string, on: boolean) => void;
		onbranch: (repoId: string, branch: string) => void;
	}

	let { repos, later = [], reposHref, onattach, onbranch }: Props = $props();
	const attached = $derived(repos.filter((r) => r.attached).length);
</script>

<section class="p-formsec" aria-label="Attach repos" data-new-project-repos>
	<div class="p-formsec-head">
		<Icon name="folder-git-2" class="p-i" />Attach repos<small>optional · {attached ? `${attached} attached` : "none, one or many"}</small>
	</div>
	{#each later as r, i (i)}
		<div class="p-formrow p-reporow" data-later-repo>
			<span></span>
			<span class="p-mono p-ell">{r.name ?? "repo"}</span>
			<Badge tone={r.kind === "new" ? "success" : "info"}>{r.kind === "new" ? "New repo" : "Fork"}</Badge>
			<span class="p-sm p-c2 p-ell">{r.kind === "new" ? "Made from the project's settings once it exists" : `Fork ${r.url ?? ""} from the project's settings`}</span>
			<span></span>
		</div>
	{/each}
	{#each repos as r (r.repoId)}
		<div class={["p-formrow p-reporow", !r.attached && "off"]} data-repo={r.name}>
			<label class="p-check"><input type="checkbox" checked={r.attached} aria-label={r.name} onchange={(e) => onattach(r.repoId, e.currentTarget.checked)} /><span class={["p-box", r.attached && "on"]}></span></label>
			<span class="p-mono p-ell" title={r.fullName}>{r.name}</span>
			<span class="p-c3 p-sm p-ell">{r.fullName}</span>
			{#if r.attached}
				<label class="p-input sm"><Icon name="git-branch" class="p-i sm" /><input class="p-mono" value={r.branch} placeholder={r.defaultBranch} aria-label="Branch for {r.name}" oninput={(e) => onbranch(r.repoId, e.currentTarget.value)} /></label>
			{:else}
				<span class="p-sm p-c3">Not attached</span>
			{/if}
			<span></span>
		</div>
	{:else}
		<p class="p-c3 p-sm empty">The org has no repos yet. <a href={reposHref}>Connect GitHub</a> to attach one; a project works without.</p>
	{/each}
</section>

<style>
	.empty {
		margin: 0;
	}
</style>
