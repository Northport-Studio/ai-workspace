<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { untrack } from "svelte";
	import { branchRows, Icon, IconButton, Modal, Picker, Popover, RepoBlock, RepoRefList, type RepoBlockProject, type RepoBlockRow } from "@yard/shared/ui";
	import { relativeTime } from "#lib/code/roots.ts";
	import { repoTrees } from "#lib/code/repo-tree.svelte.ts";
	import { repoUpdates } from "#lib/code/repo-updates.svelte.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { testBaselines } from "#lib/code/test-baselines.svelte.ts";
	import type { CanvasState } from "../canvas.svelte.ts";
	import { RepoBranchState } from "../repo-branch.svelte.ts";
	import { openPullCounts } from "../repo-pulls.svelte.ts";
	import { RepoRefsState } from "../repo-refs.svelte.ts";
	import { clock, repoStatus } from "../repo-status.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"repo">;
	}

	let { canvas, block }: Props = $props();

	/** How often a clone or fetch in progress is looked at again. */
	const CLONE_POLL_MS = 1500;

	// The workspace's mounted repos and containers: clone status and the worktree count come from there.
	const sources = $derived(sourcesOf(canvas.host.workspaceId));
	// Not while the runner is offline (a snapshot is on screen): nothing would answer.
	$effect(() => (canvas.host.snapshot ? undefined : sources.use()));

	const mounted = $derived(sources.repo(block.repoId));
	// From what is true now: the runner going away shows at once, and an error goes as soon as a retry starts or works.
	const status = $derived(repoStatus(mounted, { offline: canvas.host.runnerOffline === true, since: canvas.host.runnerOfflineSince }, clock.now));
	const cloning = $derived(status.state === "cloning");
	const failed = $derived(status.state === "error");
	// "2m ago" moves on while it is on screen.
	$effect(() => (status.detail ? clock.use() : undefined));
	const ready = $derived(mounted?.status === "ready");

	/** Asked once for a repository the loaded list does not have: every answer replaces the list, so asking again each time would never end. */
	let asked = false;

	// The block goes on the canvas as soon as the runner starts cloning; the end of a clone or fetch is announced, but
	// an announcement can be missed, so it is asked too.
	$effect(() => {
		if (canvas.host.snapshot) return;
		// A repository added a moment ago may not be in the list that was loaded before it.
		if (sources.loaded && !mounted && !asked) {
			asked = true;
			sources.refresh();
		}
		if (!status.busy) return;
		const timer = setInterval(() => sources.refresh(), CLONE_POLL_MS);
		return () => clearInterval(timer);
	});

	// A ready copy is fetched now and then while the block is on screen, so pushes made elsewhere show up.
	$effect(() => (canvas.host.snapshot || canvas.readOnly || !ready ? undefined : repoUpdates.use(canvas.host.workspaceId, block.repoId)));

	// What fails on the workspace's branch, when the repository has a test config: the block menu's "Refresh test baseline" says how old it is.
	$effect(() => (canvas.host.snapshot || !ready ? undefined : testBaselines.use(canvas.host.workspaceId, block.repoId, block.slug)));

	/** On a project's canvas: how that project has the repository checked out, if at all. */
	const projectNote = $derived.by(() => {
		const slug = canvas.host.container;
		if (!slug) return undefined;
		const project = sources.containers.find((c) => c.slug === slug);
		// Not loaded yet: nothing rather than a guess.
		if (!project) return "";
		const own = project.repos.find((r) => r.repoId === block.repoId && !r.worktreeRemoved);
		return !own ? "not checked out in this project" : own.mode === "worktree" ? "worktree in this project" : "read-only in this project";
	});

	// ── Branch ──────────────────────────────────────────────────────────
	// svelte-ignore state_referenced_locally
	const branches = new RepoBranchState(canvas, () => block);

	// "Main branch" in the block menu: the menu gives way to the panel, hanging where it was.
	const panelAsked = $derived(canvas.repoBranchPanel?.blockId === block.id ? canvas.repoBranchPanel : null);
	$effect(() => {
		const asked = panelAsked;
		if (!asked) return;
		untrack(() => {
			branches.show(asked.anchor);
			if (!branches.open) canvas.repoBranchPanel = null;
		});
	});
	function closePanel() {
		branches.close();
		if (canvas.repoBranchPanel?.blockId === block.id) canvas.repoBranchPanel = null;
	}
	/** Back to the block menu, from where the panel was opened. */
	function backToMenu() {
		const asked = canvas.repoBranchPanel;
		closePanel();
		if (asked?.blockId === block.id) canvas.blockMenu = { blockId: block.id, anchor: asked.point ? null : asked.anchor };
	}

	// The panel belongs to someone who can switch: it goes when the canvas turns read-only under it.
	$effect(() => {
		if (canvas.readOnly && branches.open) untrack(closePanel);
	});

	// Someone else switched the branch (the block says so): what this tab has read of the repository is the old branch's.
	let seenBranch = untrack(() => block.branch);
	$effect(() => {
		const branch = block.branch;
		if (branch === seenBranch) return;
		seenBranch = branch;
		untrack(() => branches.reread());
	});

	// ── Pull requests and branches ──────────────────────────────────────
	// The block menu's "Pull requests" / "Branches": a window listing them, read each time it opens.
	const refsKind = $derived(canvas.repoWindow?.blockId === block.id ? canvas.repoWindow.kind : null);
	let refs = $state<RepoRefsState | null>(null);
	$effect(() => {
		const kind = refsKind;
		if (!kind) {
			refs = null;
			return;
		}
		const next = untrack(() => new RepoRefsState(canvas, () => block, kind));
		refs = next;
		void next.load();
	});

	// A block someone made taller has room for the top of the file tree; one that sizes itself stays the short card.
	const tall = $derived(canvas.fixedHeight(block) !== undefined);
	const top = $derived(tall && !canvas.host.snapshot && mounted?.status === "ready" ? repoTrees.get(canvas.host.workspaceId, block.slug) : null);
	const starred = $derived(new Set(block.highlights.map((highlight) => highlight.path.split("/")[0]!)));
	const rows = $derived<RepoBlockRow[] | undefined>(tall ? (top?.rows ?? []).map((row) => ({ ...row, highlighted: starred.has(row.path) })) : undefined);
	const rowsNote = $derived(cloning ? "The files show once the clone is done." : failed ? "No files: the clone failed." : top?.status === "error" ? (top.error ?? "Could not list the files.") : top?.status === "ready" ? "This repository is empty." : "Loading files…");

	// ── What the block shows of the repository ──────────────────────────
	/** The commit the workspace has checked out, short. */
	const head = $derived(mounted?.head ? mounted.head.slice(0, 7) : null);
	/** How fresh the copy is, while nothing is wrong and nothing is running. */
	const synced = $derived(mounted?.checkedAt && status.state === "ready" ? `fetched ${relativeTime(mounted.checkedAt, clock.now)}` : null);
	$effect(() => (synced ? clock.use() : undefined));

	/** The projects working in a worktree of it, each linked to its project. */
	const projects = $derived<RepoBlockProject[]>(
		sources.containers.flatMap((container) =>
			container.closedAt
				? []
				: container.repos
						.filter((repo) => repo.repoId === block.repoId && repo.mode === "worktree" && !repo.worktreeRemoved)
						.map((repo) => ({ id: container.id, title: container.title, branch: repo.branch, additions: repo.additions, deletions: repo.deletions, pr: repo.pr })),
		),
	);
	function openProject(id: string) {
		const project = sources.containers.find((container) => container.id === id);
		if (project) canvas.host.openContainer(project.id, project.slug);
	}

	/**
	 * The open pull requests, counted once someone here selects the block (see `openPullCounts`): the button shows how
	 * many from then on. Not as soon as it is on screen: for someone without access to the repository on GitHub every
	 * board load would end in a failed request.
	 */
	const selected = $derived(canvas.selection.size === 1 && canvas.selection.has(block.id));
	$effect(() => {
		const load = canvas.host.loadPulls?.bind(canvas.host);
		if (!selected || canvas.host.snapshot || !ready || !load) return;
		void openPullCounts.read(canvas.host.workspaceId, block.repoId, load);
	});
	const pulls = $derived(openPullCounts.get(canvas.host.workspaceId, block.repoId));

	/** The branches, read once the copy is ready, so the Branches button can say how many there are. */
	$effect(() => {
		if (canvas.host.snapshot || !ready || !branches.available) return;
		untrack(() => branches.count === null && !branches.loading && void branches.load());
	});

	/** The repository's default branch on GitHub. */
	const defaultBranch = $derived(mounted?.repo.defaultBranch ?? null);
	/** The workspace's main branch of it ("Main branch" in the menu): where projects start and their pull requests go. */
	const mainBranch = $derived(mounted ? mounted.branch || mounted.repo.defaultBranch : null);
	const menuOpen = $derived(canvas.blockMenu?.blockId === block.id && !!canvas.blockMenu.anchor);
	/** Projects are made on a board someone can change, from a workspace canvas or a project's. */
	const canStart = $derived(!canvas.readOnly && !canvas.host.snapshot);
