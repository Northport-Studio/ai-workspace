<script lang="ts">
	/*
	 * Search: everything in the workspace, filtered by kind like Files (Files is this list with the "Files" kinds). The
	 * palette's ⌘↵ / Ctrl+↵ opens it with what was typed. Code in repositories is the "Code" filter, which runs the grep
	 * the code views use, only when asked. A row's Linked count opens its Linked panel beside the list.
	 */
	import { untrack } from "svelte";
	import { goto, replaceState } from "$app/navigation";
	import { page } from "$app/state";
	import type { SearchResult } from "@yard/shared/contract";
	import { Button, PageHeader, TextField, cx } from "@yard/shared/ui";
	import ResultLinked from "#lib/search/ResultLinked.svelte";
	import { CodeSearch, SEARCH_TABS, ServerSearch } from "#lib/search/search.svelte.ts";
	import SearchList from "#lib/search/SearchList.svelte";
	import { filePathOf, referenceOf, type ResultActionId } from "#lib/search/result-actions.ts";
	import { copyText } from "#lib/format/nav.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import FilesList from "#lib/files/FilesList.svelte";
	import { FilesList as FilesListState } from "#lib/files/files-list.svelte.ts";
	import { useFiles } from "#lib/files/context.ts";
	import { useSidebar } from "#lib/workspace/sidebar.svelte.ts";

	const session = useSession();
	// The "Files" filter is the Files page's own list (its kind chips, rows and row actions), searched with what is typed here.
	const files = useFiles();
	const sidebar = useSidebar();
	const fileList = untrack(() => new FilesListState(session, sidebar, files));
	$effect(() => untrack(() => session.setView("search")));
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspaceId = () => session.workspace?.id;
	const search = new ServerSearch(workspaceId);
	const code = new CodeSearch(workspaceId);
	let tab = $state(page.url.searchParams.get("kinds") ?? "all");
	let query = $state(page.url.searchParams.get("q") ?? "");
	const kinds = $derived(SEARCH_TABS.find((filter) => filter.id === tab)?.kinds ?? []);
	const projectSlug = (id: string) => session.containers.find((container) => container.id === id)?.slug;

	$effect(() => {
		const q = query;
		const k = kinds;
		if (tab === "code") return;
		untrack(() => search.set(q, k));
	});
	$effect(() => () => search.stop());
	$effect(() => {
		if (tab !== "files") return;
		return untrack(() => fileList.use());
	});
	$effect(() => {
		void fileList.found;
		untrack(() => fileList.sync());
	});
	$effect(() => {
		const q = query;
		untrack(() => ((fileList.query = q), (fileList.showAll = false)));
	});

	/** The address keeps what is searched, so the page can be linked to and comes back. */
	function remember() {
		const params = new URLSearchParams();
		if (query.trim()) params.set("q", query.trim());
		if (tab !== "all") params.set("kinds", tab);
		replaceState(`${base}/search${params.size ? `?${params}` : ""}`, page.state);
	}

	let linked = $state.raw<SearchResult | null>(null);
	function openLinked(result: SearchResult) {
		linked = linked?.ref === result.ref ? null : result;
	}
	const titleOf = (key: string) => search.results.find((other) => other.ref === key)?.title;
	/** The row actions Files rows have too: Copy link, and Download for a file. */
	async function act(id: Exclude<ResultActionId, "open" | "linked">, result: SearchResult) {
		const path = filePathOf(result);
		if (id === "download" && path) session.files.download({ scope: "workspace" }, path);
		else if (id === "copy-link") session.toast((await copyText(referenceOf(result))) ? "Link copied" : "Could not copy the link");
	}
</script>

<div class="flex min-h-0 min-w-0 flex-1" data-view="search">
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[820px] flex-col gap-4 px-10 pb-16 pt-8 max-sm:px-4 max-sm:pt-5">
			<PageHeader bold title="Search" description="Docs, plans, messages, projects, files and calendar entries" />
			<TextField type="search" size="sm" ariaLabel="Search everything" placeholder="Search everything" value={query} oninput={(value) => ((query = value), remember())} data={{ "data-search-input": "" }} />
			<div class="flex flex-wrap items-center gap-2" role="group" aria-label="Kind">
				{#each [...SEARCH_TABS, { id: "code", label: "Code", kinds: [] }] as chip (chip.id)}
					<Button variant="secondary" size="sm" class={cx("flex-none", tab !== chip.id && "border-gray-9 text-fg-muted")} pressed={tab === chip.id} onclick={() => ((tab = chip.id), remember())} data-search-filter={chip.id}>{chip.label}</Button>
				{/each}
			</div>
			{#if tab === "code"}
				<div class="flex items-center gap-2">
					<Button variant="primary" size="sm" disabled={!query.trim() || code.searching} onclick={() => void code.run(query)} data-search-code>Search code in repositories</Button>
					{#if code.error}<span class="text-small text-danger">{code.error}</span>{/if}
				</div>
				{#if code.searchedFor}
					<ul class="flex flex-col divide-y divide-line rounded-panel border border-line bg-surface font-mono text-small" data-search-code-results>
						{#each code.matches as match (`${match.path}:${match.line}`)}
							<li><a class="flex gap-3 px-4 py-2" href={`${base}/files?path=${encodeURIComponent(match.path)}&line=${match.line}`}><span class="flex-none text-fg-muted">{match.path}:{match.line}</span><span class="truncate text-fg">{match.text}</span></a></li>
						{:else}
							<li class="px-4 py-3 font-sans text-fg-muted">No code matches “{code.searchedFor}”.</li>
						{/each}
					</ul>
				{/if}
			{:else if tab === "files"}
				<FilesList list={fileList} browseHref={`${base}/files?editor`} embedded />
			{:else if query.trim()}
				{#if search.error}<p class="text-small text-danger">{search.error}</p>{/if}
				<SearchList results={search.results} {base} {projectSlug} linked={linked?.ref ?? null} onlinked={openLinked} onaction={(id, result) => void act(id, result)} onopen={(href) => void goto(href)} searching={search.searching} more={!!search.cursor} onmore={() => void search.run(true)} empty={`Nothing matches “${query.trim()}”.`} />
			{:else}
				<p class="text-body text-fg-muted">Type to search the whole workspace.</p>
			{/if}
		</div>
	</div>
	{#if linked && session.workspace}
		<aside class="w-[320px] flex-none overflow-y-auto border-l border-line max-md:hidden" data-search-linked-panel>
			{#key linked.ref}
				<ResultLinked workspaceId={session.workspace.id} result={linked} titles={titleOf} canEdit={session.canEdit} me={session.user.id} toast={(text) => session.toast(text, "error")} />
			{/key}
		</aside>
	{/if}
</div>
