import type { BlockAction, CanvasTool, ContextBoxItem, FilePreviewText, NotePreviewLine, ReferencePickerItem, RepoPickerItem, RepoRefRow } from "@yard/shared/ui";
import type { OrganizeItem } from "@yard/shared/canvas";

export const origin = typeof location === "undefined" ? "" : location.origin;
export const previewImage = `${origin}/og.png`;
export const brokenImage = `${origin}/robots.txt`;

export const notePreview: NotePreviewLine[] = [
	{ kind: "h", text: "Bulk select in the asset library" },
	{ kind: "p", text: "Teams with big libraries delete assets one at a time. Let people select a batch and act on it." },
	{ kind: "li", text: "Delete" },
	{ kind: "li", text: "Move to folder" },
];
export const longPreview: NotePreviewLine[] = [
	...notePreview,
	{ kind: "todo", text: "Confirm the Undo window with support", done: true },
	{ kind: "todo", text: "Check shift-range against the users table" },
	{ kind: "p", text: "Hannah's sketch shows a floating bar at the bottom of the grid; reuse BulkActionBar from the users screen rather than building a second one." },
];
// What a note's document walk gives: numbered items with their number and depth, a quote, code, a divider and a table.
export const richPreview: NotePreviewLine[] = [
	{ kind: "h", text: "Rollout" },
	{ kind: "ol", text: "Ship behind the flag", number: 1, depth: 0 },
	{ kind: "ol", text: "Turn it on for the pilot teams", number: 2, depth: 0 },
	{ kind: "ol", text: "Northport first", number: 1, depth: 1 },
	{ kind: "ol", text: "Then Fjord", number: 2, depth: 1 },
	{ kind: "ol", text: "Remove the flag", number: 3, depth: 0 },
	{ kind: "p", text: "Later, picking up where the plan stopped:" },
	{ kind: "ol", text: "Write the changelog", number: 4, depth: 0 },
	{ kind: "ol", text: "Tell support", number: 5, depth: 0 },
	{ kind: "quote", text: "Keep it calm: no banner, no modal." },
	{ kind: "code", text: "flags.enable(\"bulk-select\")\nflags.audience(\"pilot\")" },
	{ kind: "rule", text: "" },
	{ kind: "row", text: "Team, Seats, Since", cells: ["Team", "Seats", "Since"], header: true },
	{ kind: "row", text: "Northport, 42, May", cells: ["Northport", "42", "May"] },
	{ kind: "row", text: "Fjord, 17, June", cells: ["Fjord", "17", "June"] },
];
export const contextItems: ContextBoxItem[] = [
	{ id: "ci1", kind: "note", title: "Tokens only", text: "Never raw hex.\nSpacing from the scale.", x: 0, y: 0, w: 280, h: 160, badge: "In 1 project" },
	{ id: "ci2", kind: "note", title: "Undo", text: "Destructive actions offer Undo.", x: 320, y: 40, w: 280, h: 140 },
	{ id: "ci3", kind: "image", x: 60, y: 220, w: 460, h: 240, title: "component-sheet.png", src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='230' height='120'%3E%3Crect width='230' height='120' fill='%23fbfaf8'/%3E%3Crect x='16' y='18' width='90' height='12' rx='3' fill='%231b1a20'/%3E%3Crect x='16' y='42' width='198' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='16' y='58' width='160' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='16' y='84' width='64' height='20' rx='6' fill='%237c5cf0'/%3E%3C/svg%3E" },
];
// File previews: the app renders and sanitises Markdown and highlights code; these are what it hands over.
export const mdPreview: FilePreviewText = {
	status: "ready",
	truncated: false,
	text: "",
	html: "<h1>Asset library brief</h1><p>Teams with big libraries delete assets <strong>one at a time</strong>.</p><ul><li>Select a batch</li><li>Move, tag or delete it</li></ul><pre><code>bulk.select(ids)</code></pre>",
};
export const codePreview: FilePreviewText = {
	status: "ready",
	truncated: true,
	text: "",
	lines: [
		'<span class="hljs-keyword">fn</span> <span class="hljs-title function_">main</span>() {',
		'    <span class="hljs-keyword">let</span> <span class="hljs-variable">assets</span> = <span class="hljs-title function_ invoke__">load</span>(<span class="hljs-string">&quot;library.json&quot;</span>);',
		'    <span class="hljs-built_in">println!</span>(<span class="hljs-string">&quot;{} assets&quot;</span>, assets.<span class="hljs-title function_ invoke__">len</span>());',
		"}",
	],
};
export const htmlPreview: FilePreviewText = {
	status: "ready",
	truncated: false,
	text: "",
	lines: ['<span class="hljs-tag">&lt;<span class="hljs-name">button</span> <span class="hljs-attr">class</span>=<span class="hljs-string">&quot;bulk&quot;</span>&gt;</span>Delete 12<span class="hljs-tag">&lt;/<span class="hljs-name">button</span>&gt;</span>'],
};
// A repository file with a rendered view: the app hands over the Markdown as HTML and the JSON parsed.
export const packageJson = {
	name: "@northport/atlas",
	version: "2.5.0",
	private: true,
	scripts: { dev: "vite dev", build: "vite build", test: "vitest run" },
	dependencies: { svelte: "^5.0.0", zod: "^4.0.0" },
	workspaces: ["apps/*", "packages/*"],
	engines: { node: ">=22" },
};
export const packageJsonHtml = JSON.stringify(packageJson, null, 2)
	.split("\n")
	.map((line) => line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"([^"]+)":/, '<span class="hljs-attr">&quot;$1&quot;</span>:'))
	.join("\n");
