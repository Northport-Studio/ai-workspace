<script lang="ts">
	import type { PlanPhase, PlanStep } from "#lib/docs/demos/PlanSteps.svelte";
	type PaperFileNode = { path: string; name: string; depth: number; dir: boolean; open?: boolean; badge?: "A" | "M" | "D" | "C" };
	import {
		Composer,
		Button,
		CommitBox,
		CommitPicker,
		CriteriaProgress,
		DiffLines,
		FilePathBar,
		ImageViewer,
		PaperPane,
		PlanBar,
		ShareAccessRow,
		CriterionNote,
		GitActionBar,
		GitOperationDialog,
		ListSection,
		ProjectSpecSummary,
		Status,
		SpecSkeleton,
		TerminalFrame,
		WorktreeChecklist,
		ProjectBranchChoice,
		type ProjectBranchKind,
		Tabs,
		ZoomButtons,
		type CommitPickerItem,
		type DiffLine,
		type ComposerAttachment,
		type NextStepAction,
		type WorktreeMode,
		type ViewTab,
		type WorktreeRepo,
	} from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	// The project sections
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
		{ id: "p2", title: "Computer and API", current: true, steps: [{ id: "c", text: "3. Computer reads .yard/progress.md", state: "running", note: "Event emitted; still missing on computer reconnect." }, { id: "d", text: "4. API column and broadcast", state: "pending" }, { id: "e", text: "5. Migration: needs a decision on the column type", state: "blocked" }] },
		{ id: "p3", title: "Sidebar", steps: [{ id: "f", text: "6. Row shows the phase", state: "pending" }] },
	];
	const planLong: PlanStep[] = [
		{ id: "l1", text: "Read the sketch, the asset grid and every consumer of BulkActionBar across apps/web and packages/ui before touching anything", state: "done", kind: "read" },
		{ id: "l2", text: "Selection state + shift-range", state: "pending", kind: "edit" },
	];
	// The done bar: the sentence and the buttons the app derives from a project's worktrees (`doneBar`).
	const CLOSE: NextStepAction = { id: "close", label: "Close project" };
	const TAKE: NextStepAction = { id: "take-files", label: "Take files into the workspace…" };
	const DONE_BARS: Record<string, { head: string; text: string; actions: NextStepAction[] }> = {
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
			actions: [{ id: "criteria", label: "Review criteria", primary: true }, { id: "push", label: "Push branch", reason: "Push branch: everything committed is already on GitHub." }, { id: "merge-close", label: "Merge PRs and finish", reason: "Merge PRs: 1 criterion is still open: continue working or accept it first." }, CLOSE],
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
	const commits: CommitPickerItem[] = [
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
	<Tabs variant="underline" items={TABS.map((t) => ({ value: t.id, label: t.label, icon: t.icon, count: t.count }))} value={tab} label="Project views" onchange={(id) => (tab = id)} />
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




















{#if operationOpen}
	<GitOperationDialog repo="atlas" operation="merge" files={["apps/web/src/assets/AssetGrid.tsx", "bun.lock"]} onresolve={() => { lastAction = "resolve with the agent"; operationOpen = false; }} onabort={() => { lastAction = "abort the merge"; operationOpen = false; }} onclose={() => (operationOpen = false)} />
{/if}















