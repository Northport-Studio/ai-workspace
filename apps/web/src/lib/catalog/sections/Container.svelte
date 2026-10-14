<script lang="ts">
	import {
		Composer,
		Button,
		CodeView,
		CommitBox,
		CommitList,
		ContainerToolbar,
		CriteriaProgress,
		DangerRow,
		DiffFileCard,
		DiffLines,
		FilePathBar,
		GitCard,
		ImageViewer,
		PaperFileTree,
		PaperPane,
		PlanBar,
		PlanCard,
		SelectionChips,
		ShareAccessRow,
		ConflictCard,
		OpenCriteriaCard,
		CriterionNote,
		GitActionBar,
		GitOperationDialog,
		ListSection,
		PageCard,
		ProjectRow,
		ProjectSpecSummary,
		Status,
		SpecActionBar,
		SpecSkeleton,
		TerminalFrame,
		ToggleRow,
		WorktreeChecklist,
		ProjectBranchChoice,
		type ProjectBranchKind,
		ViewTabs,
		ZoomButtons,
		type CommitListItem,
		type DiffLine,
		type ComposerAttachment,
		type PaperFileNode,
		type PlanPhase,
		type PlanStep,
		type SpecDoneAction,
		type WorktreeMode,
		type ViewTab,
		type WorktreeRepo,
	} from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	// The project sections
	let pinnedRowOpen = $state(true);
	let sectionsOpen = $state({ spec: true, worktrees: true });

	// Toolbar
	let tab = $state("canvas");
	let lastAction = $state("None");
	let operationOpen = $state(false);
	const TABS: ViewTab[] = [
		{ id: "canvas", label: "Canvas", key: "1" },
		{ id: "spec", label: "Spec", key: "2" },
		{ id: "files", label: "Files", key: "3" },
		{ id: "git", label: "Git", key: "4" },
	];

	// Plan and spec pane
	const PLAN_TEXT = ["Read linked blocks and BulkActionBar.tsx", "Plan the selection model", "Selection state + shift-range", "Bulk bar with Undo", "Wire the asset grid", "Run tests and verify criteria"];
	const KINDS = ["read", "plan", "edit", "edit", "edit", "verify"];
	const planAt = (current: number, running: boolean): PlanStep[] =>
		PLAN_TEXT.map((text, i) => ({ id: `s${i}`, text, kind: KINDS[i], state: i < current ? "done" : i === current && running ? "running" : "pending" }));
	const planWorking = planAt(2, true);
	const planDone = planAt(6, false);
	/** Only work left running in the box: no step spins. */
	const planBackground = planAt(5, false);
	/** The agent's progress file, by phase: one committed, one under way with a note, one waiting. */
	const planPhases: PlanPhase[] = [
		{ id: "p1", title: "Parser and contract", commit: "3f2a1c9", steps: [{ id: "a", text: "1. Parser in packages/shared", state: "done" }, { id: "b", text: "2. Contract field on Container", state: "done" }] },
		{ id: "p2", title: "Runner and API", current: true, steps: [{ id: "c", text: "3. Runner reads .yard/progress.md", state: "running", note: "Event emitted; still missing on runner reconnect." }, { id: "d", text: "4. API column and broadcast", state: "pending" }, { id: "e", text: "5. Migration: needs a decision on the column type", state: "blocked" }] },
		{ id: "p3", title: "Sidebar", steps: [{ id: "f", text: "6. Row shows the phase", state: "pending" }] },
	];
	const planLong: PlanStep[] = [
		{ id: "l1", text: "Read the sketch, the asset grid and every consumer of BulkActionBar across apps/web and packages/ui before touching anything", state: "done", kind: "read" },
		{ id: "l2", text: "Selection state + shift-range", state: "pending", kind: "edit" },
	];
	// The done bar: the sentence and the buttons the app derives from a project's worktrees (`doneBar`).
	const CLOSE: SpecDoneAction = { id: "close", label: "Close project" };
	const TAKE: SpecDoneAction = { id: "take-files", label: "Take files into the workspace…" };
	const DONE_BARS: Record<string, { head: string; text: string; actions: SpecDoneAction[] }> = {
		"no-repo": { head: "Done", text: "No repository is attached, so there is nothing to push. What was made is in this project's files.", actions: [TAKE, { ...CLOSE, primary: true }] },
		push: {
			head: "Done",
			text: "atlas has commits that are not on GitHub yet. Push them, then open pull requests.",
			actions: [{ id: "push", label: "Push branch", primary: true }, { id: "prs", label: "Open PRs", reason: "Open PRs: push first, a pull request is opened from the branch on GitHub." }, CLOSE],
		},
		"push-open": {
			head: "9/10, 1 open",
			text: "atlas has commits that are not on GitHub yet. Push them, then open pull requests.",
			actions: [{ id: "push", label: "Push branch" }, { id: "prs", label: "Open PRs", primary: true }, CLOSE],
		},
		"open-prs": {
			head: "Done",
			text: "The branches are on GitHub. Open pull requests to get them reviewed.",
			actions: [{ id: "push", label: "Push branch", reason: "Push branch: everything committed is already on GitHub." }, { id: "prs", label: "Open PRs", primary: true }, CLOSE],
		},
		review: {
			head: "PRs open",
			text: "atlas #823 is waiting for review. Merge when it is approved.",
			actions: [{ id: "push", label: "Push branch", reason: "Push branch: everything committed is already on GitHub." }, { id: "merge-close", label: "Merge PRs and finish", primary: true, more: [{ id: "merge", label: "Merge PRs only" }] }, CLOSE],
		},
		operation: {
			head: "A merge is half done",
			text: "atlas is in the middle of a merge with 2 files in conflict. Finish it with the agent or abort it; nothing else can be done in that worktree until then.",
			actions: [{ id: "finish", label: "Finish or abort…", primary: true }, { id: "merge", label: "Merge PRs", reason: "Merge PRs: the merge in atlas has to be finished or aborted first." }, CLOSE],
		},
		uncommitted: {
			head: "Uncommitted changes",
			text: "atlas has 3 changed files. They are not part of what was pushed: commit them (or discard them) in the Git tab before pushing or merging.",
			actions: [{ id: "git", label: "Review and commit", primary: true }, { id: "merge", label: "Merge PRs", reason: "Merge PRs: commit or discard the changed files first." }, CLOSE],
		},
		conflict: {
			head: "PR conflicts",
			text: "atlas #823 conflicts with main, so GitHub cannot merge it. Resolve the conflicts, push, then merge.",
			actions: [{ id: "resolve", label: "Resolve conflicts", primary: true }, { id: "merge", label: "Merge PRs", reason: "Merge PRs: atlas #823 conflicts with main." }, CLOSE],
		},
		checking: {
			head: "PRs open",
			text: "GitHub is still working out whether atlas #823 can be merged.",
			actions: [{ id: "merge", label: "Checking merge status…", primary: true, pending: true, reason: "Merge PRs: waiting for GitHub. This checks again by itself." }, CLOSE],
		},
		"criteria-open": {
			head: "Criteria open",
			text: "atlas #823 can be merged, but 1 criterion is still open in the spec. Continue working on it, or accept the project as it is, before merging.",
			actions: [{ id: "push", label: "Push branch", reason: "Push branch: everything committed is already on GitHub." }, { id: "merge-close", label: "Merge PRs and finish", reason: "Merge PRs: 1 criterion is still open: continue working or accept it first." }, CLOSE],
		},
		merged: { head: "Merged", text: "The branches are merged. Close the project to archive it; it can be reopened later.", actions: [{ id: "view-prs", label: "View merged PRs" }, { ...CLOSE, primary: true }] },
	};
	const ROAD = ["push", "open-prs", "review", "merged"];
	// A done project whose agent left criteria unticked, with the reasons it gave.
	const BLOCKED = {
		repo: "ai-workspace",
		branch: "main",
		baseSha: "a1b2c3d4e5f6",
		count: 14,
		conflict: false,
		failures: [
			{ kind: "test" as const, file: "e2e/notes.test.ts", name: "notes > keeps a title" },
			{ kind: "type" as const, file: "apps/api/src/lib/repos.ts", name: "TS2322:Type 'string' is not assignable to type 'number'." },
		],
	};
	const OPEN_ITEMS = [
		{ text: "The spec-flow e2e covers a run with one open criterion", reason: "the browser tests cannot run in this container" },
		{ text: "Works on a 390px phone screen", reason: null },
		{ text: "bun run check passes", reason: "blocked by base branch", blocked: BLOCKED },
	];
	let noteOpen = $state(true);
	let road = $state("push");
	/** Collapsed cards in the demos, opened with their toggle. */
	let cardsOpen = $state<Record<string, boolean>>({});
	const cardToggle = (key: string) => (expanded: boolean) => (cardsOpen = { ...cardsOpen, [key]: expanded });
	const CONFLICT_FILES = ["apps/web/src/assets/AssetGrid.tsx", "apps/web/src/assets/AssetRow.tsx", "bun.lock"];
	const OPEN_MANY = Array.from({ length: 6 }, (_, i) => ({ text: `Criterion ${i + 1} of the spec, written out at the length a real one has`, reason: i % 2 ? null : "the browser tests cannot run in this container" }));

	// Files
	let treeOpen = $state(true);
	let file = $state("atlas/apps/web/src/assets/AssetGrid.tsx");
	const tree = $derived<PaperFileNode[]>([
		{ path: "spec.md", name: "spec.md", depth: 0, dir: false },
		{ path: "atlas/", name: "atlas/", depth: 0, dir: true, open: treeOpen },
		...(treeOpen
			? ([
					{ path: "atlas/apps/web/src/assets/useAssetSelection.ts", name: "useAssetSelection.ts", depth: 1, dir: false, badge: "A" },
					{ path: "atlas/apps/web/src/assets/AssetGrid.tsx", name: "AssetGrid.tsx", depth: 1, dir: false, badge: "M" },
					{ path: "atlas/apps/web/src/assets/LegacyAssetToolbarWithAVeryLongName.tsx", name: "LegacyAssetToolbarWithAVeryLongName.tsx", depth: 1, dir: false, badge: "D" },
					{ path: "atlas/apps/web/src/users/BulkActionBar.tsx", name: "BulkActionBar.tsx", depth: 1, dir: false },
				] satisfies PaperFileNode[])
			: []),
		{ path: "design-system/", name: "design-system/", depth: 0, dir: true },
		{ path: "design-system/components/Checkbox.tsx", name: "Checkbox.tsx", depth: 1, dir: false },
	]);

	// Git
	const diff: DiffLine[] = [
		{ type: "add", text: "export function useAssetSelection(ids) {" },
		{ type: "add", text: "  const range = useShiftRange(ids)" },
		{ type: "ctx", text: "  …" },
		{ type: "del", text: "    <Grid cols={cols}>" },
		{ type: "add", text: "    <Grid cols={cols} aria-multiselectable>" },
	];
	const numbered: DiffLine[] = [
		{ type: "hunk", text: "@@ -12,6 +12,7 @@ export function AssetGrid({ assets, cols }) {" },
		{ type: "ctx", text: "  const sorted = useSorted(assets)", oldNo: 12, newNo: 12 },
		{ type: "add", html: '  <span class="hljs-keyword">const</span> selection = <span class="hljs-title">useAssetSelection</span>(sorted.map(<span class="hljs-string">"id"</span>))', newNo: 13 },
		{ type: "ctx", text: "  return (", oldNo: 13, newNo: 14 },
		{ type: "del", text: "    <Grid cols={cols}>", oldNo: 14 },
		{ type: "add", text: "    <Grid cols={cols} aria-multiselectable>", newNo: 15 },
		{ type: "ctx", text: "      {sorted.map((asset) => <AssetCard key={asset.id} asset={asset} selected={selection.has(asset.id)} onToggle={selection.toggle} />)}", oldNo: 15, newNo: 16 },
		{ type: "hunk", text: "@@ -40,3 +41,9 @@" },
		{ type: "add", text: "      <BulkActionBar count={selection.size} onUndo={selection.undo} />", newNo: 44 },
	];
	const gitCommits = [
		{ sha: "a41f9c2d", short: "a41f9c", message: "Selection state + shift-range" },
		{ sha: "7be03d15", short: "7be03d", message: "Bulk bar with Undo" },
	];
	const commits: CommitListItem[] = [
		{ sha: "7be03d15", short: "7be03d", message: "Bulk bar with Undo", author: "Claude Opus", when: "4m ago" },
		{ sha: "a41f9c2d", short: "a41f9c", message: "Selection state + shift-range, including the keyboard path for range select", author: "Claude Opus", when: "12m ago" },
		{ sha: "19cc0e7a", short: "19cc0e", message: "Scaffold useAssetSelection", author: "Alex Kim", when: "2h ago" },
	];
	let commitSel = $state("uncommitted");
	let commitMsg = $state("");
	let committing = $state(false);
	let fileOpen = $state(true);
	let gitCollapsed = $state(true);
	let fullLoading = $state(false);
	let truncated = $state(true);

	// Code and image
	const code = ["export function BulkActionBar({ count, onUndo }) {", "  if (!count) return null", "  return (", '    <Bar role="toolbar">', "      <span>{count} selected</span>", "      <Button onClick={onUndo}>Undo</Button>", "    </Bar>", "  )", "}"].join("\n");
	const codeHtml =
		'<span class="hljs-keyword">export function</span> <span class="hljs-title">useAssetSelection</span>(ids) {\n  <span class="hljs-comment">// shift-click selects the range between the anchor and the target</span>\n  <span class="hljs-keyword">const</span> range = useShiftRange(ids)\n  <span class="hljs-keyword">return</span> { range, size: <span class="hljs-number">0</span>, label: <span class="hljs-string">"assets"</span> }\n}';
	let zoom = $state(1);

	// Create spec dialog
	let specFirstDemo = $state(true);
	let instr = $state("Add bulk select to the asset grid using the sketch and BulkActionBar. Keep Undo.");
	let attachments = $state<ComposerAttachment[]>([
		{ id: "a1", name: "notes-1.pdf" },
		{ id: "a2", name: "bulk-select-sketch.png", progress: 0.42 },
	]);
	let chips = $state([
		{ id: "b1", label: "Bulk select sketch" },
		{ id: "b2", label: "northport/atlas" },
		{ id: "b3", label: "BulkActionBar.tsx" },
	]);
	let repos = $state<WorktreeRepo[]>([
		{ id: "r1", name: "northport/atlas", checked: true, mode: "worktree", locked: true, note: "from context", branch: "On feat/bulk-select" },
		{ id: "r2", name: "northport/design-system", checked: true, mode: "readonly" },
		{ id: "r3", name: "northport/billing-service", checked: false, mode: "worktree", branch: "New branch from main" },
		{ id: "r4", name: "northport/mobile", checked: false, mode: "worktree", disabled: true, note: "cloning…" },
		{ id: "r5", name: "northport/brand-reference", checked: true, mode: "readonly", readOnly: true },
	]);
	const toggleRepo = (id: string) => (repos = repos.map((r) => (r.id === id ? { ...r, checked: !r.checked } : r)));
	const setMode = (id: string, mode: WorktreeMode) => (repos = repos.map((r) => (r.id === id ? { ...r, mode } : r)));
	let branchNote = $state("");
	let branchKind = $state<ProjectBranchKind>("existing");
	let pickedBranch = $state("feat/bulk-select");
	let branchQuery = $state("");
	const BRANCHES = ["feat/bulk-select", "release/2.4", "fix/login-loop", "chore/deps"];
	const BRANCH_DETAILS: Record<string, string> = { "feat/bulk-select": "2 hours ago · Select across pages", "release/2.4": "yesterday · Release notes", "fix/login-loop": "3 days ago · Start on the login loop", "chore/deps": "last week · Bump vite" };

	// Settings dialog
	let access = $state("view");
	let autoDelete = $state(true);
	let archiving = $state(false);
