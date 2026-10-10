<script lang="ts">
	/*
	 * Pinned: every pinned block of every tab of every board, in sections. What is listed here goes into every chat
	 * and every new project of the workspace, whatever board is open. A row says where its block is; Unpin takes the
	 * pin off the block on its own tab. Selecting rows puts them on the chat's context line, as on a board.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { boardOutline, type Block } from "@yard/shared/canvas";
	import { BoardList, Button, EmptyState, Icon, IconButton, Menu, MenuDivider, MenuItem, Spinner, type ListItem } from "@yard/shared/ui";
	import { listGroups } from "#lib/canvas/list-rows.ts";
	import type { RepoOption } from "#lib/canvas/host.ts";
	import { openConnectRepos } from "#lib/repos/connect.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { tabHref } from "#lib/workspace/places.ts";

	const session = useSession();
	const index = $derived(session.pinnedIndex);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);

	$effect(() => untrack(() => session.setView("pinned")));
	// Rows picked here are the chat's selection while this page is open; leaving it lets go of them.
	$effect(() => () => session.setSelection([]));

	const entries = $derived(index.entries);
	const byId = $derived(new Map([...index.all.entries, ...index.all.inside].map((entry) => [entry.block.id, entry])));
	const pinnedIds = $derived(new Set(entries.map((entry) => entry.block.id)));
	/** A board is named with its tab only when it has more than one. */
	const placeOf = (block: Block): string | undefined => {
		const entry = byId.get(block.id);
		if (!entry || !pinnedIds.has(block.id)) return undefined;
		const several = (session.sheets?.tabsOf(entry.sheet.boardId).length ?? 0) > 1;
		return `On ${entry.board?.name ?? "a board"}${several ? `, ${entry.tab}` : ""}`;
	};
	const sections = $derived(
		listGroups(boardOutline([...byId.values()].map((entry) => entry.block)), {
			titleOf: (block) => byId.get(block.id)?.title ?? "Untitled",
			placeOf,
		}),
	);

	let folded = $state.raw<ReadonlySet<string>>(new Set());
	function fold(id: string, on: boolean) {
		const next = new Set(folded);
		if (on) next.add(id);
		else next.delete(id);
		folded = next;
	}

	// The selection is the session's: a chip removed in the chat deselects its row here.
	const selected = $derived<ReadonlySet<string>>(new Set(session.selection.map((block) => block.id)));
	function select(ids: string[]) {
		session.setSelection(ids.flatMap((id) => byId.get(id)?.block ?? []));
	}
	// A row that went away (unpinned here or on its tab) leaves the selection with it.
	$effect(() => {
		const known = byId;
		untrack(() => {
			if (session.selection.some((block) => !known.has(block.id))) session.setSelection(session.selection.filter((block) => known.has(block.id)));
		});
	});

	function unpin(item: ListItem) {
		const entry = byId.get(item.id);
		if (!entry) return;
		const docId = entry.sheet.docId;
		if (!index.unpin(item.id)) return session.toast("It could not be unpinned. Its tab is not available right now.", "error");
		session.toast(`Unpinned "${entry.title}".`, "default", { label: "Undo", run: () => void index.pin(item.id, docId) });
	}

	/** A double click on a row: the block, on its own tab. */
	function open(id: string) {
		const entry = byId.get(id);
		if (!entry) return;
		session.showOnCanvasLater(id);
		void goto(tabHref(base, entry.sheet.id));
	}

	// ── Add a repository ────────────────────────────────────────────────
	let repoAnchor = $state<HTMLElement | null>(null);
	let repos = $state.raw<RepoOption[] | null>(null);
	let reposError = $state<string | null>(null);
	let adding = $state(false);

	async function openRepos(anchor: HTMLElement) {
		if (repoAnchor) return void (repoAnchor = null);
		repoAnchor = anchor;
		repos = null;
		reposError = null;
		try {
			repos = await session.canvasHost.loadRepos();
		} catch (err) {
			reposError = errorText(err);
		}
	}

	async function addRepo(option: RepoOption) {
		repoAnchor = null;
		adding = true;
		try {
			const mounted = await session.canvasHost.addRepo(option.id, { wait: false });
			const done = index.pinRepo(mounted, { by: session.user.name, byId: session.user.id });
			if (done === null) session.toast(`${option.label} is in the workspace, but it could not be pinned from here. Pin its block on a board.`, "error");
			else session.toast(done === "already" ? `${option.label} is pinned already.` : done === "added" ? `Pinned ${option.label}. Its block is on the first board.` : `Pinned ${option.label}.`);
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			adding = false;
		}
	}

	const canEdit = $derived(session.canEdit);
	const hasRepos = $derived(sections.some((section) => section.id === "repos"));
</script>

<svelte:head><title>Pinned · {session.workspace?.name ?? "Workspace"} · Yard</title></svelte:head>

