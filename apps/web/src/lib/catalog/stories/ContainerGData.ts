import type { CommitPickerItem, DiffLine, NextStepAction } from "@yard/shared/ui";
import type { PlanPhase, PlanStep } from "#lib/docs/demos/PlanSteps.svelte";

const PLAN_TEXT = ["Read linked blocks and BulkActionBar.tsx", "Plan the selection model", "Selection state + shift-range", "Bulk bar with Undo", "Wire the asset grid", "Run tests and verify criteria"];
const KINDS = ["read", "plan", "edit", "edit", "edit", "verify"];
export const planAt = (current: number, running: boolean): PlanStep[] =>
	PLAN_TEXT.map((text, i) => ({ id: `s${i}`, text, kind: KINDS[i], state: i < current ? "done" : i === current && running ? "running" : "pending" }));

export const planPhases: PlanPhase[] = [
	{ id: "p1", title: "Parser and contract", commit: "3f2a1c9", steps: [{ id: "a", text: "1. Parser in packages/shared", state: "done" }, { id: "b", text: "2. Contract field on Container", state: "done" }] },
	{ id: "p2", title: "Computer and API", current: true, steps: [{ id: "c", text: "3. Computer reads .yard/progress.md", state: "running", note: "Event emitted; still missing on computer reconnect." }, { id: "d", text: "4. API column and broadcast", state: "pending" }, { id: "e", text: "5. Migration: needs a decision on the column type", state: "blocked" }] },
	{ id: "p3", title: "Sidebar", steps: [{ id: "f", text: "6. Row shows the phase", state: "pending" }] },
];
export const planLong: PlanStep[] = [
	{ id: "l1", text: "Read the sketch, the asset grid and every consumer of BulkActionBar across apps/web and packages/ui before touching anything", state: "done", kind: "read" },
	{ id: "l2", text: "Selection state + shift-range", state: "pending", kind: "edit" },
];

const CLOSE: NextStepAction = { id: "close", label: "Close project" };
const TAKE: NextStepAction = { id: "take-files", label: "Take files into the workspace…" };
const PUSHED = "Push branch: everything committed is already on GitHub.";
export const DONE_BARS: Record<string, { head: string; text: string; actions: NextStepAction[] }> = {
	"no-repo": { head: "Done", text: "No repository is attached, so there is nothing to push. What was made is in this project's files.", actions: [TAKE, { ...CLOSE, primary: true }] },
	push: { head: "Done", text: "atlas has commits that are not on GitHub yet. Push them, then open pull requests.", actions: [{ id: "push", label: "Push branch", primary: true }, { id: "prs", label: "Open PRs", reason: "Open PRs: push first, a pull request is opened from the branch on GitHub." }] },
	"push-open": { head: "9/10, 1 open", text: "atlas has commits that are not on GitHub yet. Push them, then open pull requests.", actions: [{ id: "push", label: "Push branch" }, { id: "prs", label: "Open PRs", primary: true }] },
	"open-prs": { head: "Done", text: "The branches are on GitHub. Open pull requests to get them reviewed.", actions: [{ id: "push", label: "Push branch", reason: PUSHED }, { id: "prs", label: "Open PRs", primary: true }] },
	review: { head: "PRs open", text: "atlas #823 is waiting for review. Merge when it is approved.", actions: [{ id: "push", label: "Push branch", reason: PUSHED }, { id: "merge-close", label: "Merge PRs and finish", primary: true, more: [{ id: "merge", label: "Merge PRs only" }] }] },
	operation: { head: "A merge is half done", text: "atlas is in the middle of a merge with 2 files in conflict. Finish it with the agent or abort it; nothing else can be done in that worktree until then.", actions: [{ id: "finish", label: "Finish or abort…", primary: true }, { id: "merge", label: "Merge PRs", reason: "Merge PRs: the merge in atlas has to be finished or aborted first." }] },
	uncommitted: { head: "Uncommitted changes", text: "atlas has 3 changed files. They are not part of what was pushed: commit them (or discard them) in the Git tab before pushing or merging.", actions: [{ id: "git", label: "Review and commit", primary: true }, { id: "merge", label: "Merge PRs", reason: "Merge PRs: commit or discard the changed files first." }] },
	conflict: { head: "PR conflicts", text: "atlas #823 conflicts with main, so GitHub cannot merge it. Resolve the conflicts, push, then merge.", actions: [{ id: "resolve", label: "Resolve conflicts", primary: true }, { id: "merge", label: "Merge PRs", reason: "Merge PRs: atlas #823 conflicts with main." }] },
	checking: { head: "PRs open", text: "GitHub is still working out whether atlas #823 can be merged.", actions: [{ id: "merge", label: "Checking merge status…", primary: true, pending: true, reason: "Merge PRs: waiting for GitHub. This checks again by itself." }] },
	"criteria-open": { head: "Criteria open", text: "atlas #823 can be merged, but 1 criterion is still open in the spec. Continue working on it, or accept the project as it is, before merging.", actions: [{ id: "criteria", label: "Review criteria", primary: true }, { id: "push", label: "Push branch", reason: PUSHED }, { id: "merge-close", label: "Merge PRs and finish", reason: "Merge PRs: 1 criterion is still open: continue working or accept it first." }] },
	"criteria-end": { head: "9 of 10 met, 1 open", text: "1 criterion is still open in the spec. Continue working on it, or accept the project as it is, before closing it. No repository is attached, so there is nothing to push. What was made is in this project's files.", actions: [{ id: "criteria", label: "Review criteria", primary: true }, TAKE] },
	merged: { head: "Merged", text: "The branches are merged. Close the project to archive it; it can be reopened later.", actions: [{ id: "view-prs", label: "View merged PRs" }, { ...CLOSE, primary: true }] },
};
export const DONE_KINDS = Object.keys(DONE_BARS);

