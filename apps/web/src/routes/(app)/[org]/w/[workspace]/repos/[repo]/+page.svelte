<script lang="ts">
	/*
	 * A repository's page: an overview of it in git (open pull requests, pushes to its default branch, open issues,
	 * branches), and a tab for each of those and its files, read only. A ref switcher at the top (`?ref=`) says which
	 * branch the references made here name. Every pull request, branch, issue, push and file is a drag source with a
	 * reference that names the repository and the ref (and the path): it goes into the context box, onto a project, a
	 * doc or the composer, or onto Pinned, and stays live. On the Files tab, ⌘/Ctrl+Shift+F (from any tab) searches the
	 * text of every file; a hit opens its file at that line.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Button, FilePreview, FileTree, Icon, IconButton, OverviewTiles, RepoFileHead, setItemDrag, type WorkRef } from "@yard/shared/ui";
	import MarkdownPictures from "#lib/chat/MarkdownPictures.svelte";
	import { FileSearch } from "#lib/code/file-search.svelte.ts";
	import SearchPanel from "#lib/code/SearchPanel.svelte";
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

	const tree = untrack(() => new RepoFilesState(shell.workspace.id, useFiles()));
	$effect(() => untrack(() => tree.start()));
	const data = untrack(() => new RepoData(() => shell.workspace.id));

	const mount = $derived(tree.repos.find((entry) => entry.repo.slug === slug));

	// The Files tab's side bar: the tree, or a search across the text of every file (⌘/Ctrl+Shift+F).
	let sidebar = $state<"files" | "search">("files");
	/** Bumped to put the caret in the search box again. */
	let searchFocus = $state(0);
	/** The line of the open file a search hit asked for; 0 when the file was opened from the tree. */
	let hitLine = $state(0);
	const finder = $derived(new FileSearch(shell.workspace.id, { scope: "repo", repo: slug }, () => tree.listed(slug)));
	$effect(() => {
		const current = finder;
		return () => current.dispose();
	});

	function openSearch(): void {
		sidebar = "search";
		searchFocus += 1;
		if (tab !== "files") go({ tab: "files" });
	}

	function openHit(path: string, line: number): void {
		tree.select(repoKey(slug, path));
		hitLine = line;
	}

	function pickFile(key: string): void {
		hitLine = 0;
		tree.select(key);
	}

	/** ⌘/Ctrl+Shift+F anywhere on the page, unless something on it took the key first. */
	function keydown(event: KeyboardEvent): void {
		if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey || event.defaultPrevented || event.key.toLowerCase() !== "f" || !mount) return;
		event.preventDefault();
		openSearch();
	}
	const name = $derived(mount ? repoName(mount.repo.fullName) : slug);
	const TABS = [
		{ id: "overview", label: "Overview", icon: "home" },
		{ id: "files", label: "Files", icon: "folder" },
		{ id: "pulls", label: "Pull requests", icon: "git-pull-request" },
		{ id: "branches", label: "Branches", icon: "git-branch" },
		{ id: "issues", label: "Issues", icon: "circle-dot" },
		{ id: "pushes", label: "Pushes to main", icon: "git-commit-horizontal" },
	] as const;
	type TabId = (typeof TABS)[number]["id"];
	/** The tab of the address; the old `commits` tab is Pushes to main now. */
	const tab = $derived.by<TabId>(() => {
		const asked = page.url.searchParams.get("tab");
		if (asked === "commits") return "pushes";
		return TABS.find((entry) => entry.id === asked)?.id ?? "overview";
	});
	/** The Files tab is a split of its own, its tree and its file each scrolling, so the page around it does not scroll. */
	const filesTab = $derived(tab === "files" && tree.loaded && !!mount);
	/** The ref the references made here name: the address's, else the branch the workspace reads. */
	const ref = $derived(page.url.searchParams.get("ref") || mount?.branch || mount?.repo.defaultBranch || "");
	const readAt = $derived(mount?.branch || mount?.repo.defaultBranch || "");
	/** The default branch: what Pushes to main lists. */
	const main = $derived(mount?.repo.defaultBranch || "main");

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
			void data.loadIssues(current.repo.id);
			void data.loadPushes(slug, main);
			if (shown === "files") {
				if (!tree.open.has(slug)) tree.toggle(slug);
			}
		});
	});
	$effect(() => {
		void tree.markdown;
		untrack(() => void tree.highlight());
	});

	const here = $derived(tree.nodes.filter((node) => node.path === slug || node.path.startsWith(`${slug}/`)));
	const branches = $derived(data.branchesOf(mount?.repo.id ?? ""));
	const pulls = $derived(data.pullsOf(mount?.repo.id ?? ""));
	const pushes = $derived(data.pushesOf(slug, main));
	const issues = $derived(data.issuesOf(mount?.repo.id ?? ""));
	/** The shown label of a tab: Pushes to `main` names the default branch. */
	const tabLabel = (id: TabId, label: string) => (id === "pushes" ? `Pushes to ${main}` : label);
	const tabCount = (id: TabId): number | null => (id === "pulls" ? (pulls.loaded ? pulls.items.length : null) : id === "branches" ? (branches.loaded ? branches.items.length : null) : id === "issues" ? (issues.loaded && !issues.unavailable ? issues.items.length : null) : null);
	const today = $derived(pushes.items.filter((commit) => Date.now() - Date.parse(commit.date) < 24 * 60 * 60 * 1000).length);
	const tiles = $derived([
		{ id: "pulls", count: pulls.items.length, label: pulls.items.length === 1 ? "open pull request" : "open pull requests", href: `?tab=pulls` },
		{ id: "branches", count: branches.items.length, label: branches.items.length === 1 ? "branch" : "branches", href: `?tab=branches` },
		{ id: "issues", count: issues.items.length, label: issues.unavailable ? "issues (no GitHub access)" : issues.items.length === 1 ? "open issue" : "open issues", href: `?tab=issues` },
		{ id: "pushes", count: today, label: `pushes to ${main} today`, href: `?tab=pushes` },
	]);
	/** The pull request that pushed a commit to the default branch, read from its subject ("… (#444)"). */
	const pullOfCommit = (message: string): string | null => message.match(/\(#(\d+)\)\s*$/)?.[1] ?? message.match(/^Merge pull request #(\d+)/)?.[1] ?? null;

	const ofRepo = $derived<WorkRef>(repoRef(mount?.repo.id ?? slug, name));
	const branchRef = (branch: string): WorkRef => repoRef(mount!.repo.id, name, { type: "branch", name: branch });
	const pullRef = (pull: { number: number; branch: string; title?: string }): WorkRef => ({ ...repoRef(mount!.repo.id, name, { type: "pr", name: pull.branch, number: pull.number }), ...(pull.title ? { label: `#${pull.number} ${pull.title}` } : {}) });
	const issueRef = (issue: { number: number; title: string }): WorkRef => ({ ...repoRef(mount!.repo.id, name, { type: "issue", name: String(issue.number), number: issue.number }), label: `#${issue.number} ${issue.title}` });
	const commitRef = (commit: { sha: string; short: string }): WorkRef => ({ ...repoRef(mount!.repo.id, name, { type: "commit", name: commit.sha }), label: `${name}@${commit.short}` });
	const toContext = (item: WorkRef) => session.work?.gather([item]);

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
<svelte:window onkeydown={keydown} />

{#snippet sideTab(which: "files" | "search", icon: "folder" | "search", label: string, keys: string)}
	<button
		type="button"
		role="tab"
		aria-selected={sidebar === which}
		title={keys ? `${label} (${keys})` : label}
		class={["flex h-8 items-center gap-1.5 rounded-(--r-2) border-none px-2 font-sans text-(length:--text-sm)/(--lh) font-medium", sidebar === which ? "bg-(--press) text-fg" : "bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg"]}
		onclick={() => (which === "search" ? openSearch() : (sidebar = "files"))}
		data-repo-side={which}
	>
		<Icon name={icon} size={16} />{label}
	</button>
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="repo" data-repo={slug}>
	<div class="flex flex-none flex-wrap items-center gap-3 border-b border-line bg-bg px-6 py-3 max-sm:px-4 pane-compact:flex-nowrap pane-compact:gap-2 pane-compact:px-3! pane-compact:py-1.5" data-repo-head>
		<a href={`${base}/repos`} class="inline-flex items-center gap-1 text-(length:--text-sm)/(--lh) text-(--text-2) no-underline hover:text-fg" data-repo-back><Icon name="book-marked" size={14} /><span class="pane-compact:sr-only">Repositories</span></a>
		<h1 class="m-0 min-w-0 flex-1 truncate text-h2 font-bold pane-compact:text-(length:--text-md)/(--lh)" data-view-bar draggable="true" ondragstart={drag(ofRepo)}>{mount?.repo.fullName ?? slug}</h1>
		{#if mount}
			<label class="inline-flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
				<Icon name="git-branch" size={14} />
				<select class="h-8 max-w-[220px] pane-compact:max-w-28 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-fg" value={ref} onchange={(event) => go({ ref: event.currentTarget.value === readAt ? null : event.currentTarget.value })} aria-label="Ref" data-repo-ref>
					{#each [...new Set([ref, readAt, ...branches.items.map((b) => b.name)].filter(Boolean))] as branch (branch)}
						<option value={branch}>{branch}</option>
					{/each}
				</select>
			</label>
			<Button variant="secondary" size="sm" href={`https://github.com/${mount.repo.fullName}`} external><Icon name="github" size={14} /><span class="pane-compact:sr-only">Open on GitHub</span></Button>
			<IconButton label={session.pins.isPinned(ofRepo) ? `Unpin ${name}` : `Pin ${name}`} onclick={() => session.pins.toggle(ofRepo)}>
				<Icon name="pin" size={16} class={session.pins.isPinned(ofRepo) ? "text-accent-text" : "text-(--text-2)"} />
			</IconButton>
		{/if}
	</div>
	<div class="flex flex-none gap-1 overflow-x-auto border-b border-line bg-bg px-6 max-sm:px-4 pane-compact:px-3" role="tablist" aria-label="Repository">
		{#each TABS as entry (entry.id)}
			{@const count = tabCount(entry.id)}
			<button type="button" role="tab" aria-selected={tab === entry.id} class={["flex h-10 flex-none items-center gap-1.5 border-0 border-b-2 bg-transparent px-2 text-(length:--text-sm)/(--lh) font-medium max-sm:h-11", tab === entry.id ? "border-accent-text text-fg" : "border-transparent text-(--text-2) hover:text-fg"]} onclick={() => go({ tab: entry.id === "overview" ? null : entry.id })} data-repo-tab={entry.id}>
				<Icon name={entry.icon} size={14} class="flex-none" />{tabLabel(entry.id, entry.label)}{#if count !== null}<span class="font-normal text-(--text-2)">{count}</span>{/if}
			</button>
		{/each}
	</div>

	<!-- The Files tab fills this area and scrolls its tree and its file each on its own; the other tabs scroll here. -->
	<div class={["min-h-0 flex-1", filesTab ? "flex flex-col overflow-hidden" : "overflow-y-auto"]} data-scroll={filesTab ? undefined : ""}>
		{#if !tree.loaded}
			<p class="m-0 px-6 py-4 text-(length:--text-sm)/(--lh) text-(--text-2)">Loading…</p>
		{:else if !mount}
			<p class="m-0 px-6 py-4 text-(length:--text-sm)/(--lh) text-(--text-2)" data-repo-gone>This repository is not connected to the workspace (any more). <a href={`${base}/repos`}>Back to the list</a>.</p>
		{:else if tab === "files"}
			{#if ref !== readAt}
				<p class="m-0 flex-none border-b border-line bg-(--panel) px-6 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-repo-ref-note>The files are read from the workspace's copy at <span class="font-mono">{readAt}</span>. References made here name <span class="font-mono">{ref}</span> and are read at that ref when they are used.</p>
			{/if}
			<div class="flex min-h-0 flex-1 gap-0 max-md:flex-col">
				<div class="flex min-h-0 min-w-0 flex-none flex-col border-r border-line md:w-[320px] max-md:max-h-[40%] max-md:border-b max-md:border-r-0">
					<div class="flex flex-none items-center gap-0.5 border-b border-line px-1.5 py-1" role="tablist" aria-label="Side bar">
						{@render sideTab("files", "folder", "Files", "")}
						{@render sideTab("search", "search", "Search", "⌘/Ctrl+Shift+F")}
					</div>
					{#if sidebar === "search"}
						<SearchPanel
							query={finder.query}
							searchedFor={finder.searchedFor}
							results={finder.results}
							searching={finder.searching}
							error={finder.error}
							truncated={finder.truncated}
							focus={searchFocus}
							oninput={(value) => finder.type(value)}
							onsubmit={() => void finder.run()}
							onopen={openHit}
						/>
					{:else}
						<div class="min-h-0 flex-1 overflow-y-auto p-2" data-scroll data-repo-files>
							<FileTree
								icons
								label={`${name} files`}
								nodes={here}
								busy={tree.busyKey}
								selected={tree.current ? tree.selectedKey : ""}
								onselect={pickFile}
								ontoggle={(key) => tree.toggle(key)}
								ondragrow={(node, event) => dragFile(splitRepoKey(node.path).path, event)}
							/>
						</div>
					{/if}
				</div>
				<div class="flex min-h-0 min-w-0 flex-1 flex-col">
					{#if tree.current && tree.preview}
						{@const open = tree.current}
						{@const preview = tree.preview}
						<section class="flex min-h-0 min-w-0 flex-1 flex-col" aria-label={open.path} data-repo-file={repoKey(slug, open.path)}>
							<RepoFileHead crumbs={open.crumbs} branch={open.branch} href={open.githubUrl} adding={false} onexport={preview.kind === "markdown" && preview.text?.status === "ready" ? (as) => tree.exportMarkdown(as) : undefined} />
							{#if preview.kind === "other"}
								<p class="m-0 px-4 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">There is no preview for this kind of file. It can be opened on GitHub.</p>
							{:else}
								<MarkdownPictures><FilePreview kind={preview.kind} name={open.path} mode="full" src={preview.src} text={preview.text} offline={!shell.runnerOnline} line={hitLine} /></MarkdownPictures>
							{/if}
						</section>
					{:else}
						<p class="m-0 px-4 py-4 text-(length:--text-sm)/(--lh) text-(--text-2)">Pick a file to read it, or search the text of every file (⌘/Ctrl+Shift+F). Drag a file onto a doc, a project or the composer to reference it.</p>
					{/if}
				</div>
			</div>
		{:else if tab === "overview"}
			<div class="flex flex-col gap-4 px-6 py-4 max-sm:px-4" data-repo-overview>
				<p class="m-0 flex items-center gap-2 rounded-(--r-3) bg-accent-subtle px-3 py-2 text-(length:--text-sm)/(--lh) text-fg" data-repo-hint><Icon name="grip-vertical" size={14} class="flex-none text-(--text-2)" />Every pull request, branch, issue and push here is a context item: drag it onto a project, a doc or the composer, or pin it.</p>
				<OverviewTiles {tiles} onnavigate={(href) => go({ tab: new URLSearchParams(href.slice(1)).get("tab") })} />
				<div class="grid grid-cols-2 gap-4 max-lg:grid-cols-1">
					<div class="flex min-w-0 flex-col gap-4">
						{@render card("pulls", "Pull requests", "git-pull-request", pulls.loaded ? `${pulls.items.length} open` : "", pulls.items.slice(0, 5), pullRow, pulls.loading ? "Listing pull requests…" : pulls.error ?? "No open pull requests.")}
						{@render card("issues", "Issues", "circle-dot", issues.loaded && !issues.unavailable ? `${issues.items.length} open` : "", issues.items.slice(0, 5), issueRow, issues.loading ? "Listing issues…" : issues.unavailable ? "Connect GitHub to list its issues." : issues.error ?? "No open issues.")}
					</div>
					<div class="flex min-w-0 flex-col gap-4">
						{@render card("pushes", `Recent pushes to ${main}`, "git-commit-horizontal", "", pushes.items.slice(0, 5), pushRow, pushes.loading ? "Reading the pushes…" : pushes.error ?? `No pushes to ${main} yet.`)}
						{@render card("branches", "Branches", "git-branch", branches.loaded ? String(branches.items.length) : "", branches.items.slice(0, 5), branchRow, branches.loading ? "Listing branches…" : branches.error ?? "No branches.")}
					</div>
				</div>
			</div>
		{:else if tab === "branches"}
			{@render list("branches", branches.items, branchRow, branches.loading ? "Listing branches…" : branches.error ?? "No branches.")}
		{:else if tab === "pulls"}
			{@render list("pulls", pulls.items, pullRow, pulls.loading ? "Listing pull requests…" : pulls.error ?? "No open pull requests.")}
		{:else if tab === "issues"}
			{@render list("issues", issues.items, issueRow, issues.loading ? "Listing issues…" : issues.unavailable ? "Yard cannot read this repository on GitHub: connect GitHub under Account to list its issues." : issues.error ?? "No open issues.")}
		{:else}
			{@render list("pushes", pushes.items, pushRow, pushes.loading ? "Reading the pushes…" : pushes.error ?? `No pushes to ${main} yet.`)}
		{/if}
	</div>
</div>

<!-- A list of one kind, full width (a tab), or the first rows of it in a card (the overview). -->
{#snippet list<T>(id: string, items: T[], row: import("svelte").Snippet<[T]>, empty: string)}
	<ul class="m-0 flex list-none flex-col p-0" data-repo-list={id}>
		{#each items as item, at (at)}{@render row(item)}{:else}<li class="px-6 py-4 text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:px-4">{empty}</li>{/each}
	</ul>
{/snippet}

{#snippet card<T>(id: string, title: string, icon: "git-pull-request" | "circle-dot" | "git-commit-horizontal" | "git-branch", aside: string, items: T[], row: import("svelte").Snippet<[T]>, empty: string)}
	<section class="flex min-w-0 flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel)" aria-label={title} data-repo-card={id}>
		<header class="flex h-11 flex-none items-center gap-2 border-b border-line px-3">
			<Icon name={icon} size={14} class="flex-none text-(--text-2)" />
			<h2 class="m-0 min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold">{title}</h2>
			{#if aside}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{aside}</span>{/if}
			<span class="flex-1"></span>
			<button type="button" class="flex-none border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text hover:underline" data-repo-card-all={id} onclick={() => go({ tab: id })}>All</button>
		</header>
		<ul class="m-0 flex list-none flex-col p-0 [&>li]:px-3 [&>li:last-child]:border-b-0">
			{#each items as item, at (at)}{@render row(item)}{:else}<li class="py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">{empty}</li>{/each}
		</ul>
	</section>
{/snippet}

<!-- What every row ends with: pin it, add it to the context box, start a project from it. -->
{#snippet rowActions(item: WorkRef, what: string, start: boolean)}
	<IconButton label={session.pins.isPinned(item) ? `Unpin ${what}` : `Pin ${what}`} size={28} onclick={() => session.pins.toggle(item)}><Icon name="pin" size={14} class={session.pins.isPinned(item) ? "text-accent-text" : "text-(--text-2)"} /></IconButton>
	{#if session.work && session.canEdit}<span class="flex" data-repo-to-context><IconButton label={`Add ${what} to your context`} size={28} onclick={() => toContext(item)}><Icon name="paperclip" size={14} class="text-(--text-2)" /></IconButton></span>{/if}
	{#if start && session.work}<IconButton label={`New project from ${what}`} size={28} onclick={() => startWork(item)}><Icon name="layers" size={14} class="text-(--text-2)" /></IconButton>{/if}
{/snippet}

{#snippet grip()}<span class="flex flex-none cursor-grab text-(--text-2)" aria-hidden="true"><Icon name="grip-vertical" size={12} /></span>{/snippet}

{#snippet pullRow(pull: (typeof pulls.items)[number])}
	{@const item = pullRef(pull)}
	<li class="flex min-w-0 items-center gap-3 border-b border-line px-6 py-2 max-sm:px-4" draggable="true" ondragstart={drag(item)} data-repo-pull={pull.number}>
		{@render grip()}
		<Icon name="git-pull-request" size={16} class="flex-none text-ok-text" />
		<span class="flex min-w-0 flex-1 flex-col">
			<a class="truncate text-(length:--text-md)/(--lh) font-semibold text-fg no-underline hover:underline" href={pull.url} target="_blank" rel="noreferrer">#{pull.number} {pull.title}</a>
			<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{pull.branch} → {pull.base}{pull.author ? ` · ${pull.author}` : ""} · {relativeTime(pull.updatedAt)}</span>
		</span>
		{#if pull.draft}<span class="flex-none rounded-full border border-line px-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-repo-badge="draft">Draft</span>
		{:else if pull.checks === "failure"}<span class="flex-none rounded-full bg-danger-bg px-2 text-(length:--text-sm)/(--lh) text-danger-text" data-repo-badge="failing">Checks failing</span>
		{:else if pull.checks === "success"}<span class="flex-none rounded-full bg-ok-bg px-2 text-(length:--text-sm)/(--lh) text-ok-text" data-repo-badge="passed">Checks passed</span>
		{:else if pull.checks === "pending"}<span class="flex-none rounded-full bg-warn-bg px-2 text-(length:--text-sm)/(--lh) text-warn-text" data-repo-badge="pending">Checks running</span>{/if}
		{@render rowActions(item, `#${pull.number}`, true)}
	</li>
{/snippet}

{#snippet issueRow(issue: (typeof issues.items)[number])}
	{@const item = issueRef(issue)}
	<li class="flex min-w-0 items-center gap-3 border-b border-line px-6 py-2 max-sm:px-4" draggable="true" ondragstart={drag(item)} data-repo-issue={issue.number}>
		{@render grip()}
		<Icon name="circle-dot" size={16} class="flex-none text-ok-text" />
		<span class="flex min-w-0 flex-1 flex-col">
			<a class="truncate text-(length:--text-md)/(--lh) text-fg no-underline hover:underline" href={issue.url} target="_blank" rel="noreferrer"><span class="font-semibold">#{issue.number}</span> {issue.title}</a>
			<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{issue.author ?? "someone"} · {relativeTime(issue.updatedAt)}</span>
		</span>
		{#if issue.labels[0]}<span class="max-w-[140px] flex-none truncate rounded-full border border-line px-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-repo-badge="label">{issue.labels[0].name}</span>{/if}
		{@render rowActions(item, `#${issue.number}`, false)}
	</li>
{/snippet}

{#snippet pushRow(commit: (typeof pushes.items)[number])}
	{@const item = commitRef(commit)}
	{@const pull = pullOfCommit(commit.message)}
	<li class="flex min-w-0 items-center gap-3 border-b border-line px-6 py-2 max-sm:px-4" draggable="true" ondragstart={drag(item)} data-repo-commit={commit.short}>
		{@render grip()}
		<span class="flex-none font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{commit.short}</span>
		<span class="flex min-w-0 flex-1 flex-col">
			<span class="truncate text-(length:--text-md)/(--lh)">{commit.message.replace(/\s*\(#\d+\)\s*$/, "")}</span>
			<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{commit.author} · {relativeTime(commit.date)}{pull ? ` · #${pull}` : ""}</span>
		</span>
		{@render rowActions(item, commit.short, false)}
	</li>
{/snippet}

{#snippet branchRow(branch: (typeof branches.items)[number])}
	{@const item = branchRef(branch.name)}
	{@const pull = pulls.items.find((entry) => entry.branch === branch.name)}
	<li class="flex min-w-0 items-center gap-3 border-b border-line px-6 py-2 max-sm:px-4" draggable="true" ondragstart={drag(item)} data-repo-branch={branch.name}>
		{@render grip()}
		<Icon name="git-branch" size={16} class="flex-none text-(--text-2)" />
		<span class="flex min-w-0 flex-1 flex-col">
			<span class="truncate font-mono text-(length:--text-sm)/(--lh) font-semibold">{branch.name}</span>
			{#if branch.subject || branch.commit}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{branch.commit ? branch.commit.slice(0, 7) : ""}{branch.subject ? ` ${branch.subject}` : ""}{branch.date ? ` · ${relativeTime(branch.date)}` : ""}</span>{/if}
		</span>
		{#if branch.name === main}<span class="flex-none rounded-full border border-line px-2 text-(length:--text-sm)/(--lh) text-(--text-2)">default</span>{/if}
		{#if branch.name === readAt && readAt !== main}<span class="flex-none rounded-full border border-line px-2 text-(length:--text-sm)/(--lh) text-(--text-2)">workspace</span>{/if}
		{#if pull}<span class="flex-none rounded-full border border-line px-2 text-(length:--text-sm)/(--lh) text-(--text-2)">PR #{pull.number}</span>{/if}
		{#each session.containers.filter((c) => c.status !== "done" && c.repos.some((r) => r.repoId === mount?.repo.id && r.branch === branch.name)) as project (project.id)}
			<a class="flex-none rounded-full border border-line px-2 text-(length:--text-sm)/(--lh) text-fg no-underline" href={session.containerHref(project.slug)}>{project.title || project.slug}</a>
		{/each}
		{@render rowActions(item, branch.name, true)}
	</li>
{/snippet}
