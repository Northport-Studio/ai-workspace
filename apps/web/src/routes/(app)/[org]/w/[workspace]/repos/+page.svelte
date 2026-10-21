<script lang="ts">
	/*
	 * Repositories: every repository connected to the workspace, with what is going on in it (the branch the workspace
	 * reads, open pull requests, the last commit) and what it is used by. A row opens the repository's explorer, can be
	 * pinned, and is dragged onto a doc, a project, the composer or Pinned like any other object.
	 */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { Button, ConfirmDialog, Icon, IconButton, setItemDrag, type WorkRef } from "@yard/shared/ui";
	import { RepoFilesState } from "#lib/files/repo-files.svelte.ts";
	import { repoName } from "#lib/files/repo-nodes.ts";
	import { useFiles } from "#lib/files/context.ts";
	import { RepoData } from "#lib/repos/repo-data.svelte.ts";
	import { openConnectRepos } from "#lib/repos/connect.ts";
	import { repoRef, repoDragItem } from "#lib/repos/refs.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";

	const shell = useShell();
	const session = useSession();
	const workspaceId = $derived(shell.workspace.id);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => shell.setView("repos")));

	const state = untrack(() => new RepoFilesState(shell.workspace.id, useFiles()));
	$effect(() => untrack(() => state.start()));
	const data = untrack(() => new RepoData(() => shell.workspace.id));
	// What each row says about pull requests and the last commit is read once the list is known.
	$effect(() => {
		for (const mount of state.repos) {
			untrack(() => {
				void data.loadPulls(mount.repo.id);
				void data.loadBranches(mount.repo.id);
			});
		}
	});

	const projectsOf = (repoId: string) => session.containers.filter((c) => c.status !== "done" && c.repos.some((r) => r.repoId === repoId)).length;
	async function remove() {
		const result = await state.confirmRemove();
		if (result) shell.toast(result.text, result.ok ? "default" : "error");
	}
</script>

<svelte:head><title>Repositories · {shell.workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="repos">
	<div class="flex flex-none items-center gap-3 border-b border-line bg-bg px-6 py-4 max-sm:px-4 max-sm:py-3">
		<div class="flex min-w-0 flex-1 flex-col gap-0.5">
			<h1 class="m-0 text-h2 font-bold" data-view-bar>Repositories</h1>
			<p class="m-0 text-small text-fg-muted max-sm:hidden">The repositories connected to this workspace. Pin one, or drag it onto a doc, a project or the composer.</p>
		</div>
		{#if shell.canEdit}
			<Button variant="secondary" class="flex-none" onclick={() => void openConnectRepos()}><Icon name="plus" size={16} class="flex-none text-fg-muted" />Add repository</Button>
		{/if}
	</div>
	<div class="min-h-0 flex-1 overflow-y-auto px-6 py-4 max-sm:px-4" data-scroll>
		{#if !state.loaded}
			<p class="m-0 text-small text-fg-muted">Listing repositories…</p>
		{:else if state.error}
			<p class="m-0 text-small text-danger-text">{state.error}</p>
		{:else if state.repos.length === 0}
			<p class="m-0 text-small text-fg-muted" data-repos-empty>No repository is connected yet. Add one and its files, branches and pull requests are here.</p>
		{:else}
			<ul class="m-0 flex list-none flex-col gap-2 p-0" data-repos-list>
				{#each state.repos as mount (mount.repo.id)}
					{@const name = repoName(mount.repo.fullName)}
					{@const ref = repoRef(mount.repo.id, name)}
					{@const pulls = data.pullsOf(mount.repo.id)}
					{@const branches = data.branchesOf(mount.repo.id)}
					{@const last = branches.items.find((b) => b.name === (mount.branch || mount.repo.defaultBranch))}
					{@const projects = projectsOf(mount.repo.id)}
					<li
						class="flex min-w-0 items-center gap-3 rounded-panel border border-line bg-surface px-3 py-2.5"
						draggable="true"
						ondragstart={(event) => setItemDrag(event.dataTransfer, repoDragItem(ref, mount.repo.slug))}
						data-repo-row={mount.repo.slug}
					>
						<Icon name="repo" size={20} class="flex-none text-fg-muted" />
						<a class="flex min-w-0 flex-1 flex-col gap-0.5 text-fg no-underline" href={`${base}/repos/${encodeURIComponent(mount.repo.slug)}`}>
							<span class="truncate text-body font-semibold">{mount.repo.fullName}</span>
							<span class="flex min-w-0 flex-wrap items-center gap-x-3 text-small text-fg-muted">
								<span class="inline-flex items-center gap-1"><Icon name="branch" size={12} />{mount.branch || mount.repo.defaultBranch}</span>
								<span data-repo-pulls>{pulls.loaded ? `${pulls.items.length} open pull request${pulls.items.length === 1 ? "" : "s"}` : "…"}</span>
								{#if last?.subject}<span class="min-w-0 truncate">{last.subject}{last.date ? ` · ${relativeTime(last.date)}` : ""}</span>{/if}
								{#if projects}<span>{projects} project{projects === 1 ? "" : "s"}</span>{/if}
								{#if mount.state !== "ready"}<span>{mount.state === "cloning" ? "Cloning…" : mount.state}</span>{/if}
							</span>
						</a>
						<IconButton label={session.pins.isPinned(ref) ? `Unpin ${name}` : `Pin ${name}`} onclick={() => session.pins.toggle(ref)}>
							<Icon name="pin" size={16} class={session.pins.isPinned(ref) ? "text-accent-text" : "text-fg-muted"} />
						</IconButton>
						{#if shell.canEdit}
							<IconButton label={`Remove ${name} from the workspace`} onclick={() => state.askRemove(mount.repo.slug)}><Icon name="trash" size={16} class="text-fg-muted" /></IconButton>
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</div>
</div>

{#if state.removing}
	{@const name = repoName(state.removing.repo.repo.fullName)}
	<ConfirmDialog
		title={`Remove ${name} from the workspace?`}
		body={`Its copy in the workspace (~/repos/${state.removing.repo.repo.slug}) is deleted. The repository on GitHub is not touched, and its blocks stay where they are. A project that works in it has to be closed first.`}
		confirmLabel="Remove"
		tone="danger"
		busy={state.removing.busy}
		onconfirm={() => void remove()}
		oncancel={() => (state.removing = null)}
	/>
{/if}
