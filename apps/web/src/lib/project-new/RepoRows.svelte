<script lang="ts">
	/*
	 * "Attach repos" (plan O5): the org's repos attached so far, each with the branch its worktree takes, a picker that
	 * finds another one, and the template's new repos and forks, which are made from the project's settings once it
	 * exists. Stateless but for the picker.
	 */
	import type { ProjectTemplateRepo } from "@yard/shared/contract";
	import { Badge, Button, Icon, IconButton, Menu, MenuDivider, MenuItem, SearchField } from "@yard/shared/ui";
	import { repoMatches, type RepoRow } from "./new-project.ts";

	interface Props {
		repos: RepoRow[];
		/** The template's repos that are not the org's yet. */
		later?: ProjectTemplateRepo[];
		reposHref: string;
		/** The org's name, for the picker's search ("Find a repo in North"). */
		orgName?: string;

		onattach: (repoId: string, on: boolean) => void;
		onbranch: (repoId: string, branch: string) => void;
	}

	let { repos, later = [], reposHref, orgName = "the org", onattach, onbranch }: Props = $props();

	let pickAt = $state<HTMLElement | null>(null); // ui-state: the picker is open under this button
	let query = $state(""); // ui-state: what the picker is filtered by

	const attached = $derived(repos.filter((r) => r.attached));
	const free = $derived(repos.filter((r) => !r.attached && repoMatches(r, query)));

	function pick(repoId: string) {
		onattach(repoId, true);
		pickAt = null;
		query = "";
	}
</script>

<section class="p-formsec repos" aria-label="Attach repos" data-new-project-repos>
	<div class="p-formsec-head">
		<Icon name="folder-git-2" class="p-i" />Attach repos<small>optional · {attached.length ? `${attached.length} attached` : "none, one or many"}</small>
		{#if repos.length}
			<span class="p-right">
				<Button variant="ghost" size="sm" icon="plus" haspopup="menu" expanded={!!pickAt} onclick={(e) => (pickAt = e.currentTarget as HTMLElement)} data-attach-repo>Attach repo</Button>
			</span>
		{/if}
	</div>
	{#if pickAt}
		<Menu anchor={pickAt} label="Attach a repo" placement="bottom-end" wide onclose={() => ((pickAt = null), (query = ""))} data={{ menu: "m-addrepo" }}>
			<SearchField class="p-menu-search" value={query} onchange={(v) => (query = v)} placeholder="Find a repo in {orgName}" autofocus onsubmit={() => free[0] && pick(free[0].repoId)} />
			{#each free as r (r.repoId)}
				<MenuItem icon="folder-git-2" hint={r.fullName} onselect={() => pick(r.repoId)}>{r.name}</MenuItem>
			{:else}
				<MenuItem disabled>{query ? "No repo matches" : "Every repo is attached"}</MenuItem>
			{/each}
			<MenuDivider />
			<MenuItem icon="plus" hint="Settings" onselect={() => (location.href = reposHref)}>Create a new repo…</MenuItem>
		</Menu>
	{/if}
	{#each later as r, i (i)}
		<div class="p-formrow p-reporow" data-later-repo>
			<span></span>
			<span class="p-mono p-ell">{r.name ?? "repo"}</span>
			<Badge tone={r.kind === "new" ? "success" : "info"}>{r.kind === "new" ? "New repo" : "Fork"}</Badge>
			<span class="p-sm p-c2 p-ell full">{r.kind === "new" ? "Made from the project's settings once it exists" : `Fork ${r.url ?? ""} from the project's settings`}</span>
			<span></span>
		</div>
	{/each}
	{#each attached as r (r.repoId)}
		<div class="p-formrow p-reporow" data-repo={r.name}>
			<Icon name="folder-git-2" class="p-i" />
			<span class="p-mono p-ell" title={r.fullName}>{r.name}</span>
			<span class="p-c3 p-sm p-ell full">{r.fullName}</span>
			<label class="p-input sm"><Icon name="git-branch" class="p-i sm" /><input class="p-mono" value={r.branch} placeholder={r.defaultBranch} aria-label="Branch for {r.name}" oninput={(e) => onbranch(r.repoId, e.currentTarget.value)} /></label>
			<IconButton label="Detach {r.name}" size={20} onclick={() => onattach(r.repoId, false)}><Icon name="x" class="p-i sm" /></IconButton>
		</div>
	{:else}
		{#if !repos.length}
			<p class="p-c3 p-sm empty">The org has no repos yet. <a href={reposHref}>Connect GitHub</a> to attach one; a project works without.</p>
		{:else if !later.length}
			<p class="p-c3 p-sm empty">No repos attached. A project works without; each repo you attach gets a worktree.</p>
		{/if}
	{/each}
</section>

<style>
	.empty {
		margin: 0;
	}
	/* A phone-wide section keeps the name, the branch and ×: owner/name and the template's note go. */
	.repos {
		container-type: inline-size;
	}
	@container (max-width: 420px) {
		.full {
			display: none;
		}
		.repos :global(.p-formrow.p-reporow) {
			grid-template-columns: 18px minmax(0, 1fr) minmax(96px, 1fr) 22px;
		}
	}
</style>