export const readmeRaw = ["# Asset library brief", "", "Teams with big libraries delete assets **one at a time**.", "", "- Select a batch", "- Move, tag or delete it"];
export const textPreview: FilePreviewText = { status: "ready", truncated: false, text: "Interview 4, Hannah\n- deletes 40 assets every Friday\n- wants an undo, not a confirm" };
export const sketch =
	"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='230' height='120'%3E%3Crect width='230' height='120' fill='%23fbfaf8'/%3E%3Crect x='16' y='18' width='90' height='12' rx='3' fill='%231b1a20'/%3E%3Crect x='16' y='42' width='198' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='16' y='84' width='64' height='20' rx='6' fill='%237c5cf0'/%3E%3C/svg%3E";

/** One tile of every kind a group can hold: a group inside it is one tile. */
export const contextKinds: ContextBoxItem[] = [
	...contextItems,
	{ id: "ci9", kind: "group", title: "Dark mode", meta: "4 blocks" },
	{ id: "ci4", kind: "file", title: "asset-library-brief.pdf", meta: "2.4 MB, PDF" },
	{ id: "ci5", kind: "link", title: "Support thread #4471", meta: "support.northport.dev" },
	{ id: "ci6", kind: "code", title: "BulkActionBar.tsx", meta: "apps/web/src/users/BulkActionBar.tsx:1–14" },
	{ id: "ci7", kind: "repo", title: "northport/atlas", meta: "main" },
	{ id: "ci8", kind: "image", title: "still-uploading.png", lifted: true },
];

// ── ReferencePicker ──────────────────────────────────────────────────────
export const referenceOptions: ReferencePickerItem[] = [
	{ id: "b1", kind: "note", title: "Bulk select in the asset library", meta: "Note", group: "On this canvas" },
	{ id: "b2", kind: "image", title: "hannah-sketch.png", meta: "Image", group: "On this canvas" },
	{ id: "b3", kind: "code", title: "BulkActionBar.tsx", meta: "Code", group: "On this canvas" },
	{ id: "w1", kind: "context", title: "UI rules", meta: "Group", group: "Workspace canvas, linked when added" },
	{ id: "w2", kind: "file", title: "asset-library-brief-with-a-very-long-name-2026.pdf", meta: "PDF, 2.4 MB", group: "Workspace canvas, linked when added" },
	{ id: "r1", kind: "repo", title: "northport/atlas", meta: "ctr/bulk-select", group: "Repositories" },
];
export const SHEET =
	"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='140'%3E%3Crect width='300' height='140' fill='%23ffffff'/%3E%3Crect x='18' y='20' width='110' height='12' rx='3' fill='%231b1a20'/%3E%3Crect x='18' y='46' width='264' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='18' y='62' width='200' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='18' y='96' width='70' height='22' rx='6' fill='%237c5cf0'/%3E%3C/svg%3E";
