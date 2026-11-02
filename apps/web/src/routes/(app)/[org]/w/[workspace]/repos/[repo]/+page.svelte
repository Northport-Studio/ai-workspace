<script lang="ts">
	/*
	 * A repository's explorer: its files, branches, pull requests and commits, read only. A ref switcher at the top
	 * (`?ref=`) says which branch the references made here name. Every row is a drag source with a reference that
	 * names the repository and the ref (and the path), so what is dropped on a doc or a project stays live.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { FilePreview, FileTree, Icon, IconButton, RepoFileHead, setItemDrag, type WorkRef } from "@yard/shared/ui";
	import MarkdownPictures from "#lib/chat/MarkdownPictures.svelte";
	import "#lib/code/highlight.css";
	import { useFiles } from "#lib/files/context.ts";
	import { RepoFilesState } from "#lib/files/repo-files.svelte.ts";
	import { repoKey, repoName, splitRepoKey } from "#lib/files/repo-nodes.ts";
	import { RepoData } from "#lib/repos/repo-data.svelte.ts";
	import { repoDragItem, repoRef } from "#lib/repos/refs.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { useShell } from "#lib/workspace/shell.ts";

	const shell = useShell();
	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const slug = $derived((page.params as Record<string, string | undefined>).repo ?? "");
	$effect(() => untrack(() => shell.setView("repos")));

	const state = untrack(() => new RepoFilesState(shell.workspace.id, useFiles()));
	$effect(() => untrack(() => state.start()));
	const data = untrack(() => new RepoData(() => shell.workspace.id));

	const mount = $derived(state.repos.find((entry) => entry.repo.slug === slug));
	const name = $derived(mount ? repoName(mount.repo.fullName) : slug);
	const TABS = [
		{ id: "files", label: "Files" },
		{ id: "branches", label: "Branches" },
		{ id: "pulls", label: "Pull requests" },
		{ id: "commits", label: "Commits" },
	] as const;
	const tab = $derived(TABS.find((entry) => entry.id === page.url.searchParams.get("tab"))?.id ?? "files");
	/** The ref the references made here name: the address's, else the branch the workspace reads. */
	const ref = $derived(page.url.searchParams.get("ref") || mount?.branch || mount?.repo.defaultBranch || "");
	const readAt = $derived(mount?.branch || mount?.repo.defaultBranch || "");

	function go(patch: Record<string, string | null>): void {
		const url = new URL(page.url.href);
		for (const [key, value] of Object.entries(patch)) {
			if (value) url.searchParams.set(key, value);
			else url.searchParams.delete(key);
		}
		void goto(`${url.pathname}${url.search}`, { replaceState: true });
	}

	// What each tab reads is read when it is shown.
	$effect(() => {
		const current = mount;
		const shown = tab;
		if (!current) return;
		untrack(() => {
			void data.loadBranches(current.repo.id);
			void data.loadPulls(current.repo.id);
			if (shown === "files") {
				if (!state.open.has(slug)) state.toggle(slug);
			}
			if (shown === "commits") void data.loadCommits(slug);
		});
	});
	$effect(() => {
		void state.markdown;
		untrack(() => void state.highlight());
	});

	const here = $derived(state.nodes.filter((node) => node.path === slug || node.path.startsWith(`${slug}/`)));
	const branches = $derived(data.branchesOf(mount?.repo.id ?? ""));
	const pulls = $derived(data.pullsOf(mount?.repo.id ?? ""));
	const commits = $derived(data.commitsOf(slug));

	const ofRepo = $derived<WorkRef>(repoRef(mount?.repo.id ?? slug, name));
	const branchRef = (branch: string): WorkRef => repoRef(mount!.repo.id, name, { type: "branch", name: branch });
	const pullRef = (pull: { number: number; branch: string }): WorkRef => repoRef(mount!.repo.id, name, { type: "pr", name: pull.branch, number: pull.number });

	/** A file row as a drag: that file of this repository at the ref picked here. */
	function dragFile(path: string, event: DragEvent): void {
		if (!mount) return;
		const file = repoRef(mount.repo.id, name, { type: "branch", name: ref }, path);
		setItemDrag(event.dataTransfer, repoDragItem(file, slug));
	}
	const drag = (item: WorkRef) => (event: DragEvent) => setItemDrag(event.dataTransfer, repoDragItem(item, slug));
	const startWork = (item: WorkRef) => session.work?.start({ mode: "work", refs: [item] });
</script>

