<script lang="ts">
	import { scrollBehavior } from "#lib/motion.ts";
	/*
	 * One project, as one page of sections: its Spec (with everything that moves the project on in its footer), its
	 * Worktrees, its Context and what it made. There is no canvas here and no action bar: the blocks a project links
	 * are listed, and the next step is the Spec section's one primary button. Files, Git and Apps are views the header
	 * links to (`?tab=files|git|apps`); the spec opens over the page (`?open=spec`). A finished project shows the same
	 * sections read-only (`ClosedProject`).
	 */
	import { tick, untrack } from "svelte";
	import { afterNavigate, beforeNavigate, goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { Block } from "@yard/shared/canvas";
	import { Banner, Button, ConfirmDialog, CriteriaProgress, Icon, IconButton, ListSection, Menu, MenuDivider, MenuItem, PaperPane, ProjectRow, ProjectSpecSummary, Select, SpecPanel, Spinner, Status, Tag, type SelectOption } from "@yard/shared/ui";
	import ClosedProject from "#lib/container/ClosedProject.svelte";
	import ProjectProgress from "#lib/container/ProjectProgress.svelte";
	import LinkFromWorkspaceDialog from "#lib/container/LinkFromWorkspaceDialog.svelte";
	import SpecActions from "#lib/container/SpecActions.svelte";
	import { BLOCK_KIND, contextCount, criteriaCount, isMade, moreLine, pinnedLine, planSteps, specOutline, SUMMARY_CRITERIA, worktreeLine, worktreesCount } from "#lib/container/project-page.ts";
	import { projectStatus } from "#lib/workspace/project-groups.ts";
	import { baseName } from "#lib/container/git-ladder.ts";
	import ExpandOverlay from "#lib/canvas/ExpandOverlay.svelte";
	import { displayUrl } from "#lib/canvas/canvas.svelte.ts";
	import ProjectOutputs from "#lib/monitors/ProjectOutputs.svelte";
	import ProjectPrototypes from "#lib/canvas/ProjectPrototypes.svelte";
	import { tabName } from "#lib/state/sheets.svelte.ts";
	import { tabHref } from "#lib/workspace/places.ts";
	import AppsPanel from "#lib/apps/AppsPanel.svelte";
	import { AppsView } from "#lib/apps/apps.svelte.ts";
	import { askToSetUpApps } from "#lib/apps/setup.ts";
	import FileWorkbench from "#lib/code/FileWorkbench.svelte";
	import GitView from "#lib/code/GitView.svelte";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { READ_ONLY_CHECKOUT } from "#lib/files/files.svelte.ts";
	import { takeDialogBody } from "#lib/files/take-blocks.ts";
	import { fileTarget, rootKey, type CodeRoot } from "#lib/code/roots.ts";
	import ScreenshotPopover from "#lib/container/ScreenshotPopover.svelte";
	import SpecPane from "#lib/container/SpecPane.svelte";
	import { ContainerView } from "#lib/container/view.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { useShell } from "#lib/workspace/shell.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { projectPageHref, projectRedirect, projectSectionOf, projectViewHref, projectViewOf, type ProjectSectionId, type ProjectViewId } from "#lib/workspace/views.svelte.ts";
	import ViewRow from "#lib/workspace/ViewRow.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";

	const session = useSession();
	const shell = useShell();

	const slug = $derived(page.params.container ?? "");
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const containers = $derived(session.containerState!);
	const container = $derived(containers.bySlug(slug));
	/** The project is finished: its worktrees and box are gone, it is listed under Done, readable, and it can be reopened. */
	const closed = $derived(container ? null : containers.closedBySlug(slug));
	const canEdit = $derived(session.canEdit);

	// ── Repositories the project can still get ────────────────────────
	const sources = $derived(container ? sourcesOf(container.workspaceId) : null);
	$effect(() => sources?.use());
	const addable = $derived(
		container && sources ? sources.repos.filter((mounted) => mounted.status !== "error" && !container.repos.some((repo) => repo.repoId === mounted.repo.id)).map((mounted) => ({ repoId: mounted.repo.id, fullName: mounted.repo.fullName })) : [],
	);
	let attaching = $state<string | null>(null);

	async function attachRepo(repoId: string, mode: "worktree" | "readonly") {
		if (!container || attaching) return;
		attaching = repoId;
		const ok = await containers.attachRepos(container.id, [{ repoId, mode }]);
		attaching = null;
		if (ok) session.toast(mode === "worktree" ? "Worktree ready" : "Repository added, read-only");
		else session.toast(containers.error ?? "The repository could not be added.", "error");
	}
	/** The button "Add a repository" hangs its menu from, while it is open. */
	let repoAnchor = $state<HTMLElement | null>(null);

	// ── Finding the project ───────────────────────────────────────────
	/** The slug that was looked up and does not exist. */
	let gone = $state<string | null>(null);
	let lookupError = $state<string | null>(null);

	// Not in the list (yet, or any more): ask for it by name. The list may simply not have loaded.
	// A project that someone closes while it is open here leaves the list and turns up among the closed ones.
	$effect(() => {
		const wanted = slug;
		if (container || closed) return;
		untrack(() => {
			lookupError = null;
			containers.fetchBySlug(wanted).then(
				(found) => {
					if (!found && slug === wanted) gone = wanted;
				},
				(err) => {
					if (slug === wanted) lookupError = errorText(err);
				},
			);
		});
	});
	const missing = $derived(!container && !closed && gone === slug);

	// ── Presence and chat scope ─────────────────────────────────────────
	$effect(() => {
		const view = slug;
		untrack(() => shell.setView(view));
	});

	type ChatScope = { containerId: string; chatId: string; title: string } | null;
	// The chat owner adds this to the shell; until then there is nothing to tell.
	const setChatScope = (scope: ChatScope) => (shell as { setChatScope?: (scope: ChatScope) => void }).setChatScope?.(scope);
	const scopeId = $derived(container?.id ?? null);
	const scopeChat = $derived(container?.chatId ?? null);
	const scopeTitle = $derived(container?.title ?? "");
	$effect(() => {
		const scope = scopeId && scopeChat ? { containerId: scopeId, chatId: scopeChat, title: scopeTitle } : null;
		untrack(() => setChatScope(scope));
	});
	$effect(() => () => setChatScope(null));

	// ── The project's document ────────────────────────────────────────
	// The server decides at subscription time whether a document accepts edits from this person.
	const viewer = $derived(session.workspace?.role === "viewer");
	// While the runner is still building the project its directory is not there to open; the agent starting means it is.
	const openable = $derived(!!container && (container.status !== "creating" || container.agentState === "running" || container.agentState === "awaiting_input"));
	let view = $state.raw<ContainerView | null>(null);

	$effect(() => {
		void viewer;
		const wanted = slug;
		if (!openable) return;
		const created = untrack(() => new ContainerView(session, wanted));
		view = created;
		const release = untrack(() => session.bindCanvas({ select: (ids) => created.canvas.select(ids), titleOf: (block) => created.canvas.titleOf(block), block: (id) => created.canvas.byId.get(id), blocks: () => created.canvas.blocks, addNote: () => void created.canvas.addNote(), addTree: () => void created.canvas.addTree() }));
		return () => {
			release();
			created.destroy();
			view = null;
		};
	});

	// ── Context: blocks picked from a board ───────────────────────────
	let picking = $state(false);
	const linking = $derived(!!container && !!containers.isBusy(container.id, "link"));
	async function linkPicked(blockIds: string[]) {
		if (!container) return;
		if (await containers.link(container.id, blockIds, session.sheetId)) {
			picking = false;
			session.toast(blockIds.length === 1 ? "Added 1 block to the project" : `Added ${blockIds.length} blocks to the project`);
		} else session.toast(containers.error ?? "The blocks could not be added.", "error");
	}
	async function unlinkBlock(blockId: string) {
		if (!container) return;
		if (!(await containers.unlink(container.id, blockId))) session.toast(containers.error ?? "The block could not be removed from the project.", "error");
	}
	// ── The address: the page, or one of the views the header links to ──
	const prNumbers = $derived(container?.repos.filter((repo) => repo.pr).map((repo) => `#${repo.pr!.number}`).join(" ") || undefined);
	// Apps only this project has (not promoted): said on the link, so it shows from every view.
	const onlyHere = $derived(container?.projectApps ? "Only here" : undefined);
	const tab = $derived(projectViewOf(page.url.searchParams));
	const hrefFor = (next: ProjectViewId, root?: string) => projectViewHref(base, slug, next, root);
	const pageHref = $derived(projectPageHref(base, slug));
	// An address from before the page had sections (`?tab=spec|context|progress|canvas`) leads to where that is now.
	$effect(() => {
		const to = projectRedirect(page.url.searchParams);
		if (to) untrack(() => void goto(projectPageHref(base, slug, to), { replace: true }));
	});

	// ── Sections ────────────────────────────────────────────────────────
	let folded = $state.raw<ReadonlySet<ProjectSectionId>>(new Set());
	function fold(id: ProjectSectionId, on = !folded.has(id)) {
		const next = new Set(folded);
		if (on) next.add(id);
		else next.delete(id);
		folded = next;
	}
	// The address names a section (`#context`): it is unfolded and brought into view.
	$effect(() => {
		const wanted = projectSectionOf(page.url.hash);
		if (!wanted || tab !== "page" || !container) return;
		untrack(() => fold(wanted, false));
		void tick().then(() => document.getElementById(wanted)?.scrollIntoView({ block: "start", behavior: scrollBehavior() }));
	});

	// ── The opened spec ─────────────────────────────────────────────────
	/** `?open=spec`: the whole spec over the page; `?open=plan`: the same, at the plan under its text. */
	const specOpen = $derived.by((): "spec" | "plan" | null => {
		const wanted = page.url.searchParams.get("open");
		return tab === "page" && (wanted === "spec" || wanted === "plan") ? wanted : null;
	});
	const openSpec = (at: "spec" | "plan" = "spec") => void goto(projectPageHref(base, slug, { open: at }), { reset: false });
	const closeSpec = () => void goto(pageHref, { reset: false });
	$effect(() => {
		if (specOpen !== "plan") return;
		void tick().then(() => document.querySelector("[data-spec-panel] [data-project-progress]")?.scrollIntoView({ block: "start" }));
	});
	/** The width of the page's column: a wide one shows the opened spec beside the sections, any other gives it the whole page. */
	let pageWidth = $state(0);
	const SPEC_WIDTH = 760;
	const specBeside = $derived(pageWidth >= SPEC_WIDTH + 480);

	// ── Apps ────────────────────────────────────────────────────────────
	// One state per project while its Apps tab shows; it follows the project's and the workspace's realtime channels.
	const appsTarget = $derived(tab === "apps" && container ? { id: container.id, workspaceId: container.workspaceId, slug: container.slug, title: container.title } : null);
	const appsKey = $derived(appsTarget ? `${appsTarget.workspaceId}/${appsTarget.id}` : null);
	let apps = $state.raw<AppsView | null>(null);
	$effect(() => {
		void appsKey;
		const target = untrack(() => appsTarget);
		if (!target) return;
		apps = untrack(() => new AppsView({ containerId: target.id, workspaceId: target.workspaceId, toast: (text, tone) => session.toast(text, tone), ask: () => askToSetUpApps(session, { project: { slug: target.slug, title: target.title } }) }));
		return () => (apps = null);
	});

	// ── Edits made here to blocks linked from a board ────────────────────
	const localEdits = $derived(view?.localEdits ?? []);
	const syncing = $derived(!!container && (containers.isBusy(container.id, "sync") || containers.isBusy(container.id, "discard")));

	async function syncEdits() {
		if (!container || localEdits.length === 0) return;
		const count = localEdits.length;
		let clashed: { id: string; path: string }[] = [];
		if (await containers.syncBack(container.id, localEdits.map((block) => block.id), (conflicts) => (clashed = conflicts))) {
			if (clashed.length) session.conflictsArrived(clashed);
			else session.toast(`Synced ${count} block(s) to the workspace canvas`);
		}
		else session.toast(containers.error ?? "The edits could not be synced.", "error");
	}

	async function discardEdits() {
		if (!container || localEdits.length === 0) return;
		if (await containers.discardEdits(container.id, localEdits.map((block) => block.id))) session.toast("Local edits discarded");
		else session.toast(containers.error ?? "The edits could not be discarded.", "error");
	}

	async function rename(title: string) {
		if (!container) return;
		if (!(await containers.rename(container.id, title))) session.toast(containers.error ?? "The project could not be renamed.", "error");
	}

	/** The button the project's menu hangs from, while it is open. */
	let menuAnchor = $state<HTMLElement | null>(null);
	/** The same button, while the screenshot form hangs from it. */
	let shotAnchor = $state<HTMLElement | null>(null);
	// ── The header: the project's name, its status word, and the views it links to ──
	const status = $derived(container ? projectStatus(container) : null);
	let titleInput = $state<HTMLInputElement | null>(null);
	$effect(() => {
		if (renaming) titleInput?.select();
	});

	/** The Git view, with the worktree `repo` brought into view when one is meant. */
	async function showGit(repo?: string) {
		await goto(hrefFor("git"));
		if (!repo) return;
		await tick();
		document.querySelector(`[data-worktree="${CSS.escape(repo)}"]`)?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
	}
	/** "Rename" in the project menu: the caret goes into the title. */
	let renaming = $state(false);

	// ── Files ───────────────────────────────────────────────────────────
	interface RootChoice extends SelectOption {
		root: CodeRoot;
		/** A read-only checkout: it can be read here, and made writable on the project's page. */
		readonly?: boolean;
	}
	const roots = $derived<RootChoice[]>(
		container
			? [
					{ value: "", label: "Project files", hint: `~/${container.slug}`, root: { scope: "container", container: container.slug } },
					...container.repos
						.filter((repo) => !repo.worktreeRemoved)
						.map((repo) => ({ value: repo.slug, label: repo.slug, hint: repo.mode === "readonly" ? "read-only" : repo.branch, readonly: repo.mode === "readonly", root: { scope: "worktree", container: container.slug, repo: repo.slug } as CodeRoot })),
				]
			: [],
	);
	const root = $derived(roots.find((choice) => choice.value === (page.url.searchParams.get("root") ?? "")) ?? roots[0] ?? null);
	const readOnlyReason = $derived(session.workspace?.role === "viewer" ? "You have view access to this workspace." : !session.runnerOnline ? "The runner is offline. Files can be edited again when it is back." : root?.readonly ? READ_ONLY_CHECKOUT : undefined);
	// A file the address asks for (`&path=…&line=…`, what a file name in the chat links to). Following the
	// same link again is a navigation too: it opens the file again after another was picked in the tree.
	let navigations = $state(0);
	afterNavigate(() => void (navigations += 1));
	const wantedFile = $derived.by(() => {
		void navigations;
		return fileTarget(page.url.searchParams);
	});

	let dirty = $state(false);
	/** Something that would drop unsaved edits in the open file, waiting for the person to confirm. */
	let pending = $state.raw<{ href: string } | null>(null);
	let confirmed = false;

	beforeNavigate((navigation) => {
		if (!dirty || confirmed) return;
		if (navigation.willUnload) return navigation.cancel();
		if (!navigation.to) return;
		navigation.cancel();
		pending = { href: navigation.to.url.pathname + navigation.to.url.search };
	});

	function leave() {
		const next = pending;
		pending = null;
		if (!next) return;
		confirmed = true;
		void goto(next.href).finally(() => (confirmed = false));
	}

	const toast = (text: string, tone?: "default" | "error") => session.toast(text, tone);

	// ── The Spec section ────────────────────────────────────────────────
	const synced = $derived(!!view && view.canvas.sync === "synced");
	/** The spec's text right now (the stored copy while the runner is away); empty until it has been read. */
	const specText = $derived(view && (synced || view.snapshot) ? view.specMarkdown : "");
	const outline = $derived(specOutline(specText));
	// The open document knows which to-dos are ticked right now; the server's numbers are the fallback until it is read.
	const criteria = $derived(view && synced && view.criteria && view.criteria.total > 0 ? view.criteria : (container?.criteria ?? { done: 0, total: 0 }));
	const steps = $derived(container ? planSteps(container) : 0);
	const specLoading = $derived(!!container && container.status !== "creating" && !specText && (!view || (view.canvas.sync !== "synced" && view.canvas.sync !== "unavailable")));
	const specError = $derived(view?.canvas.sync === "unavailable" && !specText ? `spec.md cannot be opened right now${session.runnerOnline ? "." : ": the runner is offline."}` : null);
	/** The base commits blocked criteria were compared against, one per repository, shown beside the criteria count. */
	const baselines = $derived.by(() => {
		const seen = new Map<string, { repo: string; branch: string; sha: string; count: number }>();
		for (const item of container?.criteria.open ?? []) {
			const b = item.blocked;
			if (b && !seen.has(b.repo)) seen.set(b.repo, { repo: b.repo, branch: baseName(b.branch), sha: b.baseSha, count: b.count });
		}
		return [...seen.values()];
	});
	/** The board tab the project was made on: the spec block it started from is there. */
	const source = $derived.by(() => {
		const sheets = session.sheets;
		if (!container || !sheets || (!container.specBlockId && !container.sourceSheetId)) return null;
		const sheet = sheets.byId(container.sourceSheetId);
		const board = sheet ? sheets.boardOf(sheet.id) : undefined;
		if (!sheet || !board) return null;
		return { sheetId: sheet.id, label: sheets.tabsOf(board.id).length > 1 ? `From ${board.name}, tab ${tabName(sheet)}` : `From the board ${board.name}` };
	});
	/** "From Dev, tab Context": that tab opens, on the spec block the project was made from. */
	function openSource() {
		if (!container || !source) return;
		if (container.specBlockId) session.showOnCanvasLater(container.specBlockId);
		void goto(tabHref(base, source.sheetId));
	}

	// ── The Worktrees section ───────────────────────────────────────────
	const repos = $derived(container?.repos.filter((repo) => !repo.worktreeRemoved) ?? []);

	// ── The Context section ─────────────────────────────────────────────
	/** The blocks of the project's document that are its context: what it was given, not what it made. */
	const contextBlocks = $derived((view?.canvas.topLevel ?? []).filter((block) => block.type !== "setup" && block.type !== "container" && block.type !== "chatlog" && block.type !== "mirror" && !(isMade(block.type) && !block.origin)));
	/** The ones that came from Pinned when the project was made: listed under one row, each of them can be left out. */
	const pinnedBlocks = $derived(contextBlocks.filter((block) => block.pinned));
	/** The others. A repository is listed under Worktrees. */
	const linkedBlocks = $derived(contextBlocks.filter((block) => !block.pinned && block.type !== "repo"));
	const excluded = $derived(new Set(view?.excludedPins ?? []));
	const leftOut = $derived(pinnedBlocks.filter((block) => excluded.has(block.id)).length);
	const linkedIds = $derived(new Set(container?.links ?? []));
	let pinnedOpen = $state(false);
	const titleOf = (block: Block) => view?.canvas.titleOf(block) || "Untitled";
	/** "On Dev, tab Context": where the block a row stands for is, on the boards. */
	function placeOf(block: Block): string {
		const place = session.pinnedIndex.placeOf(block.origin ?? block.id);
		if (!place) return block.origin ? "" : "Made in this project";
		const several = (session.sheets?.tabsOf(place.sheet.boardId).length ?? 0) > 1;
		return `On ${place.board?.name ?? "a board"}${several ? `, tab ${place.tab}` : ""}`;
	}
	/** What else a row says: a link's host, an excerpt's repository, or who added it and when. */
	function detailOf(block: Block): string {
		if (block.type === "link") return displayUrl(block.url);
		if (block.type === "code" && block.repo) return `From ${block.repo}`;
		if (block.type === "file" || block.type === "image") return block.file;
		return [block.by, block.createdAt ? relativeTime(block.createdAt) : ""].filter(Boolean).join(", ");
	}
	/** A row was opened (or a reference to the block was pressed in the spec): the block's own window, a note's editor, over the page. */
	const openBlock = (block: Block) => view?.canvas.expand(block.id);
	function setExcluded(block: Block, on: boolean) {
		if (!view?.setExcluded(block.id, on)) session.toast("That cannot be changed right now: the project's document is not available.", "error");
	}

	// ── Made by this project ────────────────────────────────────────────
	/** Monitors the project's agent made that are not merged into the workspace yet. */
	let outputCount = $state(0);
	/** Prototypes the project's agent made (not the ones linked from a board: those are context). */
	let prototypeCount = $state(0);
	const madeCount = $derived(outputCount + prototypeCount);
	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
</script>

<svelte:head><title>{container ? `${container.title}, ` : closed ? `${closed.title}, ` : ""}{session.workspace?.name ?? "Workspace"}, Yard</title></svelte:head>

<svelte:window
	onkeydown={(event) => {
		// Esc puts the opened spec away, unless something over it (a menu, a dialog, the editor's own popup) took the key.
		if (event.key === "Escape" && specOpen && !event.defaultPrevented && !document.querySelector("[role='dialog'][aria-modal='true'], [role='menu']")) closeSpec();
	}}
/>

<!-- The project's header: its name (renamed in place), its status word, and the views it links to. What moves the project on is in the Spec section. -->
{#snippet header()}
	{#if container && status}
		{@const NAV = "inline-flex h-9 flex-none items-center gap-1.5 rounded-control border-none bg-transparent px-2.5 text-small font-medium text-fg no-underline hover:bg-surface-hover aria-[current=page]:bg-surface-active"}
		<header class="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-bg px-4 py-2 md:min-h-14 md:px-6" data-project-header data-no-clip="project header">
			<div class="flex min-w-0 items-center gap-2 max-sm:basis-full sm:shrink">
				{#if renaming}
					<input
						bind:this={titleInput}
						class="h-10 min-w-0 flex-1 rounded-control border border-focus bg-surface px-2 text-h3 font-bold text-fg outline-none!"
						aria-label="Project name"
						value={container.title}
						onkeydown={(event) => {
							if (event.key === "Enter") (renaming = false), void rename(event.currentTarget.value.trim() || container.title);
							if (event.key === "Escape") renaming = false;
						}}
						onblur={() => (renaming = false)}
					/>
				{:else}
					<h1 class="m-0 min-w-0 truncate text-h3 font-bold" title={container.title} data-project-title>{container.title}</h1>
				{/if}
				<Tag>Project</Tag>
			</div>
			<span class="flex flex-none" title={container.agentState === "error" ? (container.error ?? undefined) : undefined} data-status-pill={status.kind}><Status label={status.label} tone={status.tone} /></span>
			<span class="flex-1"></span>
			{#if !viewport.phone}
				<nav aria-label="Project views" class="flex flex-none items-center gap-1" data-project-links>
					<a href={hrefFor("files")} class={NAV} aria-current={tab === "files" ? "page" : undefined} data-view-tab="files"><Icon name="folder" size={16} class="text-fg-muted" />Files</a>
					<a href={hrefFor("git")} class={NAV} aria-current={tab === "git" ? "page" : undefined} data-view-tab="git"><Icon name="branch" size={16} class="text-fg-muted" />Git{#if prNumbers}<span class="font-normal text-fg-muted">{prNumbers}</span>{/if}</a>
					{#if canEdit}<button type="button" class={NAV} data-view-tab="terminal" onclick={() => session.openTerminal()}><Icon name="terminal" size={16} class="text-fg-muted" />Terminal</button>{/if}
					<a href={hrefFor("apps")} class={NAV} aria-current={tab === "apps" ? "page" : undefined} data-view-tab="apps"><Icon name="server" size={16} class="text-fg-muted" />Apps{#if onlyHere}<span class="font-normal text-fg-muted">{onlyHere}</span>{/if}</a>
				</nav>
			{/if}
			{#if canEdit || viewport.phone}<span class="flex flex-none"><IconButton label="More" variant="outline" size={viewport.phone ? 44 : 32} onclick={(event) => (menuAnchor = menuAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="dots" size={20} /></IconButton></span>{/if}
		</header>
	{/if}
{/snippet}

{#snippet specSection()}
	{#if container}
		<div id="spec" class="scroll-mt-4" data-project-section="spec">
			<ListSection label="Spec" count={criteriaCount(criteria.done, criteria.total)} open={!folded.has("spec")} ontoggle={() => fold("spec")}>
				{#snippet action()}
					{#if source}<button type="button" class="min-h-9 rounded-control border-none bg-transparent px-2 text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11" data-spec-source onclick={openSource}>{source.label}</button>{/if}
				{/snippet}
				{#if container.status === "creating"}
					<!-- No spec yet: what the runner and the agent are doing to get there. -->
					<div class="px-4 pb-4 pt-1"><SpecPane {session} {view} {container} /></div>
				{:else}
					{@const shown = outline.criteria.slice(0, SUMMARY_CRITERIA)}
					{@const direct = container.flow === "direct" && criteria.total === 0 && !outline.goal}
					<ProjectSpecSummary
						title={outline.title || container.title}
						goal={direct ? container.instructions : outline.goal}
						criteria={shown}
						more={moreLine({ criteria: outline.criteria.length, shown: shown.length, steps })}
						loading={specLoading}
						error={specError}
						empty={canEdit ? "The spec is empty. Open it and write what should be built." : "The spec is empty."}
						onopen={() => openSpec()}
					>
						{#if (container.status === "ready" || container.status === "done") && criteria.total > 0}
							<div class="pt-2" data-criteria={`${criteria.done}/${criteria.total}`}><CriteriaProgress done={criteria.done} total={criteria.total} {baselines} ticks={container.criteria.ticks} lastCheck={container.criteria.lastCheck} /></div>
						{/if}
						{#if steps > 0 && container.status !== "draft"}
							<div><button type="button" class="min-h-6 border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11" data-plan-open onclick={() => openSpec("plan")}>Plan and progress</button></div>
						{/if}
						{#if container.status === "draft" && container.agentState === "error"}
							<div class="pt-2"><Banner tone="red">The agent stopped before the spec was finished: {container.error ?? "unknown error"}. Write it by hand, or ask the agent again in the chat.</Banner></div>
						{:else if container.status === "draft" && container.agentState === "awaiting_input"}
							<div class="pt-2"><Banner tone="amber">The agent has a question about the spec. Reply in the chat.</Banner></div>
						{/if}
					</ProjectSpecSummary>
				{/if}
				<!-- The section's footer: everything that moves the project on, in every state. -->
				<SpecActions {session} {view} {container} ongit={(repo) => void showGit(repo)} />
			</ListSection>
		</div>
	{/if}
{/snippet}

{#snippet worktreesSection()}
	{#if container}
		<div id="worktrees" class="scroll-mt-4" data-project-section="worktrees">
			<ListSection label="Worktrees" count={worktreesCount(repos)} open={!folded.has("worktrees")} ontoggle={() => fold("worktrees")}>
				{#snippet action()}
					{#if canEdit && container.status !== "creating"}
						<button type="button" class="flex min-h-9 flex-none items-center gap-1.5 rounded-control border-none bg-transparent px-2 text-small font-medium text-fg hover:bg-surface-hover disabled:opacity-60 max-sm:min-h-11" aria-haspopup="menu" aria-expanded={!!repoAnchor} disabled={!!attaching} data-add-repo onclick={(event) => (repoAnchor = repoAnchor ? null : event.currentTarget)}>
							{#if attaching && !repos.some((repo) => repo.repoId === attaching)}<Spinner size={14} />{/if}Add a repository
						</button>
					{/if}
				{/snippet}
				{#each repos as repo (repo.slug)}
					{@const line = worktreeLine(repo)}
					<ProjectRow icon={repo.mode === "readonly" ? "lock" : "branch"} title={repo.fullName} mono sub={line.sub} subMono={line.subMono} meta={[line.changes, repo.mode === "worktree" && !line.pr ? "No pull request" : ""].filter(Boolean)} data={{ "data-worktree-row": repo.slug, "data-worktree-mode": repo.mode }}>
						{#if line.state}<Status label={line.state.label} tone={line.state.tone} />{/if}
						{#if line.pr}<a href={line.pr.url} target="_blank" rel="noopener noreferrer" class="inline-flex min-h-6 items-center gap-1 text-accent-text underline underline-offset-2 max-sm:min-h-11" data-worktree-pr={repo.pr?.state}>#{line.pr.number}, {line.pr.label.toLowerCase()}</a>{/if}
						{#if repo.mode === "readonly"}
							{#if canEdit}<Button variant="secondary" size="sm" loading={attaching === repo.repoId} disabled={!!attaching || !session.runnerOnline} onclick={() => void attachRepo(repo.repoId, "worktree")}>Make writable</Button>{:else}<Tag>Read-only</Tag>{/if}
						{:else}
							<button type="button" class="min-h-6 border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11" data-worktree-git onclick={() => void showGit(repo.slug)}>Git</button>
						{/if}
					</ProjectRow>
				{:else}
					{#if container.status === "creating" && !openable}
						<p class="m-0 flex items-center gap-2 px-4 py-3 text-body text-fg-muted" role="status" data-worktrees-state="loading"><Spinner size={14} />Setting up the worktrees.</p>
					{:else}
						<p class="m-0 px-4 py-3 text-body text-fg-muted" data-worktrees-state="empty">No repository is attached: the agent works in this project's own files.{canEdit ? " Add one to give it code to read or change." : ""}</p>
					{/if}
				{/each}
			</ListSection>
		</div>
	{/if}
{/snippet}

{#snippet contextSection()}
	{#if container}
		<div id="context" class="scroll-mt-4" data-project-section="context" data-project-context>
			<ListSection label="Context" count={view ? contextCount(linkedBlocks.length, pinnedBlocks.length) : ""} open={!folded.has("context")} ontoggle={() => fold("context")}>
				{#snippet action()}
					{#if canEdit && view}
						<button type="button" class="flex min-h-9 flex-none items-center rounded-control border-none bg-transparent px-2 text-small font-medium text-fg hover:bg-surface-hover max-sm:min-h-11" data-context-add onclick={() => (picking = true)}>Add from a board</button>
					{/if}
				{/snippet}
				{#if !view}
					<p class="m-0 flex items-center gap-2 px-4 py-3 text-body text-fg-muted" role="status" data-context-state="loading"><Spinner size={14} />Setting up the project: its directory and the blocks it links.</p>
				{:else if view.canvas.sync === "unavailable" && contextBlocks.length === 0}
					<p class="m-0 px-4 py-3 text-body text-fg-muted" data-context-state="error">The project's context cannot be read right now{session.runnerOnline ? "." : ": the runner is offline."}</p>
				{:else if view.canvas.sync !== "synced" && contextBlocks.length === 0}
					<p class="m-0 flex items-center gap-2 px-4 py-3 text-body text-fg-muted" role="status" data-context-state="loading"><Spinner size={14} />Reading what the project links.</p>
				{:else}
					{#if localEdits.length > 0 && canEdit}
						<div class="flex flex-wrap items-center gap-2 bg-warn-bg px-4 py-2 text-small text-fg" data-local-edits={localEdits.length}>
							<span class="min-w-0 flex-1 basis-[200px]">{plural(localEdits.length, "block")} edited here. The board still has the text from before.</span>
							<Button variant="secondary" size="sm" disabled={syncing} onclick={() => void discardEdits()}>Discard</Button>
							<Button variant="secondary" size="sm" loading={syncing} onclick={() => void syncEdits()}>Send to the board</Button>
						</div>
					{/if}
					{#each linkedBlocks as block (block.id)}
						<ProjectRow kind={BLOCK_KIND[block.type] ?? "Block"} title={titleOf(block)} mono={block.type === "code" || block.type === "file"} meta={[placeOf(block), detailOf(block)].filter(Boolean)} onopen={() => openBlock(block)} data={{ "data-context-block": block.id }}>
							{#if block.localEdit}<span class="text-fg-muted">Edited here</span>{/if}
							{#if canEdit && view.canvas.canTake(block)}<span data-context-take><Button variant="ghost" size="sm" onclick={() => view?.canvas.askTake([block.id])}>Take into workspace</Button></span>{/if}
							{#if canEdit && linkedIds.has(block.id)}<span data-context-unlink><IconButton label="Unlink {titleOf(block)}" size={viewport.phone ? 44 : 32} variant="bare" onclick={() => void unlinkBlock(block.id)}><Icon name="close" size={16} /></IconButton></span>{/if}
						</ProjectRow>
					{/each}
					{#if pinnedBlocks.length > 0}
						<ProjectRow icon="pin" title="From Pinned" expanded={pinnedOpen} ontoggle={() => (pinnedOpen = !pinnedOpen)} meta={[pinnedLine(pinnedBlocks.length, leftOut)]} data={{ "data-context-pinned": String(pinnedBlocks.length), "data-context-left-out": String(leftOut) }}>
							{#if canEdit && !pinnedOpen}<button type="button" class="min-h-6 border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg max-sm:min-h-11" onclick={() => (pinnedOpen = true)}>Choose</button>{/if}
						</ProjectRow>
						{#if pinnedOpen}
							{#each pinnedBlocks as block (block.id)}
								{@const out = excluded.has(block.id)}
								<ProjectRow depth={1} kind={BLOCK_KIND[block.type] ?? "Block"} title={titleOf(block)} mono={block.type === "code" || block.type === "file" || block.type === "repo"} muted={out} meta={[out ? "Left out of this project" : placeOf(block)].filter(Boolean)} data={{ "data-context-pin": block.id, "data-excluded": out ? "true" : "false" }}>
									{#if canEdit}<Button variant="ghost" size="sm" onclick={() => setExcluded(block, !out)}>{out ? "Include" : "Leave out"}</Button>{/if}
								</ProjectRow>
							{/each}
						{/if}
					{/if}
					{#if contextBlocks.filter((block) => block.pinned || block.type !== "repo").length === 0}
						<p class="m-0 px-4 py-3 text-body text-fg-muted" data-context-state="empty">Nothing is linked. {canEdit ? "Add blocks from a board, or select them on a board and link them to this project." : "The agent works from the spec alone."}</p>
					{/if}
				{/if}
			</ListSection>
		</div>
	{/if}
{/snippet}

{#snippet madeSection()}
	{#if container && openable}
		<!-- Hidden entirely while the project made nothing. It stays mounted: the list inside reads what there is. -->
		<div id="made" class={["scroll-mt-4", madeCount === 0 && "hidden"]} data-project-section="made" data-made={madeCount}>
			<ListSection label="Made by this project" count={[outputCount ? plural(outputCount, "monitor") : "", prototypeCount ? plural(prototypeCount, "prototype") : ""].filter(Boolean).join(", ")} open={!folded.has("made")} ontoggle={() => fold("made")}>
				<ProjectOutputs {session} containerId={container.id} oncount={(n) => (outputCount = n)} />
				{#if view}<div class={prototypeCount ? "p-3" : "hidden"}><ProjectPrototypes canvas={view.canvas} oncount={(n) => (prototypeCount = n)} /></div>{/if}
			</ListSection>
		</div>
	{/if}
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="container" data-container={slug} data-container-status={container?.status} data-container-agent={container?.agentState} data-project-view={tab}>
	{#if container}
		{@render header()}
		{#if tab === "page"}
			<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" bind:clientWidth={pageWidth}>
				<div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-scroll data-project-page>
					<!-- Beside the opened spec the sections keep the room left of it, so the next step can still be pressed. -->
					<div class="flex w-full flex-col" style={specOpen && specBeside ? `padding-right:${SPEC_WIDTH}px` : undefined}>
					<div class="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-5 pb-16 pt-5 max-sm:px-4 max-sm:pt-4">
						{#if !session.runnerOnline}
							<Banner tone="amber">The runner is offline. This is the project as it was last known; nothing can be started or changed until the runner is back.</Banner>
						{/if}
						{@render specSection()}
						{@render worktreesSection()}
						{@render contextSection()}
						{@render madeSection()}
					</div>
					</div>
				</div>
				{#if specOpen && status}
					{@const side = specBeside}
					<!-- The opened spec: along the right of the page, beside the sections (the whole page where that would be too narrow). -->
					<!-- A block referenced in it opens in a window over the page: the spec stays opened, and the sections beside it go to Context. -->
					<div class={["absolute inset-y-0 right-0 z-30 flex", !side && "left-0"]} style={side ? `width:${SPEC_WIDTH}px` : undefined} data-spec-opened={specOpen}>
						<SpecPanel variant={side ? "side" : "full"} project={{ label: status.label, tone: status.tone }} where={`~/${container.slug}/spec.md`} class="min-w-0 flex-1" onclose={closeSpec}>
							<div class="pl-5"><SpecPane {session} {view} {container} oncanvas={() => void goto(projectPageHref(base, slug, { open: specOpen ?? "spec", section: "context" }), { reset: false })} onfile={(path, repo) => goto(`${hrefFor("files", repo)}${path ? `&path=${encodeURIComponent(path)}` : ""}`)} /></div>
							{#snippet extra()}
								<ProjectProgress {container} onanswer={() => session.layout?.setChat("open")} />
							{/snippet}
						</SpecPanel>
					</div>
				{/if}
			</div>
		{:else}
			<!-- A view the header links to: the way back to the page first, then the view's own tools. -->
			<ViewRow>
				<a href={pageHref} class="inline-flex h-9 flex-none items-center gap-1.5 rounded-control px-2 text-small font-medium text-fg no-underline hover:bg-surface-hover max-sm:h-11" data-view-tab="page" data-project-back><Icon name="arrow-left" size={16} class="text-fg-muted" />Project page</a>
				<span class="h-6 w-px flex-none bg-line" aria-hidden="true"></span>
				<span class="flex-none text-small font-semibold text-fg" data-project-view-name>{tab === "files" ? "Files" : tab === "git" ? "Git" : "Apps"}</span>
				{#if tab === "files" && roots.length > 1}
					<span class="flex min-w-0 items-center gap-2" data-view-bar>
						<span class="text-small text-fg-muted max-sm:hidden">Showing</span>
						<Select size="sm" placeholder="Which files" value={root?.value ?? ""} options={roots} class="w-[220px] max-w-full" onchange={(value) => goto(hrefFor("files", value))} />
					</span>
				{/if}
			</ViewRow>
			<div class="flex min-h-0 min-w-0 flex-1 flex-col">
				{#if tab === "files"}
					{#if root}
						{#key rootKey(root.root)}
							<FileWorkbench workspaceId={container.workspaceId} root={root.root} initialPath={root.root.scope === "container" ? "spec.md" : null} target={wantedFile} readOnly={!canEdit || !!root.readonly} {readOnlyReason} {toast} ondirtychange={(value) => (dirty = value)} onconflict={(id) => shell.openConflict(id)} />
						{/key}
					{/if}
				{:else if tab === "apps"}
					{#if apps}
						{#key apps}
							<AppsPanel view={apps} repos={container.repos.filter((repo) => !repo.worktreeRemoved).map((repo) => repo.slug)} readOnly={!canEdit} />
						{/key}
					{/if}
				{:else}
					<PaperPane flush class="flex-1">
						<div class="flex min-h-0 flex-1 flex-col gap-[12px] overflow-auto px-[16px] py-[14px]">
							{#if !session.runnerOnline}
								<Banner tone="amber">The runner is offline. Worktrees can be read again when it is back.</Banner>
							{:else if container.status === "creating" && !openable}
								<div class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner />Setting up the worktrees…</div>
							{:else}
								<GitView workspaceId={container.workspaceId} container={{ slug: container.slug, title: container.title }} repos={container.repos} readOnly={!canEdit} {toast} {addable} {attaching} onattach={(repoId, mode) => void attachRepo(repoId, mode)} resolving={session.containerState?.resolving[container.id] ?? null} onresolve={({ repo, files, inProgress }) => session.resolveWithAgent(container.id, repo, files, inProgress, { workspaceId: container.workspaceId, container: container.slug })} />
							{/if}
						</div>
					</PaperPane>
				{/if}
			</div>
		{/if}
	{:else if closed}
		<!-- Finished is a state, not an error: the same sections, read-only, from the archive, and one button brings it back. -->
		{#key closed.id}<ClosedProject {session} container={closed} {base} />{/key}
	{:else if missing}
		<div class="grid h-full place-items-center p-[24px]">
			<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center" data-container-state="missing">
				<h1 class="m-0 text-h3 font-semibold">Project not found</h1>
				<p class="m-0 text-small text-fg-muted">This project does not exist (it may have been deleted).</p>
				<Button variant="secondary" size="sm" href={base}>Back to the workspace</Button>
			</div>
		</div>
	{:else if lookupError}
		<div class="grid h-full place-items-center p-[24px]">
			<div class="flex max-w-[380px] flex-col items-center gap-[12px] text-center">
				<p class="m-0 text-small text-fg-muted">{lookupError}</p>
				<Button variant="secondary" size="sm" href={base}>Back to the workspace</Button>
			</div>
		</div>
	{:else}
		<div class="grid h-full place-items-center"><Spinner size={18} /></div>
	{/if}
</div>

{#if view?.canvas.expanded}
	<ExpandOverlay canvas={view.canvas} />
{/if}

{#if view?.canvas.pendingTake}
	{@const take = view.canvas.pendingTake}
	{@const inside = take.memberIds.length - take.ids.length}
	<ConfirmDialog
		title={`Take "${take.title}" into the workspace?`}
		body={takeDialogBody(inside > 0 ? `The group and the ${plural(inside, "block")} inside it are` : "It is", take.files, take.linked)}
		confirmLabel="Take into workspace"
		busy={view.canvas.takeBusy}
		onconfirm={() => void view?.canvas.confirmTake()}
		oncancel={() => view?.canvas.cancelTake()}
	/>
{/if}

{#if picking && container}
	<LinkFromWorkspaceDialog {session} linked={container.links} boardHref={session.sheetId ? `${base}?sheet=${encodeURIComponent(session.sheetId)}` : base} busy={linking} onadd={(ids) => void linkPicked(ids)} onclose={() => (picking = false)} />
{/if}

{#if repoAnchor && container}
	<Menu anchor={repoAnchor} placement="bottom-end" width={340} label="Add a repository" onclose={() => (repoAnchor = null)}>
		{#each addable as repo (repo.repoId)}
			<MenuItem onselect={() => void attachRepo(repo.repoId, "worktree")}><span data-add-repo-option={repo.fullName}><span class="font-mono">{repo.fullName}</span>, as a worktree</span></MenuItem>
			<MenuItem onselect={() => void attachRepo(repo.repoId, "readonly")}><span><span class="font-mono">{repo.fullName}</span>, read-only</span></MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-small text-fg-muted">Every repository of the workspace is in this project. Connect more from Pinned or a board.</p>
		{/each}
	</Menu>
{/if}

{#if menuAnchor && container}
	{@const target = container}
	{@const anchor = menuAnchor}
	<Menu {anchor} placement="bottom-end" width={248} label="Project menu" onclose={() => (menuAnchor = null)}>
		{#if viewport.phone}
			<!-- A phone's header has no room for the links: they are here. -->
			<MenuItem onselect={() => void goto(hrefFor("files"))}>Files</MenuItem>
			<MenuItem onselect={() => void goto(hrefFor("git"))}>Git</MenuItem>
			{#if canEdit}<MenuItem onselect={() => session.openTerminal()}>Terminal</MenuItem>{/if}
			<MenuItem onselect={() => void goto(hrefFor("apps"))}>Apps</MenuItem>
			{#if canEdit}<MenuDivider />{/if}
		{/if}
		{#if canEdit}
			<MenuItem onselect={() => (renaming = true)}>Rename</MenuItem>
			<MenuItem onselect={() => void session.chatLogToCanvas(target.id)}>{target.chatLogBlockId ? "Show chat log on the board" : "Add chat log to the board"}</MenuItem>
			<MenuItem disabled={target.status === "creating"} onselect={() => session.takeFiles(target.id)}>Take files into the workspace…</MenuItem>
			<MenuItem disabled={target.status === "creating"} onselect={() => (shotAnchor = anchor)}>Take a screenshot…</MenuItem>
			<MenuDivider />
			<MenuItem onselect={() => session.closeContainer(target.id, target.slug)}>Close project</MenuItem>
			<MenuItem tone="danger" onselect={() => session.deleteContainer(target.id, target.slug)}>Delete project…</MenuItem>
		{/if}
	</Menu>
{/if}

{#if container && canEdit}
	{#key container.slug}
		<ScreenshotPopover workspaceId={container.workspaceId} container={container.slug} anchor={shotAnchor} onclose={() => (shotAnchor = null)} />
	{/key}
{/if}

{#if pending}
	<ConfirmDialog title="Discard unsaved changes?" body="The open file has changes that are not saved. Leaving drops them." confirmLabel="Discard changes" tone="danger" onconfirm={leave} oncancel={() => (pending = null)} />
{/if}