</script>

<RepoBlock
	highlights={block.highlights.length}
	name={block.title}
	branch={block.branch}
	{defaultBranch}
	{mainBranch}
	{head}
	{synced}
	{pulls}
	onpulls={canvas.host.projectFrom && canvas.host.loadPulls ? () => canvas.runAction(block.id, "pulls") : undefined}
	branchCount={branches.count}
	onbranches={canvas.host.projectFrom && canvas.host.loadBranches && !canvas.host.snapshot && !canvas.readOnly && ready ? () => canvas.runAction(block.id, "branches") : undefined}
	onnewproject={canStart ? () => canvas.runAction(block.id, "new-project") : undefined}
	onexplore={() => canvas.openRepo(block.id)}
	onmenu={(anchor) => canvas.openBlockMenu(block.id, anchor)}
	{menuOpen}
	{projects}
	onproject={openProject}
	syncing={status.busy !== null}
	syncLabel={status.busy ?? undefined}
	error={status.error}
	errorDetail={status.detail}
	switching={branches.switching}
	{rows}
	{rowsNote}
	note={projectNote}
	locked={!!mounted?.readOnly}
/>

{#if branches.open}
	<Popover anchor={branches.anchor} placement={canvas.repoBranchPanel?.point ? "bottom-start" : "bottom-end"} width={340} padding={0} gap={6} label="Main branch" onclose={closePanel}>
		<div class="flex flex-col" data-repo-branch-panel>
			<div class="flex items-start gap-1 border-b border-line px-2 py-2">
				<IconButton label="Back to the menu" variant="bare" size={28} onclick={backToMenu}><Icon name="chevron-left" size={16} /></IconButton>
				<div class="flex min-w-0 flex-col pt-0.5">
					<span class="text-body font-semibold text-fg">Main branch</span>
					<span class="text-small text-fg-muted">The board reads it; projects start from it and merge into it</span>
				</div>
			</div>
			<Picker
				inline
				search
				label="Branches"
				items={branchRows(branches.branches, { details: branches.details, tags: branches.tags })}
				value={branches.current}
				loading={branches.loading}
				loadingText="Reading the branches…"
				query={branches.query}
				onquery={(value) => (branches.query = value)}
				placeholder="Search branches…"
				searchMono
				count
				error={branches.error}
				empty={branches.query.trim() ? `No branch matches “${branches.query.trim()}”.` : "This repository has no branches yet."}
				marker="start"
				onchange={(branch) => {
					void branches.pick(branch);
					closePanel();
				}}
				data={{ "data-branch-picker": "" }}
			/>
			{#if defaultBranch}
				<p class="m-0 flex gap-2 border-t border-line px-3 py-2 text-small text-fg-muted" data-repo-merge-note>
					<Icon name="merge" size={14} class="mt-0.5 flex-none" /><span>Pick another branch and new projects start from it and open their pull requests into it. GitHub's default is <span class="font-mono text-fg">{defaultBranch}</span>.</span>
				</p>
			{/if}
		</div>
	</Popover>
{/if}

{#if refs}
	{@const view = refs}
	<Modal label="{refs.kind === 'pulls' ? 'Pull requests' : 'Branches'} of {block.title}" modal={false} sheet draggable resizable width={560} height={480} minWidth={360} minHeight={240} onclose={() => (canvas.repoWindow = null)}>
		<div class="flex h-full min-h-0 flex-col" data-repo-window={view.kind}>
			<div data-window-handle class="flex flex-none items-center gap-2.5 border-b border-line px-4 py-3">
				<Icon name={view.kind === "pulls" ? "pull-request" : "branch"} size={20} class="flex-none text-fg-muted" />
				<div class="flex min-w-0 flex-1 flex-col">
					<h2 class="m-0 truncate text-body font-semibold">{view.kind === "pulls" ? "Pull requests" : "Branches"}</h2>
					<span class="truncate font-mono text-small text-fg-muted">{block.title}</span>
				</div>
				<IconButton label="Close" variant="bare" onclick={() => (canvas.repoWindow = null)}><Icon name="close" size={16} /></IconButton>
			</div>
			<RepoRefList
				noun={view.noun}
				rows={view.rows}
				intentsOf={view.intentsOf}
				loading={view.loading}
				error={view.error}
				searchable={view.searchable}
				query={view.query}
				open={view.open}
				emptyText={view.kind === "pulls" ? "No open pull requests." : "This repository has no branches yet."}
				footnote={view.kind === "pulls" ? "A project from a pull request works on its branch: pushing updates the pull request." : "A project from a branch gets a branch of its own, starting where this one is."}
				onquery={(value) => (view.query = value)}
				onopen={(id) => (view.open = id)}
				onstart={(id, intent) => view.start(id, intent)}
			/>
		</div>
	</Modal>
{/if}