export const BLOCKED = {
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
export const OPEN_ITEMS = [
	{ text: "The spec-flow e2e covers a run with one open criterion", reason: "the browser tests cannot run in this container" },
	{ text: "Works on a 390px phone screen", reason: null },
	{ text: "bun run check passes", reason: "blocked by base branch", blocked: BLOCKED },
];
export const OPEN_MANY = Array.from({ length: 6 }, (_, i) => ({ text: `Criterion ${i + 1} of the spec, written out at the length a real one has`, reason: i % 2 ? null : "the browser tests cannot run in this container" }));
export const CONFLICT_FILES = ["apps/web/src/assets/AssetGrid.tsx", "apps/web/src/assets/AssetRow.tsx", "bun.lock"];

export const diff: DiffLine[] = [
	{ type: "add", text: "export function useAssetSelection(ids) {" },
	{ type: "add", text: "  const range = useShiftRange(ids)" },
	{ type: "ctx", text: "  …" },
	{ type: "del", text: "    <Grid cols={cols}>" },
	{ type: "add", text: "    <Grid cols={cols} aria-multiselectable>" },
];
export const numbered: DiffLine[] = [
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
export const gitCommits = [
	{ sha: "a41f9c2d", short: "a41f9c", message: "Selection state + shift-range" },
	{ sha: "7be03d15", short: "7be03d", message: "Bulk bar with Undo" },
];
export const commits: CommitPickerItem[] = [
	{ sha: "7be03d15", short: "7be03d", message: "Bulk bar with Undo", author: "Claude Opus", when: "4m ago" },
	{ sha: "a41f9c2d", short: "a41f9c", message: "Selection state + shift-range, including the keyboard path for range select", author: "Claude Opus", when: "12m ago" },
	{ sha: "19cc0e7a", short: "19cc0e", message: "Scaffold useAssetSelection", author: "Alex Kim", when: "2h ago" },
];
export const code = ["export function BulkActionBar({ count, onUndo }) {", "  if (!count) return null", "  return (", '    <Bar role="toolbar">', "      <span>{count} selected</span>", "      <Button onClick={onUndo}>Undo</Button>", "    </Bar>", "  )", "}"].join("\n");
export const codeHtml =
	'<span class="hljs-keyword">export function</span> <span class="hljs-title">useAssetSelection</span>(ids) {\n  <span class="hljs-comment">// shift-click selects the range between the anchor and the target</span>\n  <span class="hljs-keyword">const</span> range = useShiftRange(ids)\n  <span class="hljs-keyword">return</span> { range, size: <span class="hljs-number">0</span>, label: <span class="hljs-string">"assets"</span> }\n}';

export const SKETCH = `data:image/svg+xml,${encodeURIComponent(
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 110"><rect width="320" height="110" fill="gray" fill-opacity="0.08"/>${[0, 1, 2, 3]
		.flatMap((col) => [0, 1].map((row) => `<rect x="${16 + col * 74}" y="${12 + row * 46}" width="62" height="36" rx="3" fill="gray" fill-opacity="${(col + row) % 3 === 1 ? 0.45 : 0.18}" stroke="${(col + row) % 3 === 1 ? "black" : "none"}" stroke-opacity="0.7" stroke-width="2"/>`))
		.join("")}</svg>`,
)}`;