export const pickerRepos: RepoPickerItem[] = [
	{ id: "r1", name: "northport/atlas", private: true, description: "Web app, API and the design system", branch: "main", onCanvas: true },
	{ id: "r2", name: "northport/mobile-app", private: true, description: "iOS and Android clients", branch: "develop" },
	{ id: "r3", name: "northport/docs", private: false, branch: "main" },
	{ id: "r4", name: "northport/infrastructure-and-deployment-automation", private: true, description: "Terraform modules, deploy pipelines and the runbooks that go with them", branch: "main" },
	{ id: "r5", name: "northport/design-tokens", private: false, description: "Colour, type and spacing tokens", branch: "main" },
];
export const linked: { id: string; kind: "link" | "context"; title: string }[] = [
	{ id: "l1", kind: "link", title: "Support thread #4471" },
	{ id: "cx1", kind: "context", title: "UI rules" },
];
export const bulkBar = ["export function BulkActionBar({", "  noun, count, onClear, actions", "}: Props) {", "  if (!count) return null", "  return <Bar sticky>…</Bar>", "}"];
export const bulkBarHtml = [
	'<span class="hljs-keyword">export</span> <span class="hljs-keyword">function</span> <span class="hljs-title">BulkActionBar</span>({',
	"  noun, count, onClear, actions",
	'}: <span class="hljs-type">Props</span>) {',
	'  <span class="hljs-keyword">if</span> (!count) <span class="hljs-keyword">return</span> <span class="hljs-literal">null</span>',
	'  <span class="hljs-keyword">return</span> &lt;<span class="hljs-name">Bar</span> <span class="hljs-attr">sticky</span>&gt;…&lt;/<span class="hljs-name">Bar</span>&gt;',
	"}",
];
export const blockActions: BlockAction[] = [
	{ id: "expand", label: "Expand", icon: "expand" },
	{ id: "ask", label: "Ask the agent", icon: "chat" },
	{ id: "delete", label: "Delete…", tone: "danger", overflow: true },
];
export const allBranches = ["main", "develop", "release/2.4", "release/2.5", "feat/bulk-select", "feat/asset-folders", "feat/audit-trail", "fix/shift-range", "fix/undo-toast", "chore/deps", "spike/webgl-thumbnails"];
export const refPulls: RepoRefRow[] = [
	{ id: "pr:42", number: 42, title: "Bulk select in the asset grid", branch: "feat/bulk-select", meta: "mira, into main, 2h ago", url: "#", tags: [{ label: "Checks failing", tone: "danger" }] },
	{ id: "pr:39", number: 39, title: "Audit trail for deletions", branch: "feat/audit-trail", meta: "jonas, into main, 1d ago", url: "#", tags: [{ label: "Conflicts", tone: "warn" }, { label: "Checks passed", tone: "ok" }] },
	{ id: "pr:37", number: 37, title: "Faster thumbnails", branch: "spike/webgl-thumbnails", meta: "ext-dev, into main, 3d ago", url: "#", tags: [{ label: "Draft", tone: "neutral" }], blocked: "From a fork: its branch is not in this repository, so no project can push to it." },
];
export const tools: CanvasTool[] = [
	{ id: "block", label: "Block", icon: "plus" },
	{ id: "upload", label: "Upload" },
	{ id: "link", label: "Link" },
	{ id: "repo", label: "Repo" },
	{ id: "context", label: "Group" },
	{ id: "organize", label: "Organize…", icon: "grid", title: "Tidy the canvas by type or into islands", divider: true },
	{ id: "undo", label: "Undo", icon: "undo", iconOnly: true, title: "Undo move (Ctrl Z)", divider: true },
	{ id: "redo", label: "Redo", icon: "redo", iconOnly: true, title: "Nothing to redo", disabled: true },
];
export const verticalTools: CanvasTool[] = [
	{ id: "add", label: "Add", icon: "plus", title: "Add a block", keys: "⇧A", expanded: false },
	{ id: "note", label: "Add note", icon: "note", primary: false, title: "Add a note", keys: "N" },
	{ id: "upload", label: "Upload", icon: "upload", primary: false, title: "Upload files", keys: "U" },
	{ id: "organize", label: "Organize…", icon: "broom", primary: false, title: "Organize the canvas", keys: "⇧O" },
	{ id: "undo", label: "Undo", icon: "undo", primary: false, divider: true, title: "Undo move", keys: "⌘Z" },
	{ id: "redo", label: "Redo", icon: "redo", primary: false, title: "Nothing to redo", keys: "⇧⌘Z", disabled: true },
	{ id: "settings", label: "Canvas settings", icon: "sliders", primary: false, divider: true, title: "Canvas settings", keys: "⇧S", expanded: false },
];
export const shortcutGroups = [
	{ group: "Add", items: [{ label: "Add a block…", keys: "⇧A" }, { label: "Add a note", keys: "N" }, { label: "Add a repository…", keys: "⇧R" }, { label: "Upload files", keys: "U" }] },
	{ group: "Canvas", items: [{ label: "Organize the canvas…", keys: "⇧O" }, { label: "Undo", keys: "⌘Z" }, { label: "Select all", keys: "⌘A" }] },
	{ group: "General", items: [{ label: "Keyboard shortcuts", keys: "?" }, { label: "Switch view (Canvas, Spec, Files, Git)", keys: "1" }] },
];
export const organizeItems: OrganizeItem[] = [
	{ id: "o1", type: "note", x: 40, y: 40, w: 280, h: 160 },
	{ id: "o2", type: "note", x: 300, y: 120, w: 280, h: 90 },
	{ id: "o3", type: "image", x: 120, y: 260, w: 230, h: 180 },
	{ id: "o4", type: "link", x: 1300, y: 80, w: 240, h: 110 },
	{ id: "o5", type: "repo", x: 1200, y: 600, w: 280, h: 140 },
	{ id: "o6", type: "code", x: 1500, y: 640, w: 290, h: 200, repoBlockId: "o5" },
	{ id: "o7", type: "note", x: 700, y: 900, w: 280, h: 120 },
	{ id: "o8", type: "file", x: 1900, y: 300, w: 240, h: 90 },
	{ id: "o9", type: "context", x: 600, y: 420, w: 300, h: 220 },
];