</script>

{#snippet tabSwitch()}
	<ViewTabs tabs={TABS} value={tab} label="Project views" onselect={(id) => (tab = id)} />
{/snippet}

{#snippet specDoc()}
	<div class="paper-doc">
		<h1>Bulk select in the asset grid</h1>
		<p>Let people select several assets at once and act on them with the existing BulkActionBar. Shift-click selects a range; Undo restores the previous selection.</p>
		<h2>Acceptance criteria</h2>
		<ul>
			<li>Clicking a card checkbox toggles that asset.</li>
			<li>Shift-click selects every asset between the anchor and the target.</li>
			<li>The bulk bar shows the count and keeps Undo.</li>
		</ul>
		<h2>Out of scope</h2>
		<p>Drag-to-select and keyboard-only range selection come later.</p>
	</div>
{/snippet}

<Demo name="ContainerToolbar" note="the open project in the row of the view tabs, top left of the canvas: creating, draft, working, in background, needs input, stopped with an error, stopped short, setup failed, done and working again, done with the project menu and, as beside the open sidebar, no ←; worktrees are in the tooltip of the line counts; last action: {lastAction}" surface="canvas" column>
	<div class="flex flex-wrap items-center gap-[8px]">{@render tabSwitch()}<ContainerToolbar title="Bulk select" status="creating" agentState="running" agentText="agent writing spec.md" additions={0} deletions={0} worktrees={["atlas @ ctr/bulk-select"]} onback={() => (lastAction = "back")} /></div>
	<div class="flex flex-wrap items-center gap-[8px]">{@render tabSwitch()}<ContainerToolbar title="Fix the header typo" status="creating" direct agentState="running" agentText="setting up" additions={0} deletions={0} worktrees={["atlas @ ctr/fix-the-header-typo"]} onback={() => (lastAction = "back")} /></div>
	<div class="flex flex-wrap items-center gap-[8px]">{@render tabSwitch()}<ContainerToolbar title="Bulk select" status="draft" agentState="idle" additions={0} deletions={0} worktrees={["atlas @ ctr/bulk-select", "design-system @ ctr/bulk-select"]} onback={() => (lastAction = "back")} ontitle={(title) => (lastAction = `rename to ${title}`)} renameHint="The folder and branch keep the name bulk-select" /></div>
	<div class="flex flex-wrap items-center gap-[8px]">{@render tabSwitch()}<ContainerToolbar title="Bulk select" status="ready" agentState="running" agentText="Agent running, step 3 of 6" additions={84} deletions={12} worktrees={["atlas @ ctr/bulk-select"]} onback={() => (lastAction = "back")} /></div>
	<div class="flex flex-wrap items-center gap-[8px]">{@render tabSwitch()}<ContainerToolbar title="Slow suite" status="ready" agentState="background" agentText="e2e: 42 of 118, 6 min" additions={96} deletions={7} worktrees={["atlas @ ctr/slow-suite"]} onback={() => (lastAction = "back")} /></div>
	<div class="flex flex-wrap items-center gap-[8px]">{@render tabSwitch()}<ContainerToolbar title="Slow suite" status="ready" agentState="background" agentText="e2e: 42 of 118, 2 failed, 6 min" agentFailing additions={96} deletions={7} worktrees={["atlas @ ctr/slow-suite"]} onback={() => (lastAction = "back")} /></div>
	<div class="flex flex-wrap items-center gap-[8px]">{@render tabSwitch()}<ContainerToolbar title="Billing banner copy for the annual plan upgrade flow" status="ready" agentState="awaiting_input" additions={6} deletions={2} worktrees={["atlas @ ctr/billing-banner-copy"]} onback={() => (lastAction = "back")} /></div>

	<div class="flex flex-wrap items-center gap-[8px]">{@render tabSwitch()}<ContainerToolbar title="Search index rebuild" status="ready" agentState="error" statusTitle="The runner went offline while the agent was working." additions={31} deletions={4} worktrees={["atlas @ ctr/search-index-rebuild"]} onback={() => (lastAction = "back")} /></div>
	<div class="flex flex-wrap items-center gap-[8px]">{@render tabSwitch()}<ContainerToolbar title="Thumbnail cache" status="ready" agentState="idle" additions={12} deletions={3} worktrees={["atlas @ ctr/thumbnail-cache"]} onback={() => (lastAction = "back")} /></div>
	<div class="flex flex-wrap items-center gap-[8px]">{@render tabSwitch()}<ContainerToolbar title="Fix the footer links" status="creating" direct agentState="error" statusTitle="The repository could not be checked out." additions={0} deletions={0} worktrees={["atlas @ ctr/fix-the-footer-links"]} onback={() => (lastAction = "back")} /></div>
	<ContainerToolbar title="Bulk select" status="done" agentState="running" agentText="Editing done-bar.ts, was done" additions={212} deletions={38} worktrees={["atlas @ ctr/bulk-select"]} onback={() => (lastAction = "back")} />
	<ContainerToolbar title="Bulk select" status="done" agentState="idle" additions={212} deletions={38} worktrees={["atlas @ ctr/bulk-select"]} onmenu={() => (lastAction = "menu")} />
	<ContainerToolbar title="Share links that expire" status="done" agentState="idle" criteria={{ done: 9, total: 10 }} additions={141} deletions={20} worktrees={["atlas @ ctr/share-links"]} onmenu={() => (lastAction = "menu")} />
</Demo>

<Demo name="PaperPane" note="spec pane composed in the draft, working, in background (the agent left work running in the box: the working bar names it, no step spins) and done states; done with a criterion open; done with a merge conflict and criteria open (the cards start collapsed, the footer takes at most half the pane); plus creating" surface="canvas">
	<div class="grid w-full grid-cols-[repeat(auto-fit,minmax(340px,1fr))] gap-[14px]">
		<PaperPane path="~/bulk-select/spec.md" class="h-[520px] rounded-panel">
			{@render specDoc()}
			{#snippet footer()}
				<SpecActionBar state="draft" worktreeCount={2} onstart={() => (lastAction = "start")} ondiscard={() => (lastAction = "discard")} />
			{/snippet}
		</PaperPane>
		<PaperPane path="~/bulk-select/spec.md" class="h-[520px] rounded-panel">
			<CriteriaProgress done={2} total={3} />
			<PlanCard meta="Claude Opus, high" steps={planWorking} />
			{@render specDoc()}
			{#snippet footer()}
				<SpecActionBar state="working" stepText="Step 3 of 6: selection state and shift-range" onstop={() => (lastAction = "stop")} />
			{/snippet}
		</PaperPane>
		<PaperPane path="~/bulk-select/spec.md" class="h-[520px] rounded-panel">
			<CriteriaProgress done={2} total={3} />
			<PlanCard meta="Claude Opus, high" steps={planBackground} />
			{@render specDoc()}
			{#snippet footer()}
				<SpecActionBar state="working" stepText="e2e: 42 of 118, 6 min" onstop={() => (lastAction = "stop")} />
			{/snippet}
		</PaperPane>
		<PaperPane path="~/bulk-select/spec.md" class="h-[520px] rounded-panel">
			<CriteriaProgress done={3} total={3} />
			<PlanCard meta="Claude Opus, high" steps={planDone} />
			{@render specDoc()}
			{#snippet footer()}
				<SpecActionBar
					state="done"
					doneHead={DONE_BARS[road]!.head}
					doneText={DONE_BARS[road]!.text}
					actions={DONE_BARS[road]!.actions}
					onaction={(id) => {
						lastAction = id;
						// The primary button walks the road; Close starts it again.
						if (DONE_BARS[road]!.actions.find((action) => action.id === id)?.primary) road = ROAD[(ROAD.indexOf(road) + 1) % ROAD.length]!;
					}}
					onmore={() => (lastAction = "more")}
				/>
			{/snippet}
		</PaperPane>
		<PaperPane path="~/share-links/spec.md" class="h-[520px] rounded-panel">
			<CriteriaProgress done={9} total={10} />
			{@render specDoc()}
			{#snippet footer()}
				<div class="flex flex-col gap-[8px]">
					<OpenCriteriaCard open={1} total={10} items={OPEN_ITEMS.slice(0, 1)} drafts={1} oncontinue={() => (lastAction = "continue working")} onaccept={() => (lastAction = "accept as is")} />
					<SpecActionBar state="done" doneHead={DONE_BARS["criteria-open"]!.head} doneText={DONE_BARS["criteria-open"]!.text} actions={DONE_BARS["criteria-open"]!.actions} onaction={(id) => (lastAction = id)} onmore={() => (lastAction = "more")} />
				</div>
			{/snippet}
		</PaperPane>
		<PaperPane path="~/asset-grid/spec.md" class="h-[520px] rounded-panel">
			<CriteriaProgress done={7} total={13} />
			{@render specDoc()}
			{#snippet footer()}
				<div class="flex flex-col gap-[8px]">
					<ConflictCard title="atlas #823 conflicts with main" files={CONFLICT_FILES} expanded={!!cardsOpen["pane-conflict"]} ontoggle={cardToggle("pane-conflict")} onresolve={() => (lastAction = "resolve with the agent")} />
					<OpenCriteriaCard open={6} total={13} items={OPEN_MANY} expanded={!!cardsOpen["pane-criteria"]} ontoggle={cardToggle("pane-criteria")} oncontinue={() => (lastAction = "continue working")} onaccept={() => (lastAction = "accept as is")} />
					<SpecActionBar state="done" doneHead={DONE_BARS["criteria-open"]!.head} doneText={DONE_BARS["criteria-open"]!.text} actions={DONE_BARS["criteria-open"]!.actions} onaction={(id) => (lastAction = id)} onmore={() => (lastAction = "more")} />
				</div>
			{/snippet}
		</PaperPane>
		<PaperPane path="~/billing-banner-copy/spec.md" class="h-[520px] rounded-panel">
			<SpecSkeleton />
		</PaperPane>
	</div>
</Demo>

<Demo name="SpecSkeleton" note="creating: the agent is writing spec.md, with the live line: what it is doing now and the steps it finished" surface="paper" column>
	<SpecSkeleton />
	<SpecSkeleton title="Reading the repositories…" line="Reading apps/web/src/lib/container/SpecPane.svelte" steps={["Read AGENTS.md", "Searched doneBar"]} />
	<SpecSkeleton line="Writing spec.md" steps={["Read done-bar.ts", "Searched agentLine", "Read containers.svelte.ts"]} />
</Demo>

<Demo name="CriteriaProgress" note="none, some, with a base-branch baseline, all; with ticks kept by Yard (their commits on hover of the count) and the last check, passed or failed" surface="paper" column>
	<CriteriaProgress done={0} total={3} />
	<CriteriaProgress done={2} total={3} />
	<CriteriaProgress done={2} total={3} baselines={[{ repo: "atlas", branch: "main", sha: "a1b2c3d4e5", count: 14 }]} />
	<CriteriaProgress done={3} total={3} />
	<CriteriaProgress done={2} total={3} ticks={[{ text: "Bulk select works with shift", commits: { atlas: "3f2a1c9e0b7d" } }, { text: "Unit tests cover the range", commits: { atlas: "3f2a1c9e0b7d" } }]} lastCheck={{ command: "bun run check", ok: true, exitCode: 0, commits: { atlas: "3f2a1c9e0b7d" } }} />
	<CriteriaProgress done={1} total={3} lastCheck={{ command: "bun test e2e/assets.test.ts", ok: false, exitCode: 1, commits: { atlas: "8c1d07a44f21" } }} />
</Demo>

<Demo name="PlanBar" note="one bar for a project's progress, the same on its sidebar row, its Progress card and the plan under its spec: done (green), in progress (blue, several steps at once), the rest left; nothing started, all done, waiting on an answer (yellow); with the legend, and the hairline a row uses" surface="paper" column>
	<div class="flex w-[420px] max-w-full flex-col gap-2"><PlanBar done={5} active={3} total={12} legend /></div>
	<div class="flex w-[420px] max-w-full flex-col gap-2"><PlanBar done={0} total={7} legend /></div>
	<div class="flex w-[420px] max-w-full flex-col gap-2"><PlanBar done={6} total={6} unit="criteria" legend /></div>
	<div class="flex w-[420px] max-w-full flex-col gap-2"><PlanBar done={2} active={1} total={5} warn legend /></div>
	<div class="flex w-[230px] flex-col gap-2"><PlanBar done={5} active={3} total={12} size="sm" /></div>
</Demo>

<Demo name="PlanCard" note="running, finished, long text; from the progress file: steps by phase with a count each, the commit of a finished phase, a note, a blocked step" surface="paper" column>
	<PlanCard meta="Claude Opus, high" steps={planWorking} />
	<PlanCard meta="Claude Opus, high" label="Progress" steps={[]} phases={planPhases} />
	<PlanCard meta="Claude Opus, high" steps={planDone} />
	<PlanCard meta="Claude Sonnet, medium" steps={planLong} />
</Demo>

<Demo name="SpecActionBar" note="draft, working, in background (work the agent left running in the box), needs input, done (no repository / push / push with a criterion open, headed 9/10, 1 open / open PRs / review / a merge half done / uncommitted first / PR conflicts / checking / criteria open / merged), busy; last action: {lastAction}" surface="paper" column>
	<SpecActionBar state="draft" worktreeCount={2} onstart={() => (lastAction = "start")} ondiscard={() => (lastAction = "discard")} />
	<SpecActionBar state="draft" worktreeCount={1} busy />
	<SpecActionBar state="draft" worktreeCount={0} onstart={() => (lastAction = "start")} ondiscard={() => (lastAction = "discard")} />
	<SpecActionBar state="working" stepText="Step 3 of 6: selection state" onstop={() => (lastAction = "stop")} />
	<SpecActionBar state="working" stepText="In background: bun run e2e, 12 min" onstop={() => (lastAction = "stop")} />
	<SpecActionBar state="working" stepText="e2e: 42 of 118, 2 failed, 6 min" failing onstop={() => (lastAction = "stop")} />
	<SpecActionBar state="needs-input" onstop={() => (lastAction = "stop")} />
	{#each Object.entries(DONE_BARS) as [kind, bar] (kind)}
		<SpecActionBar state="done" doneHead={bar.head} doneText={bar.text} actions={bar.actions} onaction={(id) => (lastAction = id)} onmore={() => (lastAction = "more")} />
	{/each}
	<SpecActionBar state="done" doneHead={DONE_BARS.push!.head} doneText={DONE_BARS.push!.text} actions={DONE_BARS.push!.actions} busy />
</Demo>

<Demo name="ProjectSpecSummary" note="what a project's Spec section shows without opening the spec: title, goal, the first criteria and what it leaves out; with the progress of the work under it; loading; a spec that cannot be read; an empty one" column>
	<div class="grid w-full gap-3 lg:grid-cols-2">
		<div class="overflow-hidden rounded-panel border border-line bg-surface">
			<ProjectSpecSummary title="Add bulk select to the asset library" goal="People select a batch of assets, then delete them or move them to a folder. Reuse the bulk action bar from the users table, and offer Undo after a delete." criteria={[{ text: "Shift-click selects a range of assets", done: false }, { text: "Delete asks once and offers Undo for 10 seconds", done: false }]} more="3 more criteria and a plan in 4 steps." onopen={() => (lastAction = "open spec")} />
		</div>
		<div class="overflow-hidden rounded-panel border border-line bg-surface">
			<ProjectSpecSummary title="Add bulk select to the asset library" goal="People select a batch of assets, then delete them or move them to a folder." criteria={[{ text: "Shift-click selects a range of assets", done: true }, { text: "Delete asks once and offers Undo for 10 seconds", done: true }, { text: "Moving keeps the selection", done: false }]} more="2 more criteria and a plan in 4 steps." onopen={() => (lastAction = "open spec")}>
				<div class="pt-2"><CriteriaProgress done={3} total={5} /></div>
			</ProjectSpecSummary>
		</div>
		<div class="overflow-hidden rounded-panel border border-line bg-surface"><ProjectSpecSummary title="" loading /></div>
		<div class="overflow-hidden rounded-panel border border-line bg-surface"><ProjectSpecSummary title="Bulk select for assets" error="spec.md cannot be opened right now: the runner is offline." /></div>
		<div class="overflow-hidden rounded-panel border border-line bg-surface"><ProjectSpecSummary title="Bulk select for assets" empty="The spec is empty. Open it and write what should be built." onopen={() => (lastAction = "open spec")} /></div>
	</div>
</Demo>

<Demo name="PageCard" note="one card of a page made of cards (a project's page): a heading with what it counts or offers at its right, then padded content; flush for rows that reach the card's edges, with a picture and the kind read out" column>
	<div class="grid w-full grid-cols-1 items-start gap-4 sm:grid-cols-2">
		<PageCard title="Spec">
			{#snippet aside()}<a href="#PageCard" class="text-accent-text underline underline-offset-2">Open the spec</a>{/snippet}
			<p class="m-0 text-body">People select a batch of assets, then delete them or move them to a folder.</p>
			<CriteriaProgress done={2} total={6} />
		</PageCard>
		<PageCard title="Context" flush>
			{#snippet aside()}<Button variant="ghost" size="sm">Add from a board</Button><Button variant="ghost" size="sm">Attach</Button>{/snippet}
			<ProjectRow icon="note" kind="Note" title="Bulk select in the asset library" sub="On Dev, tab Context" onopen={() => {}} />
			<ProjectRow icon="repo" title="northport/atlas" mono sub="main, as a worktree" />
			<ProjectRow icon="file" title="panel-widths.pdf" mono sub="Attached by Alex, 1h ago" />
			<p class="m-0 px-4 py-2 text-small text-fg-muted">The agent reads what you add at its next step.</p>
		</PageCard>
	</div>
</Demo>

<Demo name="ProjectRow" note="one row of a section of a project's page: a worktree with its branch, changes and pull request; a read-only one with Make writable; a linked block with where it is; From Pinned, unfolded, with one item left out" column>
	<div class="w-full overflow-hidden rounded-panel border border-line bg-surface">
		<div class="flex flex-col divide-y divide-line">
			<ProjectRow icon="branch" title="northport/atlas" mono sub="ctr/bulk-select-for-assets" subMono meta={["+128 −14"]}>
				<Status label="2 files not committed" tone="warn" />
				<a href="#ProjectRow" class="text-accent-text underline underline-offset-2">#214, open</a>
				<a href="#ProjectRow" class="text-accent-text underline underline-offset-2">Git</a>
			</ProjectRow>
			<ProjectRow icon="lock" title="northport/design-tokens" mono sub="Read-only, on main">
				<Button variant="secondary" size="sm" onclick={() => (lastAction = "make writable")}>Make writable</Button>
			</ProjectRow>
			<ProjectRow kind="Note" title="Bulk select in the asset library" meta={["On Dev, tab Context", "Alex, 20 minutes ago"]} onopen={() => (lastAction = "open note")} />
			<ProjectRow kind="Code" title="BulkBar.svelte:1-6" mono meta={["On Dev, tab Context", "From northport/atlas"]} onopen={() => (lastAction = "open code")} />
			<ProjectRow icon="pin" title="From Pinned" expanded={pinnedRowOpen} ontoggle={() => (pinnedRowOpen = !pinnedRowOpen)} meta={["3 items, 1 left out"]} />
			{#if pinnedRowOpen}
				<ProjectRow depth={1} kind="Note" title="How we ship" meta={["On Dev"]}><Button variant="ghost" size="sm">Leave out</Button></ProjectRow>
				<ProjectRow depth={1} kind="Note" title="Tone of voice" muted meta={["Left out of this project"]}><Button variant="ghost" size="sm">Include</Button></ProjectRow>
				<ProjectRow depth={1} kind="Repository" title="northport/atlas" mono meta={["On Dev"]}><Button variant="ghost" size="sm">Leave out</Button></ProjectRow>
			{/if}
		</div>
	</div>
</Demo>

<Demo name="ProjectSections" note="the project sections: Spec with the next step as its footer (review, working, needs input, done), Worktrees and Context, as the project page stacks them; the footer's primary button takes the full width on a phone" column>
	<div class="flex w-full max-w-[860px] flex-col gap-4" data-project-sections>
		<ListSection label="Spec" count="0 of 5 criteria" open={sectionsOpen.spec} ontoggle={() => (sectionsOpen = { ...sectionsOpen, spec: !sectionsOpen.spec })}>
			<ProjectSpecSummary title="Add bulk select to the asset library" goal="People select a batch of assets, then delete them or move them to a folder. Reuse the bulk action bar from the users table, and offer Undo after a delete." criteria={[{ text: "Shift-click selects a range of assets", done: false }, { text: "Delete asks once and offers Undo for 10 seconds", done: false }]} more="3 more criteria and a plan in 4 steps." onopen={() => (lastAction = "open spec")} />
			<SpecActionBar flat state="draft" worktreeCount={1} onstart={() => (lastAction = "start")} ondiscard={() => (lastAction = "discard")} />
		</ListSection>
		<ListSection label="Spec" count="3 of 5 criteria" open ontoggle={() => {}}>
			<ProjectSpecSummary title="Add bulk select to the asset library" criteria={[{ text: "Shift-click selects a range of assets", done: true }, { text: "Delete asks once and offers Undo for 10 seconds", done: true }]} more="3 more criteria and a plan in 4 steps." onopen={() => (lastAction = "open spec")}>
				<div class="pt-2"><CriteriaProgress done={3} total={5} /></div>
			</ProjectSpecSummary>
			<SpecActionBar flat state="working" stepText="Step 3 of 4: bulk bar with Undo" onstop={() => (lastAction = "stop")} />
		</ListSection>
		<ListSection label="Spec" count="3 of 5 criteria" open ontoggle={() => {}}>
			<ProjectSpecSummary title="Add bulk select to the asset library" onopen={() => (lastAction = "open spec")} />
			<SpecActionBar flat state="needs-input" onstop={() => (lastAction = "stop")} />
		</ListSection>
		<ListSection label="Spec" count="5 of 5 criteria" open ontoggle={() => {}}>
			<ProjectSpecSummary title="Add bulk select to the asset library" onopen={() => (lastAction = "open spec")}>
				<div class="pt-2"><CriteriaProgress done={5} total={5} /></div>
			</ProjectSpecSummary>
			<SpecActionBar flat state="done" doneHead={DONE_BARS.review!.head} doneText={DONE_BARS.review!.text} actions={DONE_BARS.review!.actions} onaction={(id) => (lastAction = id)} onmore={() => (lastAction = "more")} />
		</ListSection>
		<ListSection label="Worktrees" count="1 of 2 writable" open={sectionsOpen.worktrees} ontoggle={() => (sectionsOpen = { ...sectionsOpen, worktrees: !sectionsOpen.worktrees })}>
			<ProjectRow icon="branch" title="northport/atlas" mono sub="ctr/bulk-select-for-assets" subMono meta={["No changes yet", "No pull request"]}><a href="#ProjectSections" class="text-accent-text underline underline-offset-2">Git</a></ProjectRow>
			<ProjectRow icon="lock" title="northport/design-tokens" mono sub="Read-only, on main"><Button variant="secondary" size="sm">Make writable</Button></ProjectRow>
		</ListSection>
		<ListSection label="Context" count="2 linked, 9 pinned" open ontoggle={() => {}}>
			<ProjectRow kind="Note" title="Bulk select in the asset library" meta={["On Dev, tab Context", "Alex, 20 minutes ago"]} onopen={() => {}} />
			<ProjectRow kind="Link" title="Support thread #4471" meta={["On Dev, tab Context", "support.northport.dev"]} onopen={() => {}} />
			<ProjectRow icon="pin" title="From Pinned" expanded={false} ontoggle={() => {}} meta={["9 items, 1 left out"]} />
		</ListSection>
		<ListSection label="Worktrees" count="No repository" open ontoggle={() => {}}>
			<p class="m-0 px-4 py-3 text-body text-fg-muted">No repository is attached: the agent works in this project's own files.</p>
		</ListSection>
	</div>
</Demo>

<Demo name="PaperFileTree" note="A / M / D badges, collapsible worktree, selected file" surface="paper">
	<div class="flex h-[240px] w-full overflow-hidden rounded-panel border border-line bg-surface">
		<PaperFileTree nodes={tree} selected={file} onselect={(p) => (file = p)} ontoggle={(p) => p === "atlas/" && (treeOpen = !treeOpen)} />
		<div class="flex min-w-0 flex-1 flex-col">
			<FilePathBar path="~/bulk-select/{file}" note={file === "spec.md" ? "Edits sync to the spec view" : "Worktree file, saved on edit"} />
		</div>
	</div>
</Demo>

<Demo name="FilePathBar" note="note, dirty dot, actions, long path" surface="paper" column>
	<FilePathBar path="~/bulk-select/spec.md" note="edits sync to spec view" />
	<FilePathBar path="~/bulk-select/atlas/apps/web/src/assets/AssetGrid.tsx" note="Worktree file, saved on edit" />
	<FilePathBar path="~/bulk-select/atlas/apps/web/src/assets/useAssetSelection.ts" note="unsaved" dirty>
		{#snippet actions()}
			<button type="button" class="rounded-control border-none bg-accent-hover px-[10px] py-[3px] font-sans text-small font-semibold text-accent-contrast" onclick={() => (lastAction = "save")}>Save</button>
		{/snippet}
	</FilePathBar>
</Demo>

<Demo name="GitCard" note="with commits and PR chip, read-only, empty, without its own commit list, collapsible (chevron before the name)" surface="paper" column>
	<GitCard repo="northport/atlas" branch="ctr/bulk-select" additions={84} deletions={12} actionLabel="Push branch" secondaryLabel="Pull" commits={gitCommits} onaction={() => (lastAction = "push branch")} onsecondary={() => (lastAction = "pull")} oncommit={(sha) => (lastAction = `commit ${sha}`)}>
		<DiffLines lines={diff} />
	</GitCard>
	<GitCard repo="northport/atlas" branch="ctr/bulk-select" additions={212} deletions={38} actionLabel="Open PR" actionDisabled commits={gitCommits} pr={{ number: 823, state: "open", url: "https://github.com/northport/atlas/pull/823" }} onaction={() => {}} />
	<GitCard repo="northport/design-system" branch="main, read-only" additions={0} deletions={0} readonly actionLabel="Read-only" commits={[]} onaction={() => {}} />
	<GitCard repo="northport/atlas" branch="ctr/bulk-select" additions={84} deletions={12} actionLabel="Commit" onaction={() => (lastAction = "commit")}>
		<DiffLines lines={diff} />
	</GitCard>
	<GitCard repo="northport/atlas" branch="ctr/bulk-select" additions={84} deletions={12} actionLabel="Commit" onaction={() => (lastAction = "commit")} collapsed={gitCollapsed} oncollapse={() => (gitCollapsed = !gitCollapsed)} summary="3 changed files, 2 commits">
		<DiffLines lines={diff} />
	</GitCard>
</Demo>

<Demo name="GitActionBar" note="per worktree: ahead / behind the base, changed files, the PR and whether it merges; Fetch always, Pull when the upstream is ahead, Update when behind the base; with a primary step, conflicting, checking, resolving, a merge half done, read-only; last action: {lastAction}" surface="paper" column>
	<div class="overflow-hidden rounded-panel border border-line">
		<GitActionBar base="main" ahead={3} behind={0} changed={0} pr={{ number: 823, url: "https://github.com/northport/atlas/pull/823", state: "open", mergeable: "mergeable" }} primary={{ label: "Merge" }} onprimary={() => (lastAction = "merge")} onfetch={() => (lastAction = "fetch")} onpull={() => (lastAction = "pull")} onupdate={() => (lastAction = "update")} />
		<GitActionBar base="main" ahead={3} behind={4} changed={2} upstreamBehind={1} primary={{ label: "Commit" }} onprimary={() => (lastAction = "commit")} onfetch={() => (lastAction = "fetch")} onpull={() => (lastAction = "pull")} onupdate={() => (lastAction = "update")} onpush={() => (lastAction = "push")} />
		<GitActionBar base="main" ahead={3} behind={2} changed={0} pr={{ number: 823, url: "https://github.com/northport/atlas/pull/823", state: "open", mergeable: "conflicting" }} primary={{ label: "Resolve conflicts" }} onprimary={() => (lastAction = "resolve")} onfetch={() => (lastAction = "fetch")} onupdate={() => (lastAction = "update")} />
		<GitActionBar base="main" ahead={3} behind={0} changed={0} pr={{ number: 823, url: "https://github.com/northport/atlas/pull/823", state: "open", mergeable: "unknown" }} primary={{ label: "Checking…", disabled: true }} onfetch={() => (lastAction = "fetch")} />
		<GitActionBar base="main" ahead={3} behind={2} changed={0} status="Resolving conflicts…" busy="primary" primary={{ label: "Resolve conflicts" }} onfetch={() => (lastAction = "fetch")} onupdate={() => (lastAction = "update")} />
		<GitActionBar base="main" ahead={3} behind={2} changed={2} status="A merge is half done, 2 in conflict" statusTone="amber" primary={{ label: "Finish or abort the merge…" }} onprimary={() => (lastAction = "finish")} onfetch={() => (lastAction = "fetch")} />
		<GitActionBar base="main" ahead={1} behind={0} changed={0} busy="fetch" onfetch={() => {}} />
		<GitActionBar base="main" ahead={3} behind={4} changed={2} readonly />
	</div>
</Demo>

<Demo name="ConflictCard" note="the files that conflict and the way out, working them out, the agent is resolving, read-only, collapsed beside another card (Show files opens it), collapsed, read-only; last action: {lastAction}" surface="paper" column>
	<ConflictCard title="atlas #823 conflicts with main" files={["apps/web/src/assets/AssetGrid.tsx", "bun.lock"]} onresolve={() => (lastAction = "resolve with the agent")} />
	<ConflictCard title="atlas #823 conflicts with main" files={[]} loading onresolve={() => {}} />
	<ConflictCard title="atlas #823 conflicts with main" files={["apps/web/src/assets/AssetGrid.tsx", "bun.lock"]} resolving onresolve={() => {}} />
	<ConflictCard title="main conflicts with this branch" files={Array.from({ length: 11 }, (_, i) => `src/file-${i + 1}.ts`)} readonly onresolve={() => {}} />
	<ConflictCard title="atlas #823 conflicts with main" files={CONFLICT_FILES} expanded={!!cardsOpen.conflict} ontoggle={cardToggle("conflict")} onresolve={() => (lastAction = "resolve with the agent")} />
	<ConflictCard title="atlas #823 conflicts with main" files={CONFLICT_FILES} readonly expanded={!!cardsOpen["conflict-ro"]} ontoggle={cardToggle("conflict-ro")} onresolve={() => {}} />
</Demo>

<Demo name="CriterionNote" note="beside an unticked criterion in the spec pane: the agent's Open: reason, blocked by base branch, open and closed, after the base moved with a conflict" surface="paper" column>
	<p class="m-0 text-small text-fg"><span aria-hidden="true">☐</span> The e2e covers a run with one open criterion<CriterionNote reason="the browser tests cannot run in this container" /></p>
	<p class="m-0 text-small text-fg"><span aria-hidden="true">☐</span> bun run check passes<CriterionNote reason="blocked by base branch" blocked={BLOCKED} expanded={noteOpen} ontoggle={() => (noteOpen = !noteOpen)} /></p>
	<p class="m-0 text-small text-fg"><span aria-hidden="true">☐</span> Typecheck is clean<CriterionNote reason="blocked by base branch" blocked={{ ...BLOCKED, count: 1, failures: BLOCKED.failures.slice(1), conflict: true }} /></p>
</Demo>

<Demo name="OpenCriteriaCard" note="a done project with criteria unticked: each with the agent's Open: reason when it gave one, saying pull requests stay drafts (or that its draft is marked ready once they are ticked or accepted), continuing, read-only, collapsed beside another card (Show criteria opens it), collapsed, read-only; last action: {lastAction}" surface="paper" column>
	<OpenCriteriaCard open={3} total={10} items={OPEN_ITEMS} oncontinue={() => (lastAction = "continue working")} onaccept={() => (lastAction = "accept as is")} />
	<OpenCriteriaCard open={1} total={10} items={OPEN_ITEMS.slice(0, 1)} continuing busy oncontinue={() => {}} onaccept={() => {}} />
	<OpenCriteriaCard open={9} total={12} items={Array.from({ length: 9 }, (_, i) => ({ text: `Criterion ${i + 1}`, reason: null }))} readonly oncontinue={() => {}} onaccept={() => {}} />
	<OpenCriteriaCard open={6} total={13} items={OPEN_MANY} expanded={!!cardsOpen.criteria} ontoggle={cardToggle("criteria")} oncontinue={() => (lastAction = "continue working")} onaccept={() => (lastAction = "accept as is")} />
	<OpenCriteriaCard open={6} total={13} items={OPEN_MANY} readonly expanded={!!cardsOpen["criteria-ro"]} ontoggle={cardToggle("criteria-ro")} oncontinue={() => {}} onaccept={() => {}} />
</Demo>

<Demo name="GitOperationDialog" note="a merge or rebase left half done: resolve with the agent, or abort; last action: {lastAction}">
	<Button variant="secondary" size="sm" onclick={() => (operationOpen = true)}>Open the dialog</Button>
</Demo>

{#if operationOpen}
	<GitOperationDialog repo="atlas" operation="merge" files={["apps/web/src/assets/AssetGrid.tsx", "bun.lock"]} onresolve={() => { lastAction = "resolve with the agent"; operationOpen = false; }} onabort={() => { lastAction = "abort the merge"; operationOpen = false; }} onclose={() => (operationOpen = false)} />
{/if}

<Demo name="DiffLines" note="plain; with line numbers, hunks, highlighted html and a max height" column>
	<DiffLines lines={diff} />
	<DiffLines lines={numbered} numbers maxHeight={150} />
</Demo>

<Demo name="DiffFileCard" note="open with truncated diff, collapsed, loading, each status" column>
	<DiffFileCard path="apps/web/src/assets/AssetGrid.tsx" status="M" additions={18} deletions={4} open={fileOpen} {truncated} loading={fullLoading} ontoggle={() => (fileOpen = !fileOpen)} ondiscard={() => (lastAction = "discard file")} onloadfull={() => { fullLoading = true; setTimeout(() => { fullLoading = false; truncated = false; }, 900); }}>
		<DiffLines lines={numbered} numbers />
	</DiffFileCard>
	<DiffFileCard path="apps/web/src/assets/useAssetSelection.ts" status="A" additions={66} deletions={0} open={false} ontoggle={() => {}} />
	<DiffFileCard path="apps/web/src/assets/LegacyAssetToolbar.tsx" status="D" additions={0} deletions={41} open loading ontoggle={() => {}} />
	<DiffFileCard path="apps/web/src/users/BulkActionBar.tsx → apps/web/src/shared/BulkActionBar.tsx" status="R" additions={2} deletions={2} open={false} ontoggle={() => {}} />
</Demo>

<Demo name="CommitList" note="uncommitted row, all changes, commits; empty">
	<div class="w-[280px] rounded-panel bg-surface p-[6px]">
		<CommitList {commits} selected={commitSel} dirtyCount={3} onselect={(v) => (commitSel = v)} />
	</div>
	<div class="w-[280px] self-start rounded-panel bg-surface p-[6px]">
		<CommitList commits={[]} selected="all" dirtyCount={0} onselect={() => {}} />
	</div>
</Demo>

<Demo name="CommitBox" note="empty disables Commit; Ctrl/⌘ + Enter commits; busy; nothing to commit">
	<div class="w-[280px]">
		<CommitBox message={commitMsg} busy={committing} oninput={(v) => (commitMsg = v)} oncommit={() => { committing = true; setTimeout(() => { committing = false; commitMsg = ""; }, 900); }} />
	</div>
	<div class="w-[280px]">
		<CommitBox message="Bulk bar with Undo" busy oninput={() => {}} oncommit={() => {}} />
	</div>
	<div class="w-[280px]">
		<CommitBox message="" placeholder="No changes to commit" disabled oninput={() => {}} oncommit={() => {}} />
	</div>
</Demo>

<Demo name="CodeView" note="plain text; highlighted html with line numbers" column>
	<div class="flex max-h-[220px] rounded-panel border border-line bg-surface"><CodeView text={code} /></div>
	<div class="flex max-h-[220px] rounded-panel border border-line bg-surface"><CodeView html={codeHtml} numbers /></div>
</Demo>

<Demo name="ImageViewer" note="placeholder when there is no src; scaled by zoom">
	<div class="flex h-[300px] w-full overflow-hidden rounded-panel border border-line">
		<ImageViewer name="bulk-select-sketch.png" {zoom} />
	</div>
</Demo>

<Demo name="ZoomButtons" note="drives the ImageViewer above (50%–300%)">
	<ZoomButtons {zoom} onzoomin={() => (zoom = Math.min(3, zoom + 0.25))} onzoomout={() => (zoom = Math.max(0.5, zoom - 0.25))} />
</Demo>

<Demo name="Composer" note="the new-project dialog's text field is the work composer with Work only: paste or drop files, attachment chips, / for commands, @ for files, the mic, the model; Create a spec first decides how the project starts and the button's word" column>
	<div class="max-w-[560px]">
		<Composer
			variant="work"
			rows={4}
			value={instr}
			placeholder="What should this project do? e.g. Add bulk select to the asset grid using the sketch and BulkActionBar. Keep Undo."
			{attachments}
			oninput={(v) => (instr = v)}
			onsend={() => {}}
			onattach={(files) => (attachments = [...attachments, ...files.map((f, i) => ({ id: `f${Date.now()}-${i}`, name: f.name }))])}
			onremoveattachment={(id) => (attachments = attachments.filter((a) => a.id !== id))}
			commands={[{ name: "attach", summary: "Attach files from this device" }, { name: "model", summary: "Choose the agent and model" }]}
			files={["apps/web/src/users/BulkActionBar.tsx", "apps/web/src/assets/AssetGrid.tsx", "docs/bulk-select.md"]}
			onmention={(path) => (attachments = [...attachments, { id: `m${Date.now()}`, name: path.split("/").pop()! }])}
			modelLabel="Claude Opus, high"
			onpickmodel={() => {}}
			dictation={{ listening: false, supported: true, ontoggle: () => {} }}
			mode="work"
			specFirst={specFirstDemo}
			onspecfirst={(on) => (specFirstDemo = on)}
		/>
	</div>
</Demo>

<Demo name="SelectionChips" note="removable chips; empty sentence" column>
	<SelectionChips {chips} onremove={(id) => (chips = chips.filter((c) => c.id !== id))} />
	<SelectionChips chips={[]} onremove={() => {}} />
</Demo>

<Demo name="ProjectBranchChoice" note="which branch a new project works on in one repository, in the create-project dialog's popover: a new branch from the workspace's, from another one, or an existing branch (its commits, its pushes); the remote's branches with their last commit; last, the composer's two-way choice (kinds new and existing) as cards, with tags" column>
	<div class="w-[360px] self-start rounded-panel border border-line bg-surface shadow-overlay">
		<ProjectBranchChoice
			defaultBranch="main"
			kind={branchKind}
			branch={pickedBranch}
			branches={BRANCHES.filter((b) => b.includes(branchQuery.trim()))}
			details={BRANCH_DETAILS}
			query={branchQuery}
			onquery={(v) => (branchQuery = v)}
			onkind={(k) => (branchKind = k)}
			onpick={(b) => (pickedBranch = b)}
		/>
	</div>
	<div class="w-[360px] self-start rounded-panel border border-line bg-surface shadow-overlay"><ProjectBranchChoice defaultBranch="main" kind="new" branch="" branches={[]} onkind={() => {}} onpick={() => {}} /></div>
	<div class="w-[380px] self-start rounded-panel border border-line bg-surface shadow-overlay">
		<ProjectBranchChoice
			kinds={["new", "existing"]}
			defaultBranch="main"
			kind="existing"
			branch="feat/bulk-select"
			branches={BRANCHES}
			details={BRANCH_DETAILS}
			tags={{ "feat/bulk-select": ["PR #412"] }}
			onkind={() => {}}
			onpick={() => {}}
		/>
	</div>
</Demo>

<Demo name="WorktreeChecklist" note="checked rows get the new worktree / read-only switch, and a worktree its branch button (with onbranch); a repo from the context is locked on; a repo still cloning is disabled with a note; a repo marked read-only in the workspace cannot be switched; empty" column>
	<div class="max-w-[560px]"><WorktreeChecklist {repos} ontoggle={toggleRepo} onmode={setMode} onbranch={(id) => (branchNote = `Branch of ${id}`)} /></div>
	{#if branchNote}<span class="text-small text-fg-muted">{branchNote}</span>{/if}
	<div class="max-w-[560px]"><WorktreeChecklist repos={[]} emptyText="Add a repo block to the workspace to give the project a worktree." ontoggle={() => {}} onmode={() => {}} /></div>
</Demo>

<Demo name="ShareAccessRow" column>
	<div class="max-w-[480px]">
		<ShareAccessRow label="Anyone in Northport">
			<select value={access} onchange={(e) => (access = e.currentTarget.value)} aria-label="Access for anyone in Northport" class="rounded-control border border-line-strong bg-surface px-[8px] py-[5px] text-small text-fg">
				<option value="view">Can view</option>
				<option value="edit">Can edit</option>
				<option value="none">No access</option>
			</select>
		</ShareAccessRow>
	</div>
</Demo>

<Demo name="ToggleRow" note="on, off without description" column>
	<div class="flex max-w-[480px] flex-col gap-[12px]">
		<ToggleRow title="Delete project worktrees when done" description="When its pull request is merged, or when you mark the project done. Checkouts with unpushed work are kept; branches stay on the remote." checked={autoDelete} onchange={(v) => (autoDelete = v)} />
		<ToggleRow title="Require review before merge" checked={false} onchange={() => {}} />
	</div>
</Demo>

<Demo name="DangerRow" note="idle and busy" column>
	<div class="flex max-w-[480px] flex-col gap-[12px]">
		<DangerRow title="Archive workspace" description="Stops the runtime; files are kept for the retention period" actionLabel="Archive" busy={archiving} onaction={() => { archiving = true; setTimeout(() => (archiving = false), 900); }} />
		<DangerRow title="Delete project" description="Its worktrees and project shell are removed. Linked blocks stay on the workspace canvas." actionLabel="Deleting" busy onaction={() => {}} />
	</div>
</Demo>

<Demo name="TerminalFrame" note="body; starting; offline with Reconnect; a short notice after copying; attached straight to the runner (direct)" surface="deep">
	<div class="grid w-full grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-[12px]">
		<div class="flex h-[130px] overflow-hidden rounded-panel border border-line">
			<TerminalFrame>
				<div class="whitespace-pre-wrap text-fg-muted">~/bulk-select $ git status</div>
				<div class="whitespace-pre-wrap">On branch ctr/bulk-select</div>
				<div class="whitespace-pre-wrap">nothing to commit, working tree clean</div>
				<div><span class="text-accent-text">~/bulk-select $</span></div>
			</TerminalFrame>
		</div>
		<div class="flex h-[130px] overflow-hidden rounded-panel border border-line"><TerminalFrame message="Starting shell…" /></div>
		<div class="flex h-[130px] overflow-hidden rounded-panel border border-line"><TerminalFrame notice="Copied"><span class="text-fg-muted">$ bun test</span></TerminalFrame></div>
		<div class="flex h-[130px] overflow-hidden rounded-panel border border-line"><TerminalFrame message="Runner offline" onreconnect={() => (lastAction = "reconnect")} /></div>
		<div class="flex h-[130px] overflow-hidden rounded-panel border border-line"><TerminalFrame direct><span class="text-fg-muted">~ $ tail -f build.log</span></TerminalFrame></div>
	</div>
</Demo>