{#snippet addRepoButton()}
	<button type="button" class="flex min-h-9 flex-none items-center gap-1.5 rounded-control border-none bg-transparent px-2 text-small font-medium text-fg hover:bg-surface-hover disabled:opacity-60 max-sm:min-h-11" aria-haspopup="menu" aria-expanded={!!repoAnchor} disabled={adding} data-pinned-add-repo onclick={(event) => void openRepos(event.currentTarget)}>
		{#if adding}<Spinner size={14} />{/if}Add a repository
	</button>
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="pinned">
	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="mx-auto flex w-full max-w-[960px] flex-col gap-6 px-10 pb-16 pt-8 max-sm:gap-4 max-sm:px-4 max-sm:pt-5">
			<header class="flex flex-wrap items-start gap-x-6 gap-y-3">
				<div class="flex min-w-0 flex-1 basis-[320px] flex-col gap-2">
					<h1 class="m-0 text-h1 font-bold">Pinned</h1>
					<p class="m-0 max-w-[60ch] text-body text-fg-muted">What every chat and every new project in this workspace starts with. Pin a block on any board and it shows up here.</p>
				</div>
				{#if canEdit && entries.length > 0}
					<Button variant="secondary" size="md" onclick={() => session.createSpec([], null)}><Icon name="plus" size={16} />New project</Button>
				{/if}
			</header>

			{#if index.error}
				<EmptyState title="The pinned blocks could not be read" size="page">
					<span data-pinned-state="error">{index.error}</span>
					{#snippet action()}<Button variant="secondary" size="sm" onclick={() => void session.sheets?.load()}>Try again</Button>{/snippet}
				</EmptyState>
			{:else if !index.loaded && entries.length === 0}
				<p class="m-0 flex items-center gap-2 text-body text-fg-muted" role="status" data-pinned-state="loading"><Spinner size={14} />Reading every tab for what is pinned.</p>
			{:else if entries.length === 0}
				<EmptyState title="Nothing is pinned yet" size="page">
					<span data-pinned-state="empty">A pinned block goes into every chat and every new project of this workspace, whatever board is open. Open a board, select a block and choose Pin.</span>
					{#snippet action()}<Button variant="primary" size="md" href={session.workspaceHref?.startsWith(base) ? session.workspaceHref : base}>Open a board</Button>{/snippet}
				</EmptyState>
			{:else}
				{#if index.unread.length > 0}
					<p class="m-0 text-small text-warn-text" role="status" data-pinned-state="partial">{index.unread.length === 1 ? `The tab "${index.unread[0]}" could not be read, so what is pinned on it is missing here.` : `${index.unread.length} tabs could not be read, so what is pinned on them is missing here.`}</p>
				{/if}
				<BoardList label="Pinned blocks" {sections} {selected} {folded} onselect={select} onfold={fold} onopen={open}>
					{#snippet trailing(item)}
						{#if pinnedIds.has(item.id)}
							{#if canEdit && byId.get(item.id)?.canEdit}
								<span data-unpin={item.id}><IconButton label="Unpin {item.title}" size={36} onclick={() => unpin(item)}><Icon name="pin" size={16} class="text-accent-text" /></IconButton></span>
							{:else}
								<Icon name="pin" size={16} class="mx-2.5 text-accent-text" label="Pinned" />
							{/if}
						{/if}
					{/snippet}
					{#snippet sectionAction(section)}
						{#if section.id === "repos" && canEdit}{@render addRepoButton()}{/if}
					{/snippet}
				</BoardList>
				{#if canEdit && !hasRepos}
					<div class="flex items-center gap-2 text-small text-fg-muted" data-pinned-no-repos>No repository is pinned.{@render addRepoButton()}</div>
				{/if}
			{/if}
		</div>
	</div>
</div>

{#if repoAnchor}
	<Menu anchor={repoAnchor} placement="bottom-end" width={320} label="Add a repository" onclose={() => (repoAnchor = null)}>
		{#if reposError}
			<p class="m-0 px-3 py-2 text-small text-danger-text">{reposError}</p>
		{:else if !repos}
			<p class="m-0 flex items-center gap-2 px-3 py-2 text-small text-fg-muted"><Spinner size={14} />Reading the repositories.</p>
		{:else}
			{#each repos as option (option.id)}
				<MenuItem onselect={() => void addRepo(option)}><span class="font-mono" data-pinned-repo-option={option.label}>{option.label}</span></MenuItem>
			{:else}
				<p class="m-0 px-3 py-2 text-small text-fg-muted">No repository is connected to this organization yet.</p>
			{/each}
		{/if}
		<MenuDivider />
		<MenuItem onselect={() => ((repoAnchor = null), void openConnectRepos())}>Connect a repository</MenuItem>
	</Menu>
{/if}