<svelte:head><title>{name} · Repositories · {shell.workspace.name} · Yard</title></svelte:head>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="repo" data-repo={slug}>
	<div class="flex flex-none flex-wrap items-center gap-3 border-b border-line bg-bg px-6 py-3 max-sm:px-4">
		<a href={`${base}/repos`} class="inline-flex items-center gap-1 text-small text-fg-muted no-underline hover:text-fg" data-repo-back><Icon name="chevron-left" size={14} />Repositories</a>
		<h1 class="m-0 min-w-0 flex-1 truncate text-h2 font-bold" data-view-bar draggable="true" ondragstart={drag(ofRepo)}>{mount?.repo.fullName ?? slug}</h1>
		{#if mount}
			<label class="inline-flex items-center gap-1.5 text-small text-fg-muted">
				<Icon name="branch" size={14} />
				<select class="h-8 max-w-[220px] rounded-control border border-line bg-surface px-2 text-small text-fg" value={ref} onchange={(event) => go({ ref: event.currentTarget.value === readAt ? null : event.currentTarget.value })} aria-label="Ref" data-repo-ref>
					{#each [...new Set([ref, readAt, ...branches.items.map((b) => b.name)].filter(Boolean))] as branch (branch)}
						<option value={branch}>{branch}</option>
					{/each}
				</select>
			</label>
			<IconButton label={session.pins.isPinned(ofRepo) ? `Unpin ${name}` : `Pin ${name}`} onclick={() => session.pins.toggle(ofRepo)}>
				<Icon name="pin" size={16} class={session.pins.isPinned(ofRepo) ? "text-accent-text" : "text-fg-muted"} />
			</IconButton>
		{/if}
	</div>
	<div class="flex flex-none gap-1 border-b border-line bg-bg px-6 max-sm:px-4" role="tablist" aria-label="Repository">
		{#each TABS as entry (entry.id)}
			<button type="button" role="tab" aria-selected={tab === entry.id} class={["h-9 border-0 border-b-2 bg-transparent px-2 text-small font-medium", tab === entry.id ? "border-accent-text text-fg" : "border-transparent text-fg-muted hover:text-fg"]} onclick={() => go({ tab: entry.id === "files" ? null : entry.id })} data-repo-tab={entry.id}>{entry.label}</button>
		{/each}
	</div>

	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		{#if !state.loaded}
			<p class="m-0 px-6 py-4 text-small text-fg-muted">Loading…</p>
		{:else if !mount}
			<p class="m-0 px-6 py-4 text-small text-fg-muted" data-repo-gone>This repository is not connected to the workspace (any more). <a href={`${base}/repos`}>Back to the list</a>.</p>
		{:else if tab === "files"}
			{#if ref !== readAt}
				<p class="m-0 border-b border-line bg-surface px-6 py-2 text-small text-fg-muted" data-repo-ref-note>The files are read from the workspace's copy at <span class="font-mono">{readAt}</span>. References made here name <span class="font-mono">{ref}</span> and are read at that ref when they are used.</p>
			{/if}
			<div class="flex min-h-0 gap-0 max-md:flex-col">
				<div class="min-w-0 flex-none border-r border-line p-2 md:w-[320px] max-md:border-b max-md:border-r-0" data-repo-files>
					<FileTree
						icons
						label={`${name} files`}
						nodes={here}
						busy={state.busyKey}
						selected={state.current ? state.selectedKey : ""}
						onselect={(key) => state.select(key)}
						ontoggle={(key) => state.toggle(key)}
						ondragrow={(node, event) => dragFile(splitRepoKey(node.path).path, event)}
					/>
				</div>
				<div class="min-w-0 flex-1">
					{#if state.current && state.preview}
						{@const open = state.current}
						{@const preview = state.preview}
						<section class="flex min-h-0 min-w-0 flex-col" aria-label={open.path} data-repo-file={repoKey(slug, open.path)}>
							<RepoFileHead crumbs={open.crumbs} branch={open.branch} href={open.githubUrl} adding={false} onexport={preview.kind === "markdown" && preview.text?.status === "ready" ? (as) => state.exportMarkdown(as) : undefined} />
							{#if preview.kind === "other"}
								<p class="m-0 px-4 py-3 text-small text-fg-muted">There is no preview for this kind of file. It can be opened on GitHub.</p>
							{:else}
								<MarkdownPictures><FilePreview kind={preview.kind} name={open.path} mode="full" src={preview.src} text={preview.text} offline={!shell.runnerOnline} /></MarkdownPictures>
							{/if}
						</section>
					{:else}
						<p class="m-0 px-4 py-4 text-small text-fg-muted">Pick a file to read it. Drag a file onto a doc, a project or the composer to reference it.</p>
					{/if}
				</div>
			</div>
		{:else if tab === "branches"}
			{#if branches.error}<p class="m-0 px-6 py-4 text-small text-danger-text">{branches.error}</p>{/if}
			<ul class="m-0 flex list-none flex-col p-0" data-repo-branches>
				{#each branches.items as branch (branch.name)}
					{@const item = branchRef(branch.name)}
					{@const pull = pulls.items.find((entry) => entry.branch === branch.name)}
					<li class="flex min-w-0 items-center gap-3 border-b border-line px-6 py-2 max-sm:px-4" draggable="true" ondragstart={drag(item)} data-repo-branch={branch.name}>
						<Icon name="branch" size={16} class="flex-none text-fg-muted" />
						<span class="flex min-w-0 flex-1 flex-col">
							<span class="truncate font-mono text-small font-semibold">{branch.name}</span>
							{#if branch.subject}<span class="truncate text-small text-fg-muted">{branch.subject}{branch.date ? ` · ${relativeTime(branch.date)}` : ""}</span>{/if}
						</span>
						{#if branch.name === readAt}<span class="flex-none rounded-full border border-line px-2 text-small text-fg-muted">workspace</span>{/if}
						{#if pull}<span class="flex-none rounded-full border border-line px-2 text-small text-fg-muted">PR #{pull.number}</span>{/if}
						{#each session.containers.filter((c) => c.status !== "done" && c.repos.some((r) => r.repoId === mount.repo.id && r.branch === branch.name)) as project (project.id)}
							<a class="flex-none rounded-full border border-line px-2 text-small text-fg no-underline" href={session.containerHref(project.slug)}>{project.title || project.slug}</a>
						{/each}
						<IconButton label={session.pins.isPinned(item) ? `Unpin ${branch.name}` : `Pin ${branch.name}`} onclick={() => session.pins.toggle(item)}><Icon name="pin" size={14} class={session.pins.isPinned(item) ? "text-accent-text" : "text-fg-muted"} /></IconButton>
						{#if session.work}<IconButton label={`New project from ${branch.name}`} onclick={() => startWork(item)}><Icon name="layers" size={14} class="text-fg-muted" /></IconButton>{/if}
					</li>
				{:else}
					<li class="px-6 py-4 text-small text-fg-muted">{branches.loading ? "Listing branches…" : "No branches."}</li>
				{/each}
			</ul>
		{:else if tab === "pulls"}
			{#if pulls.error}<p class="m-0 px-6 py-4 text-small text-danger-text">{pulls.error}</p>{/if}
			<ul class="m-0 flex list-none flex-col p-0" data-repo-pulls>
				{#each pulls.items as pull (pull.number)}
					{@const item = pullRef(pull)}
					<li class="flex min-w-0 items-center gap-3 border-b border-line px-6 py-2 max-sm:px-4" draggable="true" ondragstart={drag(item)} data-repo-pull={pull.number}>
						<Icon name="pull-request" size={16} class="flex-none text-fg-muted" />
						<span class="flex min-w-0 flex-1 flex-col">
							<a class="truncate text-body font-semibold text-fg no-underline hover:underline" href={pull.url} target="_blank" rel="noreferrer">#{pull.number} {pull.title}</a>
							<span class="truncate text-small text-fg-muted">{pull.branch} → {pull.base}{pull.author ? ` · ${pull.author}` : ""}{pull.draft ? " · draft" : ""} · {relativeTime(pull.updatedAt)}</span>
						</span>
						<IconButton label={session.pins.isPinned(item) ? `Unpin #${pull.number}` : `Pin #${pull.number}`} onclick={() => session.pins.toggle(item)}><Icon name="pin" size={14} class={session.pins.isPinned(item) ? "text-accent-text" : "text-fg-muted"} /></IconButton>
						{#if session.work}<IconButton label={`New project from #${pull.number}`} onclick={() => startWork(item)}><Icon name="layers" size={14} class="text-fg-muted" /></IconButton>{/if}
					</li>
				{:else}
					<li class="px-6 py-4 text-small text-fg-muted">{pulls.loading ? "Listing pull requests…" : "No open pull requests."}</li>
				{/each}
			</ul>
		{:else}
			{#if commits.error}<p class="m-0 px-6 py-4 text-small text-danger-text">{commits.error}</p>{/if}
			<ul class="m-0 flex list-none flex-col p-0" data-repo-commits>
				{#each commits.items as commit (commit.sha)}
					{@const item = repoRef(mount.repo.id, name, { type: "commit", name: commit.sha })}
					<li class="flex min-w-0 items-center gap-3 border-b border-line px-6 py-2 max-sm:px-4" draggable="true" ondragstart={drag({ ...item, label: `${name}@${commit.short}` })} data-repo-commit={commit.short}>
						<Icon name="commit" size={16} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate text-small">{commit.message}</span>
						<span class="flex-none font-mono text-small text-fg-muted">{commit.short}</span>
						<span class="flex-none text-small text-fg-muted">{commit.author} · {relativeTime(commit.date)}</span>
					</li>
				{:else}
					<li class="px-6 py-4 text-small text-fg-muted">{commits.loading ? "Reading commits…" : "No commits since the base branch."}</li>
				{/each}
			</ul>
		{/if}
	</div>
</div>