export const refBranches: RepoRefRow[] = allBranches.slice(0, 5).map((branch) => ({ id: `branch:${branch}`, title: branch, current: branch === "main" }));
export const refIntents = (row: RepoRefRow) => (row.number !== undefined ? [{ id: "work", label: "Work on it" }, { id: "conflicts", label: "Fix conflicts" }, { id: "checks", label: "Fix review comments / CI" }, { id: "review", label: "Review" }] : [{ id: "work", label: "Work on it" }, { id: "review", label: "Review" }]);
export const linkActions = (expanded: boolean): BlockAction[] => [blockActions[0]!, blockActions[1]!, { id: "link", label: "Link to project", menu: true, expanded, overflow: true }, { id: "pin", label: "Pin", overflow: true }, blockActions[2]!];
export const projectActions: BlockAction[] = [blockActions[0]!, { id: "open-file", label: "Open in Files", icon: "folder" }, blockActions[1]!, { id: "take", label: "Take into workspace", overflow: true }, { id: "preview-off", label: "Hide preview", overflow: true }, blockActions[2]!];
export const FILES: Record<string, string[]> = {
	"apps/web/src/users/BulkActionBar.tsx": bulkBar,
	"apps/web/src/hooks/useShiftRange.ts": ["export function useShiftRange(ids) {", "  const anchor = useRef(null)", "  return (id, e) => {", "    if (!e.shiftKey) return [id]", "    …", "}"],
	"apps/web/src/assets/AssetGrid.tsx": ["export function AssetGrid({ assets }) {", "  const cols = useBreakpoint() < 768 ? 2 : 5", "  return <Grid cols={cols}>…</Grid>", "}"],
};
export const DIRS = ["apps/web/src/users", "apps/web/src/hooks", "apps/web/src/assets"];
export const atlasProjects = [
	{ id: "p1", title: "Rework the docked chat panel", branch: "ctr/docked-chat", additions: 212, deletions: 87, pr: { number: 181, state: "open" as const } },
	{ id: "p2", title: "Merge queue API rate limit", branch: "ctr/merge-queue", additions: 64, deletions: 12, pr: null },
	{ id: "p3", title: "Onboarding flow", branch: "feat/onboarding-flow", additions: 418, deletions: 203, pr: { number: 176, state: "open" as const, draft: true } },
];
export type CodeLinesRange = { from: number; to: number };
