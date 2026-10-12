<script lang="ts">
	import { CommentBadge, CommentThread } from "@yard/shared/ui";
	import {
		ArchivedList,
		CanvasSettings,
		ShortcutSheet,
		type CanvasSettingsValue,
		BlockActionBar,
		BlockFrame,
		BlockTile,
		BranchPicker,
		RepoRefList,
		type RepoRefRow,
		CanvasOfflinePill,
		CanvasToolbar,
		ChatLogBlock,
		CodeLines,
		ContainerBox,
		ContextBox,
		DropGhost,
		EdgeLayer,
		ExpandShell,
		OrganizeDialog,
		FileAttachmentBlock,
		FileBlock,
		FilePreview,
		FilePreviewBlock,
		HighlightCard,
		HighlightComposer,
		ImageBlock,
		JsonTree,
		LinkBlock,
		LinkedCard,
		LocalEditsBar,
		LostViewPill,
		Marquee,
		ModeSwitch,
		NoteAttachment,
		NoteBlock,
		TreeBlock,
		type TreeBlockNode,
		PresenceCursor,
		ReferenceCard,
		ReferencePicker,
		RepoBlock,
		RepoPicker,
		RepoTree,
		SelectionBar,
		SetupBlock,
		UploadDropzone,
		ViewSwitch,
		WebFrame,
		ZoomControl,
		linkEdgePath,
		sourceEdgePath,
		REPO_PICKER_CONNECT,
		REPO_PICKER_CREATE,
		type BlockAction,
		type CanvasEdge,
		type CanvasTool,
		type CanvasMode,
		type CanvasRect,
		type CodeLinesRange,
		type ContextBoxItem,
		type FilePreviewText,
		type FileView,
		type HighlightKind,
		type LinkedBlock,
		type NotePreviewLine,
		type ReferencePickerItem,
		type RepoTreeNode,
		type RepoPickerItem,
		type ResizeGrip,
	} from "@yard/shared/ui";
	import { organize, organizeSummary, type OrganizeItem } from "@yard/shared/canvas";
	import Demo from "../Demo.svelte";

	// ── Shared demo data (from the prototype's initial canvas) ───────────────
	// A link's cover is an absolute address on a web server: here, pictures (and a file that is not one) the app itself serves.
	const origin = typeof location === "undefined" ? "" : location.origin;
	const previewImage = `${origin}/og.png`;
	const brokenImage = `${origin}/robots.txt`;

	const notePreview: NotePreviewLine[] = [
		{ kind: "h", text: "Bulk select in the asset library" },
		{ kind: "p", text: "Teams with big libraries delete assets one at a time. Let people select a batch and act on it." },
		{ kind: "li", text: "Delete" },
		{ kind: "li", text: "Move to folder" },
	];
	const longPreview: NotePreviewLine[] = [
		...notePreview,
		{ kind: "todo", text: "Confirm the Undo window with support", done: true },
		{ kind: "todo", text: "Check shift-range against the users table" },
		{ kind: "p", text: "Hannah's sketch shows a floating bar at the bottom of the grid; reuse BulkActionBar from the users screen rather than building a second one." },
	];
	// What a note's document walk gives: numbered items with their number and depth, a quote, code, a divider and a table.
	const richPreview: NotePreviewLine[] = [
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
	const contextItems: ContextBoxItem[] = [
		{ id: "ci1", kind: "note", title: "Tokens only", text: "Never raw hex.\nSpacing from the scale.", x: 0, y: 0, w: 280, h: 160, badge: "In 1 project" },
		{ id: "ci2", kind: "note", title: "Undo", text: "Destructive actions offer Undo.", x: 320, y: 40, w: 280, h: 140 },
		{ id: "ci3", kind: "image", x: 60, y: 220, w: 460, h: 240, title: "component-sheet.png", src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='230' height='120'%3E%3Crect width='230' height='120' fill='%23fbfaf8'/%3E%3Crect x='16' y='18' width='90' height='12' rx='3' fill='%231b1a20'/%3E%3Crect x='16' y='42' width='198' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='16' y='58' width='160' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='16' y='84' width='64' height='20' rx='6' fill='%237c5cf0'/%3E%3C/svg%3E" },
	];
	// File previews: the app renders and sanitises Markdown and highlights code; these are what it hands over.
	const mdPreview: FilePreviewText = {
		status: "ready",
		truncated: false,
		text: "",
		html: "<h1>Asset library brief</h1><p>Teams with big libraries delete assets <strong>one at a time</strong>.</p><ul><li>Select a batch</li><li>Move, tag or delete it</li></ul><pre><code>bulk.select(ids)</code></pre>",
	};
	const codePreview: FilePreviewText = {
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
	const htmlPreview: FilePreviewText = {
		status: "ready",
		truncated: false,
		text: "",
		lines: ['<span class="hljs-tag">&lt;<span class="hljs-name">button</span> <span class="hljs-attr">class</span>=<span class="hljs-string">&quot;bulk&quot;</span>&gt;</span>Delete 12<span class="hljs-tag">&lt;/<span class="hljs-name">button</span>&gt;</span>'],
	};
	// A repository file with a rendered view: the app hands over the Markdown as HTML and the JSON parsed.
	const packageJson = {
		name: "@northport/atlas",
		version: "2.5.0",
		private: true,
		scripts: { dev: "vite dev", build: "vite build", test: "vitest run" },
		dependencies: { svelte: "^5.0.0", zod: "^4.0.0" },
		workspaces: ["apps/*", "packages/*"],
		engines: { node: ">=22" },
	};
	const packageJsonHtml = JSON.stringify(packageJson, null, 2)
		.split("\n")
		.map((line) => line.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"([^"]+)":/, '<span class="hljs-attr">&quot;$1&quot;</span>:'))
		.join("\n");
	const readmeRaw = ["# Asset library brief", "", "Teams with big libraries delete assets **one at a time**.", "", "- Select a batch", "- Move, tag or delete it"];
	let readmeView = $state<FileView>("preview");
	let jsonView = $state<FileView>("preview");
	let switchView = $state<FileView>("preview");
	const textPreview: FilePreviewText = { status: "ready", truncated: false, text: "Interview 4, Hannah\n- deletes 40 assets every Friday\n- wants an undo, not a confirm" };
	const sketch =
		"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='230' height='120'%3E%3Crect width='230' height='120' fill='%23fbfaf8'/%3E%3Crect x='16' y='18' width='90' height='12' rx='3' fill='%231b1a20'/%3E%3Crect x='16' y='42' width='198' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='16' y='84' width='64' height='20' rx='6' fill='%237c5cf0'/%3E%3C/svg%3E";

	/** One tile of every kind a group can hold: a group inside it is one tile. */
	const contextKinds: ContextBoxItem[] = [
		...contextItems,
		{ id: "ci9", kind: "group", title: "Dark mode", meta: "4 blocks" },
		{ id: "ci4", kind: "file", title: "asset-library-brief.pdf", meta: "2.4 MB, PDF" },
		{ id: "ci5", kind: "link", title: "Support thread #4471", meta: "support.northport.dev" },
		{ id: "ci6", kind: "code", title: "BulkActionBar.tsx", meta: "apps/web/src/users/BulkActionBar.tsx:1–14" },
		{ id: "ci7", kind: "repo", title: "northport/atlas", meta: "main" },
		{ id: "ci8", kind: "image", title: "still-uploading.png", lifted: true },
	];

	// ── ReferencePicker ──────────────────────────────────────────────────────
	const referenceOptions: ReferencePickerItem[] = [
		{ id: "b1", kind: "note", title: "Bulk select in the asset library", meta: "Note", group: "On this canvas" },
		{ id: "b2", kind: "image", title: "hannah-sketch.png", meta: "Image", group: "On this canvas" },
		{ id: "b3", kind: "code", title: "BulkActionBar.tsx", meta: "Code", group: "On this canvas" },
		{ id: "w1", kind: "context", title: "UI rules", meta: "Group", group: "Workspace canvas, linked when added" },
		{ id: "w2", kind: "file", title: "asset-library-brief-with-a-very-long-name-2026.pdf", meta: "PDF, 2.4 MB", group: "Workspace canvas, linked when added" },
		{ id: "r1", kind: "repo", title: "northport/atlas", meta: "ctr/bulk-select", group: "Repositories" },
	];
	let referenceQuery = $state("");
	let referenceActive = $state("b1");
	const referenceItems = $derived(referenceOptions.filter((item) => item.title.toLowerCase().includes(referenceQuery.trim().toLowerCase())));
	const referenceShown = $derived(referenceItems.some((item) => item.id === referenceActive) ? referenceActive : (referenceItems[0]?.id ?? null));
	const SHEET =
		"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='140'%3E%3Crect width='300' height='140' fill='%23ffffff'/%3E%3Crect x='18' y='20' width='110' height='12' rx='3' fill='%231b1a20'/%3E%3Crect x='18' y='46' width='264' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='18' y='62' width='200' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='18' y='96' width='70' height='22' rx='6' fill='%237c5cf0'/%3E%3C/svg%3E";

	// ── RepoPicker ───────────────────────────────────────────────────────────
	const pickerRepos: RepoPickerItem[] = [
		{ id: "r1", name: "northport/atlas", private: true, description: "Web app, API and the design system", branch: "main", onCanvas: true },
		{ id: "r2", name: "northport/mobile-app", private: true, description: "iOS and Android clients", branch: "develop" },
		{ id: "r3", name: "northport/docs", private: false, branch: "main" },
		{ id: "r4", name: "northport/infrastructure-and-deployment-automation", private: true, description: "Terraform modules, deploy pipelines and the runbooks that go with them", branch: "main" },
		{ id: "r5", name: "northport/design-tokens", private: false, description: "Colour, type and spacing tokens", branch: "main" },
	];
	let pickerQuery = $state("");
	let pickerActive = $state("r1");
	let pickerCreating = $state(false);
	let pickerName = $state("");
	const pickerItems = $derived(pickerRepos.filter((repo) => `${repo.name} ${repo.description ?? ""}`.toLowerCase().includes(pickerQuery.trim().toLowerCase())));
	const pickerShown = $derived(pickerItems.some((repo) => repo.id === pickerActive) || pickerActive === REPO_PICKER_CREATE || pickerActive === REPO_PICKER_CONNECT ? pickerActive : (pickerItems[0]?.id ?? REPO_PICKER_CREATE));
	const linked: LinkedBlock[] = [
		{ id: "l1", kind: "link", title: "Support thread #4471" },
		{ id: "cx1", kind: "context", title: "UI rules" },
	];
	const bulkBar = ["export function BulkActionBar({", "  noun, count, onClear, actions", "}: Props) {", "  if (!count) return null", "  return <Bar sticky>…</Bar>", "}"];
	const bulkBarHtml = [
		'<span class="hljs-keyword">export</span> <span class="hljs-keyword">function</span> <span class="hljs-title">BulkActionBar</span>({',
		"  noun, count, onClear, actions",
		'}: <span class="hljs-type">Props</span>) {',
		'  <span class="hljs-keyword">if</span> (!count) <span class="hljs-keyword">return</span> <span class="hljs-literal">null</span>',
		'  <span class="hljs-keyword">return</span> &lt;<span class="hljs-name">Bar</span> <span class="hljs-attr">sticky</span>&gt;…&lt;/<span class="hljs-name">Bar</span>&gt;',
		"}",
	];
	const blockActions: BlockAction[] = [
		{ id: "expand", label: "Expand", icon: "expand" },
		{ id: "ask", label: "Ask the agent", icon: "chat" },
		{ id: "delete", label: "Delete…", tone: "danger", overflow: true },
	];
	/** A workspace block: "Link to project" and the rest are in its "…" menu. */
	const linkActions = (expanded: boolean): BlockAction[] => [blockActions[0]!, blockActions[1]!, { id: "link", label: "Link to project", menu: true, expanded, overflow: true }, { id: "pin", label: "Pin", overflow: true }, blockActions[2]!];
	/** A file block made on a project's canvas: Open in Files among the icons; taking it into the workspace in the menu. */
	const projectActions: BlockAction[] = [blockActions[0]!, { id: "open-file", label: "Open in Files", icon: "folder" }, blockActions[1]!, { id: "take", label: "Take into workspace", overflow: true }, { id: "preview-off", label: "Hide preview", overflow: true }, blockActions[2]!];

	// ── BranchPicker ─────────────────────────────────────────────────────────
	const allBranches = ["main", "develop", "release/2.4", "release/2.5", "feat/bulk-select", "feat/asset-folders", "feat/audit-trail", "fix/shift-range", "fix/undo-toast", "chore/deps", "spike/webgl-thumbnails"];
	let branchQuery = $state("");
	let branchCurrent = $state("main");
	const branchMatches = $derived(allBranches.filter((branch) => branch.includes(branchQuery.trim().toLowerCase())).sort((a, b) => Number(b === branchCurrent) - Number(a === branchCurrent)));

	// ── RepoRefList ──────────────────────────────────────────────────────────
	const refPulls: RepoRefRow[] = [
		{ id: "pr:42", number: 42, title: "Bulk select in the asset grid", branch: "feat/bulk-select", meta: "mira, into main, 2h ago", url: "#", tags: [{ label: "Checks failing", tone: "danger" }] },
		{ id: "pr:39", number: 39, title: "Audit trail for deletions", branch: "feat/audit-trail", meta: "jonas, into main, 1d ago", url: "#", tags: [{ label: "Conflicts", tone: "warn" }, { label: "Checks passed", tone: "ok" }] },
		{ id: "pr:37", number: 37, title: "Faster thumbnails", branch: "spike/webgl-thumbnails", meta: "ext-dev, into main, 3d ago", url: "#", tags: [{ label: "Draft", tone: "neutral" }], blocked: "From a fork: its branch is not in this repository, so no project can push to it." },
	];
	const refBranches: RepoRefRow[] = allBranches.slice(0, 5).map((branch) => ({ id: `branch:${branch}`, title: branch, current: branch === "main" }));
	let refOpen = $state<string | null>("pr:42");
	let refBranchOpen = $state<string | null>(null);
	const refIntents = (row: RepoRefRow) => (row.number !== undefined ? [{ id: "work", label: "Work on it" }, { id: "conflicts", label: "Fix conflicts" }, { id: "checks", label: "Fix review comments / CI" }, { id: "review", label: "Review" }] : [{ id: "work", label: "Work on it" }, { id: "review", label: "Review" }]);

	let lastAction = $state("None");
	let commentDraft = $state("");

	// ── BlockFrame ───────────────────────────────────────────────────────────
	let frameSelected = $state("fr2");
	let lastResize = $state<ResizeGrip | null>(null);

	let groupName = $state("Group");
	let renamingGroup = $state(true);

	// ── SetupBlock ───────────────────────────────────────────────────────────
	let newRepo = $state("");

	// ── Tools ────────────────────────────────────────────────────────────────
	const tools: CanvasTool[] = [
		{ id: "block", label: "Block", icon: "plus" },
		{ id: "upload", label: "Upload" },
		{ id: "link", label: "Link" },
		{ id: "repo", label: "Repo" },
		{ id: "context", label: "Group" },
		{ id: "organize", label: "Organize…", icon: "grid", title: "Tidy the canvas by type or into islands", divider: true },
		{ id: "undo", label: "Undo", icon: "undo", iconOnly: true, title: "Undo move (Ctrl Z)", divider: true },
		{ id: "redo", label: "Redo", icon: "redo", iconOnly: true, title: "Nothing to redo", disabled: true },
	];

	/** The canvas's own toolbar: a column with tooltips that name the keys. */
	const verticalTools: CanvasTool[] = [
		{ id: "add", label: "Add", icon: "plus", title: "Add a block", keys: "⇧A", expanded: false },
		{ id: "note", label: "Add note", icon: "note", primary: false, title: "Add a note", keys: "N" },
		{ id: "upload", label: "Upload", icon: "upload", primary: false, title: "Upload files", keys: "U" },
		{ id: "organize", label: "Organize…", icon: "broom", primary: false, title: "Organize the canvas", keys: "⇧O" },
		{ id: "undo", label: "Undo", icon: "undo", primary: false, divider: true, title: "Undo move", keys: "⌘Z" },
		{ id: "redo", label: "Redo", icon: "redo", primary: false, title: "Nothing to redo", keys: "⇧⌘Z", disabled: true },
		{ id: "settings", label: "Canvas settings", icon: "sliders", primary: false, divider: true, title: "Canvas settings", keys: "⇧S", expanded: false },
	];
	let canvasSettingsDemo = $state<CanvasSettingsValue>({ grid: true, snap: true, gridSnap: false, mergeReach: 4 });
	let sheetOpen = $state(false);
	const shortcutGroups = [
		{ group: "Add", items: [{ label: "Add a block…", keys: "⇧A" }, { label: "Add a note", keys: "N" }, { label: "Add a repository…", keys: "⇧R" }, { label: "Upload files", keys: "U" }] },
		{ group: "Canvas", items: [{ label: "Organize the canvas…", keys: "⇧O" }, { label: "Undo", keys: "⌘Z" }, { label: "Select all", keys: "⌘A" }] },
		{ group: "General", items: [{ label: "Keyboard shortcuts", keys: "?" }, { label: "Switch view (Canvas, Spec, Files, Git)", keys: "1" }] },
	];

	// ── OrganizeDialog ───────────────────────────────────────────────────────
	let organizeMode = $state<"type" | "proximity">("type");
	let organizeDistance = $state(120);
	/** Opened from the demo's buttons: a dialog covers the page. */
	let organizeOpen = $state(false);
	const organizeItems: OrganizeItem[] = [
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
	const organized = $derived(organize(organizeItems, { mode: organizeMode, distance: organizeDistance }));
	let mode = $state<CanvasMode>("select");
	let zoom = $state(1);

	// ── LinkedCard / LocalEditsBar ───────────────────────────────────────────
	let cards = $state([
		{ id: "n1", kind: "note" as const, x: 16, y: 16, title: "Bulk select in the asset library", sub: "Teams with big libraries delete assets one at a time.", edited: true },
		{ id: "l1", kind: "link" as const, x: 256, y: 16, title: "Support thread #4471", sub: "support.northport.dev/t/4471", edited: false },
		{ id: "f1", kind: "file" as const, x: 496, y: 16, title: "BulkActionBar.tsx", sub: "apps/web/src/users/BulkActionBar.tsx", edited: false },
	]);
	let cardSelected = $state("n1");
	let syncing = $state(false);

	// ── Repo explorer ────────────────────────────────────────────────────────
	const FILES: Record<string, string[]> = {
		"apps/web/src/users/BulkActionBar.tsx": bulkBar,
		"apps/web/src/hooks/useShiftRange.ts": ["export function useShiftRange(ids) {", "  const anchor = useRef(null)", "  return (id, e) => {", "    if (!e.shiftKey) return [id]", "    …", "}"],
		"apps/web/src/assets/AssetGrid.tsx": ["export function AssetGrid({ assets }) {", "  const cols = useBreakpoint() < 768 ? 2 : 5", "  return <Grid cols={cols}>…</Grid>", "}"],
	};
	const DIRS = ["apps/web/src/users", "apps/web/src/hooks", "apps/web/src/assets"];
	let openDirs = $state<string[]>([...DIRS]);
	let openFile = $state("apps/web/src/users/BulkActionBar.tsx");
	let selection = $state<CodeLinesRange | null>({ from: 2, to: 4 });
	let composerNote = $state("");
	let highlights = $state<{ id: number; kind: HighlightKind; path: string; lines?: CodeLinesRange; note: string }[]>([
		{ id: 1, kind: "file", path: "apps/web/src/hooks/useShiftRange.ts", note: "Reuse this for the asset grid" },
		{ id: 2, kind: "lines", path: "apps/web/src/users/BulkActionBar.tsx", lines: { from: 1, to: 1 }, note: "" },
	]);
	let nextHighlight = 3;

	const starred = (path: string) => highlights.some((h) => h.kind !== "lines" && h.path === path);
	const treeNodes = $derived<RepoTreeNode[]>(
		DIRS.flatMap((dir) => {
			const open = openDirs.includes(dir);
			const files = Object.keys(FILES).filter((p) => p.startsWith(`${dir}/`));
			return [
				{ path: `${dir}/`, name: `${dir}/`, depth: 0, dir: true, open, highlighted: starred(`${dir}/`) },
				...(open ? files.map((p) => ({ path: p, name: p.split("/").pop()!, depth: 1, dir: false, highlighted: starred(p), selected: p === openFile })) : []),
			];
		}),
	);
	const fileName = $derived(openFile.split("/").pop()!);
	const rangeText = (r: CodeLinesRange) => (r.from === r.to ? `${r.from}` : `${r.from}–${r.to}`);
	const short = (path: string) => path.replace("apps/web/src/", "");

	function toggleStar(path: string) {
		if (starred(path)) highlights = highlights.filter((h) => !(h.kind !== "lines" && h.path === path));
		else highlights = [...highlights, { id: nextHighlight++, kind: path.endsWith("/") ? "dir" : "file", path, note: "" }];
	}
	function pickLine(n: number, event: MouseEvent) {
		if (selection && (event.shiftKey || selection.from === selection.to)) {
			selection = { from: Math.min(selection.from, n), to: Math.max(selection.from, n) };
		} else {
			selection = { from: n, to: n };
		}
	}
	function addHighlight() {
		highlights = [...highlights, selection ? { id: nextHighlight++, kind: "lines", path: openFile, lines: selection, note: composerNote } : { id: nextHighlight++, kind: "file", path: openFile, note: composerNote }];
		selection = null;
		composerNote = "";
	}

	let wrapSelection = $state<CodeLinesRange | null>({ from: 2, to: 2 });
	let cardNote = $state("Reuse this for the asset grid");
	let dropVisible = $state(true);
	let expandOpen = $state(true);
	let expandZoom = $state(1);

	// ── Mini canvas ──────────────────────────────────────────────────────────
	const rects: Record<string, CanvasRect> = {
		n1: { x: 40, y: 60, w: 300, h: 170 },
		i1: { x: 370, y: 60, w: 230, h: 165 },
		r1: { x: 640, y: 60, w: 280, h: 130 },
		f1: { x: 960, y: 70, w: 290, h: 130 },
		r2: { x: 640, y: 300, w: 280, h: 130 },
		l1: { x: 370, y: 300, w: 230, h: 84 },
		cx1: { x: 40, y: 330, w: 300, h: 230 },
	};
	const titles: Record<string, string> = {
		n1: "Bulk select in the asset library",
		i1: "hannah-sketch.png",
		r1: "northport/atlas",
		f1: "apps/web/src/users/BulkActionBar.tsx",
		r2: "northport/design-system",
		l1: "Support thread #4471",
		cx1: "UI rules",
	};
	/** Blocks the project "Billing banner copy" links: their badge says so. */
	const projectLinks = ["l1", "cx1"];
	let sel = $state<string[]>(["n1", "i1"]);
	let miniMode = $state<CanvasMode>("select");
	let miniNote = $state("Click a block to select it, shift-click to add. A block's badge names the projects that link it.");

	let treeDemo = $state<TreeBlockNode[]>([
		{ id: "t1", title: "Design", children: [{ id: "t11", title: "Tokens", linked: true, linkLabel: "canvas/tokens.md", children: [] }, { id: "t12", title: "Components", children: [{ id: "t121", title: "Buttons", children: [] }] }] },
		{ id: "t2", title: "Build", collapsed: true, children: [{ id: "t21", title: "API", children: [] }, { id: "t22", title: "Web", children: [] }] },
		{ id: "t3", title: "Ship", linked: true, linkLabel: "Launch checklist", children: [{ id: "t31", title: "Docs", children: [] }] },
	]);
	const foldDemo = (nodes: TreeBlockNode[], id: string): TreeBlockNode[] => nodes.map((n) => (n.id === id ? { ...n, collapsed: !n.collapsed } : { ...n, children: foldDemo(n.children, id) }));

	const selectedBlocks = $derived(sel);
	const single = $derived(sel.length === 1 && miniMode === "select" ? sel[0] : null);
	const edges: CanvasEdge[] = [{ id: "r1-f1", kind: "source", d: sourceEdgePath(rects.r1!, rects.f1!) }];

	function pick(id: string, event: PointerEvent) {
		if (miniMode === "hand") return;
		if (event.shiftKey) sel = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
		else if (!sel.includes(id)) sel = [id];
	}
	const frame = (id: string) => ({ id, x: rects[id]!.x, y: rects[id]!.y, width: rects[id]!.w, selected: sel.includes(id), onpointerdown: (event: PointerEvent) => pick(id, event) });
</script>

{#snippet actionBar(actions: BlockAction[])}
	<BlockActionBar {actions} onaction={(id) => (miniNote = `Action: ${id}`)} />
{/snippet}

<Demo name="BlockFrame" note="positioned wrapper: idle (hover it: the expand button in its bottom-right corner opens it, as a double-click does), selected with toolbar + badge (a button: the projects that link the block hang from it) + grips (corners and edges; double-click one to reset), drop target with a plain badge, dimmed, local edit, fixed height, being dragged, pinned (a striped accent border, always), pinned and selected (both borders; its toolbar opens above the Pinned tag), taller than the default cap (cut, with a button for the rest), done (green: every project that linked it is done; a long title ends in an ellipsis), who made what on a canvas two people worked on (a dot in each person's colour; hovered or selected, their name and an outline), zoomed out (the title alone)" surface="canvas">
	<div class="relative h-[390px] w-full">
		<BlockFrame id="fr1" x={10} y={56} width={200} selected={frameSelected === "fr1"} onpointerdown={() => (frameSelected = "fr1")} onexpand={() => (frameSelected = "fr1")} expandLabel="Open link">
			<LinkBlock title="Idle block" url="support.northport.dev/t/4471" />
		</BlockFrame>
		<BlockFrame
			id="fr2"
			x={240}
			y={56}
			width={230}
			selected={frameSelected === "fr2"}
			badge="In 2 projects"
			badgeLabel={'Linked into "Bulk select in the asset library", "Billing banner copy"'}
			onbadge={() => (lastAction = "badge: projects menu")}
			resizable
			onpointerdown={() => (frameSelected = "fr2")}
			onresizestart={(grip) => (lastResize = grip)}
			onresizereset={(grip) => (lastAction = `reset size from ${grip}`)}
		>
			{#snippet toolbar()}
				<BlockActionBar actions={blockActions} onaction={(id) => (lastAction = id)} />
			{/snippet}
			<ImageBlock name="hannah-sketch.png" />
		</BlockFrame>
		<BlockFrame id="fr3" x={500} y={56} width={200} selected={false} dropTarget badge="In 1 project">
			<LinkBlock title="Drop target" url="figma.com/file/AL3" />
		</BlockFrame>
		<BlockFrame id="fr4" x={730} y={56} width={200} selected={false} dimmed>
			<LinkBlock title="Dimmed while dragging" url="figma.com/file/AL3" />
		</BlockFrame>
		<BlockFrame id="fr5" x={730} y={150} width={200} selected={false} badge="Local edit" badgeTone="amber">
			<LinkBlock title="Edited only in a project" url="figma.com/file/AL3" />
		</BlockFrame>
		<BlockFrame
			id="fr9"
			x={500}
			y={200}
			width={200}
			selected={false}
			badge={'Done in "Bulk select in the asset li…"'}
			badgeTone="green"
			badgeLabel={'Done in "Bulk select in the asset library", PR #12 merged'}
			onbadge={() => (lastAction = "badge: done menu")}
		>
			<LinkBlock title="Done: its project merged" url="figma.com/file/AL3" />
		</BlockFrame>
		<BlockFrame id="fr6" x={960} y={56} width={200} height={130} selected={false} resizable onresizestart={(grip) => (lastResize = grip)}>
			<LinkBlock title="A height of its own: the content fills it" url="figma.com/file/AL3" />
		</BlockFrame>
		<BlockFrame id="fr7" x={1190} y={56} width={200} selected dragging>
			<LinkBlock title="Being dragged" url="figma.com/file/AL3" />
		</BlockFrame>
		<BlockFrame id="fr8" x={10} y={150} width={200} selected={false} pinned>
			<LinkBlock title="Pinned: always in the agent's context" url="figma.com/file/AL3" />
		</BlockFrame>
		<BlockFrame id="fr9" x={240} y={250} width={230} selected pinned>
			{#snippet toolbar()}
				<BlockActionBar actions={blockActions} onaction={(id) => (lastAction = id)} />
			{/snippet}
			<LinkBlock title="Pinned and selected" url="figma.com/file/AL3" />
		</BlockFrame>
		<BlockFrame id="fr12" x={500} y={200} width={200} selected={false} maxHeight={120} moreLabel="Show all 64 lines" onshowall={(full) => (lastAction = `show all ${full > 120 ? "of a cut block" : ""}`)}>
			<NoteBlock author="Alex" preview={Array.from({ length: 12 }, (_, i) => ({ kind: "p" as const, text: `Line ${i + 1} of a long pasted note` }))} />
		</BlockFrame>
		<BlockFrame id="fr10" x={960} y={214} width={200} selected={false} owner={{ name: "Noor", color: "var(--text)" }}>
			<LinkBlock title="Made by Noor" url="figma.com/file/AL3" />
		</BlockFrame>
		<BlockFrame id="fr11" x={1190} y={214} width={200} selected owner={{ name: "Alex", color: "var(--text)" }}>
			<LinkBlock title="Made by Alex, selected" url="figma.com/file/AL3" />
		</BlockFrame>
		<span class="absolute bottom-0 left-2.5 text-small text-fg-muted">Last action: {lastAction}, last resize grip: {lastResize ?? "None"}</span>
	</div>
	<div class="flex w-[300px] flex-none flex-col gap-[6px] self-start" data-far-demo>
		<span class="text-small text-fg-muted">Zoomed out to 30%: the title alone, centred, still readable</span>
		<div class="relative h-[75px] w-[300px] overflow-hidden">
			<div class="absolute left-0 top-0 h-[250px] w-[750px] origin-top-left" style="transform:scale(0.3)">
				<BlockFrame id="far1" x={20} y={20} width={280} height={180} selected={false} zoom={0.3} title="Bulk select in the asset library">
					<NoteBlock author="Alex" preview={[]} />
				</BlockFrame>
				<BlockFrame id="far2" x={360} y={20} width={300} height={180} selected={false} zoom={0.3} title="northport/atlas">
					<NoteBlock author="Alex" preview={[]} />
				</BlockFrame>
			</div>
		</div>
	</div>
</Demo>

<Demo name="CommentBadge" note="open threads on a block" surface="canvas">
	<CommentBadge count={1} onclick={() => (lastAction = "comments")} />
	<CommentBadge count={3} onclick={() => (lastAction = "comments")} />
</Demo>

<Demo name="CommentThread" note="a thread with an answer box; a resolved one on a passage; a viewer reading" surface="canvas" column>
	<div class="flex max-w-[360px] flex-col gap-[16px] rounded-panel border border-line bg-surface p-[12px]">
		<CommentThread
			comments={[
				{ id: "c1", author: "Alex Kim", when: "12m ago", body: "@hannah can you check the numbers in this table?", removable: true },
				{ id: "c2", author: "Hannah Lee", when: "3m ago", body: "Checked: the March row was double counted. Fixed in the note.", edited: true },
			]}
			canWrite
			draft={commentDraft}
			ondraft={(v) => (commentDraft = v)}
			onreply={() => (commentDraft = "")}
			onresolve={() => (lastAction = "resolve")}
			ondelete={() => (lastAction = "delete")}
		/>
	</div>
	<div class="flex max-w-[360px] flex-col gap-[16px] rounded-panel border border-line bg-surface p-[12px]">
		<CommentThread quote="Ship the bulk select on Friday" resolved resolvedBy="Alex Kim" comments={[{ id: "c3", author: "Sam Ortiz", when: "2d ago", body: "Is Friday still right after the review?" }]} canWrite draft="" ondraft={() => {}} onreply={() => {}} onresolve={() => {}} />
		<CommentThread comments={[{ id: "c4", author: "Hannah Lee", when: "1h ago", body: "Viewers read threads but do not answer." }]} draft="" ondraft={() => {}} onreply={() => {}} />
	</div>
</Demo>

<Demo name="BlockActionBar" note="quick actions as icons (tooltips) and the rest in “…” (closed, open); a file block on a project's canvas; a chat log; a repo" surface="canvas">
	<BlockActionBar actions={blockActions} onaction={(id) => (lastAction = id)} />
	<BlockActionBar actions={linkActions(false)} onaction={(id) => (lastAction = id)} />
	<BlockActionBar actions={linkActions(true)} moreOpen onaction={(id) => (lastAction = id)} />
	<BlockActionBar actions={projectActions} onaction={(id) => (lastAction = id)} />
	<BlockActionBar actions={[{ id: "chat", label: "Open chat" }]} onaction={(id) => (lastAction = id)} />
	<BlockActionBar actions={[{ id: "explore", label: "Explore files", icon: "folder" }, ...blockActions.slice(1)]} onaction={(id) => (lastAction = id)} />
</Demo>

<Demo name="NoteBlock" note="static preview, a new empty note's placeholders, clamped preview, numbered lists with quote, code, rule and table, rich-text children" surface="canvas">
	<div class="w-[300px] self-start"><NoteBlock author="Alex" preview={notePreview} /></div>
	<div class="w-[280px] self-start"><NoteBlock author="Alex" time="just now" preview={[]} placeholders={{ title: "Title", body: "Write something…" }} /></div>
	<div class="w-[300px] self-start"><NoteBlock author="Hannah" preview={longPreview} maxLines={7} /></div>
	<div class="w-[300px] self-start"><NoteBlock author="Sam" preview={richPreview} /></div>
	<div class="w-[300px] self-start">
		<NoteBlock author="Sam">
			<h2>Undo rules</h2>
			<p>Destructive actions offer <strong>Undo</strong> for 8 seconds.</p>
			<ul>
				<li>Delete moves to Trash</li>
				<li>Move keeps the selection</li>
			</ul>
		</NoteBlock>
	</div>
	<div class="w-[220px] self-start"><NoteBlock author="You" preview={[]} /></div>
</Demo>

<Demo name="NoteAttachment" note="blocks inside a note: image, image that is missing, file, link card; compact for the canvas" surface="paper">
	<div class="flex w-[300px] flex-col gap-[8px] self-start">
		<NoteAttachment
			kind="image"
			title="component-sheet.png"
			src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='140'%3E%3Crect width='300' height='140' fill='%23ffffff'/%3E%3Crect x='18' y='20' width='110' height='12' rx='3' fill='%231b1a20'/%3E%3Crect x='18' y='46' width='264' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='18' y='62' width='200' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='18' y='96' width='70' height='22' rx='6' fill='%237c5cf0'/%3E%3C/svg%3E"
		/>
		<NoteAttachment kind="image" title="hannah-sketch.png" meta="uploads/hannah-sketch.png" />
		<NoteAttachment kind="file" title="support-export-4471.csv" meta="CSV, 48 KB" />
		<NoteAttachment kind="link" title="Support thread #4471" meta="support.northport.dev/t/4471" />
	</div>
	<div class="flex w-[230px] flex-col gap-[5px] self-start">
		<NoteAttachment kind="file" title="a-very-long-file-name-for-an-export-2026-10-02.pdf" meta="PDF, 2.4 MB" compact />
		<NoteAttachment kind="link" title="Design doc" meta="example.com/design" compact />
	</div>
</Demo>

<Demo name="ReferenceCard" note="a reference in a spec: image, note, code, file, link, repository, one whose block is gone; as chips inside a sentence; compact" surface="paper">
	<div class="flex w-[320px] flex-col gap-[8px] self-start">
		<ReferenceCard kind="image" title="Sketch of the grid" label="Image" meta="uploads/hannah-sketch.png" src={SHEET} onopen={() => {}} />
		<ReferenceCard kind="note" title="Open questions" label="Note" meta="on this canvas" onopen={() => {}} />
		<ReferenceCard kind="code" title="BulkActionBar.tsx" label="Code" meta="atlas, lines 1 to 14" onopen={() => {}} />
		<ReferenceCard kind="file" title="asset-library-brief.pdf" label="PDF" meta="2.4 MB" onopen={() => {}} />
	</div>
	<div class="flex w-[300px] flex-col gap-[8px] self-start">
		<ReferenceCard kind="link" title="Support thread #4471" label="Link" meta="support.northport.dev/t/4471" onopen={() => {}} />
		<ReferenceCard kind="repo" title="northport/atlas" label="Repository" meta="ctr/bulk-select" onopen={() => {}} />
		<ReferenceCard kind="block" title="Old pricing notes" label="Block" meta="no longer on this canvas" missing />
		<ReferenceCard kind="image" title="a-picture-that-does-not-load-with-a-long-name.png" label="Image" meta="uploads/gone.png" src="data:image/png;base64,AAAA" />
		<p class="m-0 text-small text-fg">
			Reuse the bar from <ReferenceCard inline kind="repo" title="northport/atlas" onopen={() => {}} />, as drawn in <ReferenceCard inline kind="image" title="the sketch" onopen={() => {}} />, not as in <ReferenceCard inline kind="block" title="Old pricing notes" meta="no longer on this canvas" missing />.
		</p>
	</div>
	<div class="flex w-[220px] flex-col gap-[5px] self-start">
		<ReferenceCard kind="context" title="UI rules" label="Group" meta="3 blocks" compact />
		<ReferenceCard kind="repo" title="northport/design-system" label="Repository" meta="main" compact />
	</div>
</Demo>

<Demo name="ReferencePicker" note="what “Reference a block…”, “Mention a repository…” and @ open: type to filter, arrows move, Enter picks; a row that is being linked; without its own search (after @ the text is the search); nothing matching" surface="canvas">
	<div class="w-[300px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<ReferencePicker items={referenceItems} query={referenceQuery} activeId={referenceShown} placeholder="Search blocks and repositories…" onquery={(value) => (referenceQuery = value)} onactive={(id) => (referenceActive = id)} onpick={(id) => (referenceActive = id)} />
	</div>
	<div class="w-[300px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<ReferencePicker items={referenceOptions.slice(3, 5)} query="" activeId="w1" busyId="w1" loading placeholder="Search blocks…" onquery={() => {}} onactive={() => {}} onpick={() => {}} />
	</div>
	<div class="w-[260px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<ReferencePicker search={false} items={referenceOptions.slice(0, 2)} query="" activeId="b2" onquery={() => {}} onactive={() => {}} onpick={() => {}} />
	</div>
	<div class="w-[260px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<ReferencePicker items={[]} query="zzz" activeId={null} placeholder="Search repositories…" onquery={() => {}} onactive={() => {}} onpick={() => {}} />
	</div>
</Demo>

<Demo name="ImageBlock" note="placeholder, uploading with progress, loaded, custom height, filling a resized block (scaled to fit)" surface="canvas">
	<div class="h-[220px] w-[150px] self-start"><ImageBlock name="component-sheet.png" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='230' height='120'%3E%3Crect width='230' height='120' fill='%23fbfaf8'/%3E%3Crect x='16' y='18' width='90' height='12' rx='3' fill='%231b1a20'/%3E%3Crect x='16' y='42' width='198' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='16' y='58' width='160' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='16' y='84' width='64' height='20' rx='6' fill='%237c5cf0'/%3E%3C/svg%3E" fill /></div>
	<div class="w-[230px] self-start"><ImageBlock name="hannah-sketch.png" /></div>
	<div class="w-[230px] self-start"><ImageBlock name="upload-9.png" uploading progress={0.62} /></div>
	<div class="w-[230px] self-start">
		<ImageBlock
			name="component-sheet.png"
			src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='230' height='120'%3E%3Crect width='230' height='120' fill='%23fbfaf8'/%3E%3Crect x='16' y='18' width='90' height='12' rx='3' fill='%231b1a20'/%3E%3Crect x='16' y='42' width='198' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='16' y='58' width='160' height='8' rx='3' fill='%23ece9e4'/%3E%3Crect x='16' y='84' width='64' height='20' rx='6' fill='%237c5cf0'/%3E%3C/svg%3E"
		/>
	</div>
	<div class="w-[180px] self-start"><ImageBlock name="a-very-long-file-name-for-a-screenshot-2026-10-02.png" height={80} /></div>
</Demo>

<Demo name="LinkBlock" note="plain, with favicon, long text; with a page preview: compact at the default width, a cover when wide or tall, a picture that does not load, reading the page; Show page: the page live in the block under a bar with its address and Open, and a site that refuses frames" surface="canvas">
	<div class="w-[230px] self-start"><LinkBlock title="Support thread #4471" url="support.northport.dev/t/4471" /></div>
	<div class="w-[240px] self-start">
		<LinkBlock
			title="Figma: Asset library v3"
			url="figma.com/file/AL3"
			favicon="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14'%3E%3Crect width='14' height='14' rx='3' fill='%239d7cff'/%3E%3C/svg%3E"
		/>
	</div>
	<div class="w-[230px] self-start">
		<LinkBlock title="Customers keep asking for a way to delete many assets at once" url="support.northport.dev/t/4471/replies?sort=newest&page=3" />
	</div>
	<div class="w-[240px] self-start">
		<LinkBlock title="Bulk actions for the asset grid" url="linear.app/northport/issue/AL-212" site="Linear" description="Select many assets and delete, move or tag them in one go. Design is signed off; the grid needs a selection model first." image={previewImage} />
	</div>
	<div class="w-[340px] self-start">
		<LinkBlock title="Bulk actions for the asset grid" url="linear.app/northport/issue/AL-212" site="Linear" description="Select many assets and delete, move or tag them in one go. Design is signed off; the grid needs a selection model first." image={previewImage} />
	</div>
	<div class="h-[250px] w-[240px] self-start">
		<LinkBlock title="Asset library v3" url="figma.com/file/AL3" site="Figma" description="Frames for the grid, the detail panel and bulk selection." image={previewImage} />
	</div>
	<div class="w-[340px] self-start">
		<LinkBlock title="A picture that does not load is left out" url="support.northport.dev/t/4471" site="support.northport.dev" image={brokenImage} />
	</div>
	<div class="w-[240px] self-start"><LinkBlock title="example.com/reading" url="example.com/reading" loading /></div>
	<div class="h-[240px] w-[360px] self-start"><LinkBlock view="web" title="Northport" site="northport.dev" url="northport.dev" src="/favicon.svg" onopen={() => {}} /></div>
	<div class="h-[240px] w-[360px] self-start">
		<LinkBlock view="web" title="GitHub" site="GitHub" url="github.com/northport/assets" notice="This site does not allow being shown inside other pages." onopen={() => {}} />
	</div>
</Demo>

<Demo name="WebFrame" note="a web page framed in a block (sandboxed, no referrer, lazy): covered until the block is selected on its own, then it takes the pointer; a site that refuses frames shows a notice with Open" surface="canvas">
	<div class="h-[180px] w-[260px] self-start overflow-hidden rounded-panel border border-line"><WebFrame src="/favicon.svg" title="Covered: the canvas keeps the pointer" /></div>
	<div class="h-[180px] w-[260px] self-start overflow-hidden rounded-panel border border-line"><WebFrame src="/favicon.svg" title="Interactive" interactive /></div>
	<div class="h-[180px] w-[260px] self-start overflow-hidden rounded-panel border border-line">
		<WebFrame title="Refused" notice="This site does not allow being shown inside other pages." onopen={() => {}} />
	</div>
</Demo>


<Demo name="FilePreviewBlock" note="a file on the canvas with its preview: Markdown rendered, code highlighted (HTML too, as code), plain text, an image, audio; reading; offline without a copy; binary or unknown kinds are the plain card" surface="canvas">
	<div class="w-[240px] self-start"><FilePreviewBlock name="brief.md" size="2.1 KB" type="MD" kind="markdown" text={mdPreview} /></div>
	<div class="w-[240px] self-start"><FilePreviewBlock name="main.rs" size="80 KB" type="RS" kind="code" text={codePreview} /></div>
	<div class="w-[240px] self-start"><FilePreviewBlock name="index.html" size="310 B" type="HTML" kind="code" text={htmlPreview} /></div>
	<div class="w-[240px] self-start"><FilePreviewBlock name="interview-4.txt" size="96 B" type="TXT" kind="text" text={textPreview} /></div>
	<div class="w-[240px] self-start"><FilePreviewBlock name="sketch.webp" size="18 KB" type="WEBP" kind="image" src={sketch} /></div>
	<div class="w-[240px] self-start"><FilePreviewBlock name="standup.mp3" size="1.2 MB" type="MP3" kind="audio" /></div>
	<div class="w-[240px] self-start"><FilePreviewBlock name="notes.md" size="4 KB" type="MD" kind="markdown" text={{ status: "loading", text: "", truncated: false }} /></div>
	<div class="w-[240px] self-start"><FilePreviewBlock name="plan.md" size="4 KB" type="MD" kind="markdown" offline text={{ status: "error", text: "", truncated: false, error: "runner_offline" }} /></div>
	<div class="w-[240px] self-start"><FilePreviewBlock name="export.zip" size="12 MB" type="ZIP" kind="other" /></div>
</Demo>

<Demo name="FilePreview" note="the expanded view of a file: as much as was read, scrolling; a truncated file says so; a PDF in the browser's viewer (here without a file: its placeholder)" surface="canvas">
	<div class="flex h-[260px] w-[420px] flex-col self-start overflow-hidden rounded-panel border border-line"><FilePreview kind="markdown" name="brief.md" mode="full" text={mdPreview} /></div>
	<div class="flex h-[260px] w-[420px] flex-col self-start overflow-hidden rounded-panel border border-line"><FilePreview kind="code" name="main.rs" mode="full" text={codePreview} /></div>
	<div class="flex h-[260px] w-[300px] flex-col self-start overflow-hidden rounded-panel border border-line"><FilePreview kind="pdf" name="brief.pdf" mode="full" /></div>
</Demo>

<Demo name="FileAttachmentBlock" note="uploaded file with its path (also a block whose preview is turned off), uploading, long name" surface="canvas">
	<div class="w-[230px] self-start"><FileAttachmentBlock name="asset-library-brief.pdf" size="2.4 MB" type="PDF" path="uploads/asset-library-brief.pdf" /></div>
	<div class="w-[230px] self-start"><FileAttachmentBlock name="usage-export.csv" size="18.2 MB" type="CSV" uploading progress={0.35} /></div>
	<div class="w-[230px] self-start"><FileAttachmentBlock name="northport-asset-library-research-interviews-round-2.docx" size="412 KB" type="DOCX" /></div>
</Demo>

<Demo name="RepoBlock" note="at its default size: the branch it reads with head and fetched, its projects (merge into the default branch, one row each with the PR number and +/−), the four quick actions with their counts and the ⋯ menu; a board reading another branch says the projects still merge into main; tall with its files; menu open; counts not known yet; no projects; a reference repository marked read-only; cloning (still moves by its buttons); error with when it happened; checking a branch out; a long branch name; a project's canvas (no menu, no New project); fetching again; the runner offline" surface="canvas">
	{@const atlasProjects = [
		{ id: "p1", title: "Rework the docked chat panel", branch: "ctr/docked-chat", additions: 212, deletions: 87, pr: { number: 181, state: "open" as const } },
		{ id: "p2", title: "Merge queue API rate limit", branch: "ctr/merge-queue", additions: 64, deletions: 12, pr: null },
		{ id: "p3", title: "Onboarding flow", branch: "feat/onboarding-flow", additions: 418, deletions: 203, pr: { number: 176, state: "open" as const, draft: true } },
	]}
	<div class="w-[360px] self-start">
		<RepoBlock
			name="Northport-Studio/ai-workspace"
			branch="main"
			defaultBranch="main"
			head="f0c8ba4"
			synced="fetched 2m ago"
			pulls={2}
			onpulls={() => (lastAction = "list the pull requests")}
			branchCount={14}
			onbranches={() => (lastAction = "list the branches")}
			onnewproject={() => (lastAction = "new project on ai-workspace")}
			onmenu={() => (lastAction = "open the repository menu")}
			projects={atlasProjects}
			onproject={(id) => (lastAction = `open project ${id}`)}
			onexplore={() => (lastAction = "explore ai-workspace")}
		/>
	</div>
	<div class="w-[360px] self-start">
		<RepoBlock name="Northport-Studio/ai-workspace" branch="release/2.4" defaultBranch="main" head="9e21c07" synced="fetched 2m ago" pulls={2} onpulls={() => {}} branchCount={14} onbranches={() => {}} onnewproject={() => {}} onmenu={() => {}} projects={atlasProjects} onproject={() => {}} onexplore={() => {}} />
	</div>
	<div class="h-[360px] w-[360px] self-start">
		<RepoBlock
			name="northport/atlas"
			branch="main"
			defaultBranch="main"
			head="a1b2c3d"
			synced="fetched 2m ago"
			pulls={3}
			onpulls={() => {}}
			branchCount={6}
			onbranches={() => {}}
			onnewproject={() => {}}
			onmenu={() => {}}
			menuOpen
			projects={atlasProjects.slice(0, 1)}
			onproject={() => {}}
			rows={[
				{ path: "apps", name: "apps", dir: true, highlighted: true },
				{ path: "docs", name: "docs", dir: true },
				{ path: "packages", name: "packages", dir: true },
				{ path: "scripts", name: "scripts", dir: true },
				{ path: ".gitignore", name: ".gitignore", dir: false },
				{ path: "README.md", name: "README.md", dir: false, highlighted: true },
				{ path: "package.json", name: "package.json", dir: false },
			]}
			onexplore={() => {}}
		/>
	</div>
	<div class="w-[300px] self-start"><RepoBlock name="northport/atlas" branch="main" defaultBranch="main" head="a1b2c3d" onpulls={() => {}} onbranches={() => {}} onnewproject={() => {}} onmenu={() => {}} onexplore={() => {}} /></div>
	<div class="w-[300px] self-start"><RepoBlock name="northport/brand-reference" branch="main" defaultBranch="main" locked onnewproject={() => {}} onmenu={() => {}} onexplore={() => {}} /></div>
	<div class="h-[200px] w-[260px] self-start"><RepoBlock name="northport/docs" branch="main" syncing rows={[]} rowsNote="The files show once the clone is done." onnewproject={() => {}} onmenu={() => {}} onexplore={() => {}} /></div>
	<div class="w-[300px] self-start">
		<RepoBlock name="northport/mobile-app" branch="main" error="Clone failed: the GitHub app has no access to this repository" errorDetail="12m ago, checked just now" onmenu={() => {}} onexplore={() => {}} />
	</div>
	<div class="w-[300px] self-start"><RepoBlock name="northport/atlas" branch="main" defaultBranch="main" switching="release/2.5" onnewproject={() => {}} onmenu={() => {}} onexplore={() => {}} /></div>
	<div class="w-[300px] self-start"><RepoBlock name="northport/atlas" branch="feat/asset-folders-with-nested-permissions-and-audit-trail" defaultBranch="main" head="77ab01e" onnewproject={() => {}} onmenu={() => {}} onexplore={() => {}} /></div>
	<div class="w-[300px] self-start"><RepoBlock name="northport/atlas" branch="ctr/bulk-select" head="5d1e2aa" note="worktree in this project" onexplore={() => {}} /></div>
	<div class="w-[300px] self-start"><RepoBlock name="northport/atlas" branch="main" syncing syncLabel="fetching…" onmenu={() => {}} onexplore={() => {}} /></div>
	<div class="w-[300px] self-start"><RepoBlock name="northport/atlas" branch="main" error="The runner is offline." errorDetail="since 2m ago" onmenu={() => {}} onexplore={() => {}} /></div>
</Demo>

<Demo name="BranchPicker" note="a repository's branch list: as the repo block's “Branch this board reads” (a check on the current one, each branch's last commit, tags for the default branch, an open pull request and a project's worktree); long (searchable; try “feat”, arrow keys, Enter on a single match), short, checking one out, loading, could not be read, no match" surface="canvas">
	<div class="w-[340px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<BranchPicker
			branches={["main", "release/2.4", "feat/onboarding-flow", "fix/signin-overlap", "ctr/docked-chat"]}
			current="main"
			searchable
			marker="check"
			hint={null}
			details={{ main: "2m ago · tidier repo block (#173)", "release/2.4": "yesterday · bump runner image", "feat/onboarding-flow": "3h ago · appearance step", "fix/signin-overlap": "2 days ago · one runner message at a time", "ctr/docked-chat": "20m ago · resize handle" }}
			tags={{ main: ["default"], "feat/onboarding-flow": ["PR #176"], "ctr/docked-chat": ["in a project"] }}
			onpick={(branch) => (lastAction = `read ${branch}`)}
		/>
	</div>
	<div class="w-[248px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<BranchPicker
			branches={branchMatches}
			current={branchCurrent}
			searchable
			query={branchQuery}
			onquery={(value) => (branchQuery = value)}
			onpick={(branch) => {
				branchCurrent = branch;
				lastAction = `check out ${branch}`;
			}}
		/>
	</div>
	<div class="w-[248px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<BranchPicker branches={["main", "develop", "feat/bulk-select"]} current="main" onpick={(branch) => (lastAction = `check out ${branch}`)} />
	</div>
	<div class="w-[248px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<BranchPicker branches={["main", "develop", "feat/bulk-select"]} current="main" busy="develop" onpick={() => {}} />
	</div>
	<div class="w-[248px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<BranchPicker branches={[]} current="main" loading onpick={() => {}} />
	</div>
	<div class="w-[248px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<BranchPicker branches={[]} current="main" error="The branches could not be read. The runner did not answer in time." onpick={() => {}} />
	</div>
	<div class="w-[248px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<BranchPicker branches={[]} current="main" searchable query="hotfix" onquery={() => {}} onpick={() => {}} />
	</div>
</Demo>

<Demo name="RepoRefList" note="the repo block's Pull requests and Branches windows: each row starts a new project with an intent; a fork's pull request cannot; loading, could not be read" surface="canvas">
	<div class="flex h-[340px] w-[520px] max-w-full self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<RepoRefList noun="pull requests" rows={refPulls} intentsOf={refIntents} open={refOpen} emptyText="No open pull requests." onopen={(id) => (refOpen = id)} onstart={(id, intent) => (lastAction = `new project from ${id}: ${intent}`)} />
	</div>
	<div class="flex h-[300px] w-[380px] max-w-full self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<RepoRefList noun="branches" rows={refBranches} intentsOf={refIntents} searchable open={refBranchOpen} footnote="A project from a branch gets its own ctr/ branch, starting where this one is." onopen={(id) => (refBranchOpen = id)} onstart={(id, intent) => (lastAction = `new project from ${id}: ${intent}`)} />
	</div>
	<div class="flex h-[140px] w-[380px] max-w-full self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<RepoRefList noun="pull requests" rows={[]} intentsOf={refIntents} loading onopen={() => {}} onstart={() => {}} />
	</div>
	<div class="flex h-[140px] w-[380px] max-w-full self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<RepoRefList noun="pull requests" rows={[]} intentsOf={refIntents} error="Yard cannot read acme/atlas on GitHub. Connect GitHub under Account." onopen={() => {}} onstart={() => {}} />
	</div>
</Demo>

<Demo name="CanvasOfflinePill" note="top centre of a canvas while the runner is offline (or the connection lagging): red, with a spinner; the tooltip says what is on screen meanwhile" surface="canvas">
	<CanvasOfflinePill detail="Changes are not saved until the runner is back." />
	<div class="w-[200px] overflow-hidden"><CanvasOfflinePill class="max-w-full" /></div>
</Demo>

<Demo name="LostViewPill" note="top centre of a canvas whose blocks are all off screen (panned or zoomed away): go to the nearest block, or fit them all; the tooltips name the shortcuts" surface="canvas">
	<LostViewPill onnearest={() => {}} onfit={() => {}} />
	<div class="w-[300px] overflow-hidden"><LostViewPill class="max-w-full" onnearest={() => {}} onfit={() => {}} /></div>
</Demo>

<Demo name="FileBlock" note="plain lines, highlighted html with a line range, long path, filling a resized block (scrolls); Markdown and JSON open rendered, with View and Raw tabs in the top right" surface="canvas">
	<div class="h-[130px] w-[230px] self-start"><FileBlock path="users/BulkActionBar.tsx" repo="northport/atlas" html={bulkBarHtml.join("\n")} range=":1–6" /></div>
	<div class="w-[290px] self-start"><FileBlock path="apps/web/src/users/BulkActionBar.tsx" repo="northport/atlas" lines={bulkBar.slice(0, 4)} /></div>
	<div class="w-[290px] self-start"><FileBlock path="users/BulkActionBar.tsx" repo="northport/atlas" html={bulkBarHtml.slice(0, 4).join("\n")} range=":1–4" /></div>
	<div class="w-[290px] self-start">
		<FileBlock path="packages/design-system/src/components/forms/Checkbox.tsx" repo="northport/design-system" lines={["export const Checkbox = ({ checked, indeterminate }) =>", '  <input type="checkbox" … />']} range=":12–18" />
	</div>
	<div class="w-[300px] self-start">
		<FileBlock path="docs/brief.md" repo="northport/atlas" lines={readmeRaw} preview={{ kind: "markdown", html: mdPreview.html ?? "" }} view={readmeView} onview={(v) => (readmeView = v)} />
	</div>
	<div class="w-[300px] self-start">
		<FileBlock path="package.json" repo="northport/atlas" html={packageJsonHtml} preview={{ kind: "json", value: packageJson }} view={jsonView} onview={(v) => (jsonView = v)} />
	</div>
	<div class="h-[300px] w-[300px] self-start">
		<FileBlock path="package.json" repo="northport/atlas" html={packageJsonHtml} preview={{ kind: "json", value: packageJson }} view={jsonView} onview={(v) => (jsonView = v)} fill />
	</div>
</Demo>

<Demo name="ViewSwitch" note="the tabs in the top right of a file that has a rendered view; arrow keys switch">
	<ViewSwitch view={switchView} onchange={(v) => (switchView = v)} />
	<ViewSwitch view="raw" onchange={() => {}} />
</Demo>

<Demo name="JsonTree" note="a JSON document as a tree: fold a node, filter keys and values, Expand all, Collapse all; two levels open; a long array is paged" surface="canvas">
	<div class="flex h-[260px] w-[300px] self-start overflow-hidden rounded-panel border border-line bg-surface"><JsonTree value={packageJson} class="flex-1" /></div>
	<div class="flex h-[260px] w-[300px] self-start overflow-hidden rounded-panel border border-line bg-surface"><JsonTree value={packageJson} depth={2} class="flex-1" /></div>
	<div class="flex h-[260px] w-[300px] self-start overflow-hidden rounded-panel border border-line bg-surface">
		<JsonTree value={{ assets: Array.from({ length: 240 }, (_, i) => ({ id: i + 1, name: `asset-${i + 1}.png`, archived: i % 7 === 0, folder: null })) }} depth={2} class="flex-1" />
	</div>
</Demo>

<Demo name="BlockTile" note="a block shown small, in a group or in a project's frame: note, image, file, link, code, repo, a group; linked from the workspace; being dragged out; as a button" surface="canvas">
	<div class="grid w-[560px] grid-cols-4 gap-[7px] self-start">
		{#each contextKinds as item (item.id)}
			<BlockTile {item} />
		{/each}
		<BlockTile item={{ id: "t1", kind: "note", title: "Linked note", text: "Came from the workspace canvas.", linked: true }} />
		<BlockTile item={{ id: "t2", kind: "file", title: "brief.pdf", meta: "2.4 MB, PDF", linked: true }} grab />
		<BlockTile item={{ id: "t3", kind: "link", title: "A tile that is a button", meta: "example.com" }} onclick={() => (lastAction = "tile t3")} />
	</div>
</Demo>

<Demo name="ContextBox" note="a group: solid card with a read-only mini canvas of its blocks at their places in the group (one linked to a project carries its badge; blocks without a place are laid out in rows); a preview per kind (note, image, file, link, code, repo, a group inside it), one being dragged out; drop active; empty; clickable, draggable tiles; its name being typed (double-click a name to rename)" surface="canvas">
	<div class="h-[230px] w-[300px]"><ContextBox title="UI rules" items={contextItems} /></div>
	<div class="h-[320px] w-[420px]"><ContextBox title="Everything about bulk select" items={contextKinds} draggable onitemclick={(id) => (lastAction = `item ${id}`)} /></div>
	<div class="h-[230px] w-[300px]"><ContextBox title="UI rules" items={contextItems} dropActive onitemclick={(id) => (lastAction = `item ${id}`)} /></div>
	<div class="h-[230px] w-[300px]"><ContextBox title="Mobile guidelines" items={[]} /></div>
	<div class="h-[230px] w-[300px]">
		<ContextBox
			title={groupName}
			items={contextItems}
			renaming={renamingGroup}
			onrenamestart={() => (renamingGroup = true)}
			onrename={(title) => {
				renamingGroup = false;
				if (title?.trim()) groupName = title.trim();
			}}
		/>
	</div>
</Demo>

<Demo name="ContainerBox" note="a project as a card with what the workspace linked into it (the marketing scene shows one; it is not a canvas block: projects are listed in the sidebar): creating, draft, working (selected), needs input, stopped with an error, stopped short, setup failed, done, nothing linked" surface="canvas">
	<div class="h-[230px] w-[440px]">
		<ContainerBox title="Bulk select in the asset library" status="creating" agentState="running" agentText="agent writing spec" additions={0} deletions={0} worktrees={1} linked={[{ id: "n1", kind: "note", title: "Bulk select in the asset library" }]} specLine="Writing spec.md…" selected={false} />
	</div>
	<div class="h-[230px] w-[440px]">
		<ContainerBox
			title="Bulk select in the asset library"
			status="draft"
			agentState="idle"
			additions={0}
			deletions={0}
			worktrees={2}
			linked={[
				{ id: "n1", kind: "note", title: "Bulk select in the asset library" },
				{ id: "i1", kind: "image", title: "hannah-sketch.png" },
				{ id: "f1", kind: "file", title: "apps/web/src/users/BulkActionBar.tsx" },
			]}
			specLine="spec.md, 0/3 criteria"
			selected={false}
		/>
	</div>
	<div class="h-[230px] w-[440px]">
		<ContainerBox
			title="Bulk select in the asset library"
			status="ready"
			agentState="running"
			agentText="Agent: selection state and shift-range"
			additions={52}
			deletions={7}
			worktrees={2}
			linked={[
				{ id: "n1", kind: "note", title: "Bulk select in the asset library" },
				{ id: "i1", kind: "image", title: "hannah-sketch.png" },
			]}
			specLine="spec.md, 1/3 criteria"
			selected
		/>
	</div>
	<div class="h-[230px] w-[440px]">
		<ContainerBox title="Asset folders with nested permissions and an audit trail" status="ready" agentState="awaiting_input" agentText="Agent: waiting for an answer" additions={18} deletions={2} worktrees={1} {linked} specLine="spec.md, 1/4 criteria" selected={false} />
	</div>
	<div class="h-[230px] w-[440px]">
		<ContainerBox title="Slow suite" status="ready" agentState="background" agentText="e2e: 42 of 118, 2 failed, 6 min" agentFailing additions={96} deletions={7} worktrees={1} {linked} specLine="spec.md, 5/5 criteria" selected={false} />
		<ContainerBox title="Search index rebuild" status="ready" agentState="error" additions={31} deletions={4} worktrees={1} {linked} specLine="spec.md, 1/5 criteria" selected={false} />
	</div>
	<div class="h-[230px] w-[440px]">
		<ContainerBox title="Thumbnail cache" status="ready" agentState="idle" additions={12} deletions={3} worktrees={1} {linked} specLine="spec.md, 2/6 criteria" selected={false} />
	</div>
	<div class="h-[230px] w-[440px]">
		<ContainerBox title="Fix the footer links" status="creating" direct agentState="error" additions={0} deletions={0} worktrees={1} linked={[]} specLine="no spec" selected={false} />
	</div>
	<div class="h-[230px] w-[440px]">
		<ContainerBox title="Billing banner copy" status="done" agentState="idle" additions={24} deletions={9} worktrees={1} {linked} specLine="spec.md, 3/3 criteria" selected={false} />
	</div>
	<div class="h-[230px] w-[440px]">
		<ContainerBox title="Share links that expire" status="done" agentState="idle" criteria={{ done: 9, total: 10 }} additions={141} deletions={20} worktrees={1} {linked} specLine="spec.md, 9/10 criteria" selected={false} />
	</div>
	<div class="h-[200px] w-[440px]">
		<ContainerBox title="A project that links nothing" status="draft" agentState="idle" additions={0} deletions={0} worktrees={1} linked={[]} specLine="spec.md, 0/2 criteria" selected={false} />
	</div>
</Demo>

<Demo name="TreeBlock" note="branches coloured per top-level branch, a folded branch with its count, nodes that open what they link to; zoomed out (depth 2: the top two levels); empty" surface="canvas">
	<div class="h-[260px] w-[320px] self-start">
		<TreeBlock
			title="Launch plan"
			nodes={treeDemo}
			ontoggle={(id) => (treeDemo = foldDemo(treeDemo, id))}
			onopen={(id) => (miniNote = `Open: ${id}`)}
		/>
	</div>
	<div class="h-[160px] w-[320px] self-start">
		<TreeBlock title="Launch plan" nodes={treeDemo} depth={2} />
	</div>
	<div class="h-[90px] w-[240px] self-start"><TreeBlock title="Empty" nodes={[]} /></div>
</Demo>

<Demo name="ChatLogBlock" note="last lines by tone, long text, empty, made taller (lines wrap and scroll)" surface="canvas">
	<div class="h-[150px] w-[250px] self-start">
		<ChatLogBlock
			title="Bulk select in the asset library"
			count={12}
			wrap
			lines={[
				{ text: "› Use the floating bar from the sketch", tone: "user" },
				{ text: "Working in this container. Local edits stay here unless you sync them.", tone: "muted" },
				{ text: "09:14 Bulk select: plan tasks across worktrees", tone: "accent" },
			]}
		/>
	</div>
	<div class="w-[290px] self-start">
		<ChatLogBlock
			title="Bulk select in the asset library"
			count={12}
			lines={[
				{ text: "› Use the floating bar from the sketch", tone: "user" },
				{ text: "09:14 Bulk select: plan tasks across worktrees", tone: "accent" },
				{ text: "Working in this container. Local edits stay here unless you sync them.", tone: "muted" },
			]}
		/>
	</div>
	<div class="w-[290px] self-start"><ChatLogBlock title="Billing banner copy" count={1} lines={[{ text: "09:12 ✓ Billing banner copy done", tone: "green" }]} /></div>
	<div class="w-[290px] self-start"><ChatLogBlock title="Deleted container" count={0} lines={[]} /></div>
</Demo>

<Demo name="SetupBlock" note="the repository placeholder older canvases still hold: options, loading, empty, adding (busy), a pick that failed (the reason stays on the block)" surface="canvas">
	<div class="w-[300px] self-start">
		<SetupBlock
			title="Add a repository"
			options={[
				{ id: "northport/mobile-app", label: "northport/mobile-app", description: "Mount read-only from GitHub" },
				{ id: "northport/api", label: "northport/api", description: "Mount read-only from GitHub" },
			]}
			newValue={newRepo}
			newPlaceholder="new-repo-name"
			newLabel="Create repo"
			onpick={(id) => (lastAction = `pick ${id}`)}
			onnewinput={(v) => (newRepo = v)}
			oncreate={() => (lastAction = `create ${newRepo || "new-repo"}`)}
			oncancel={() => (lastAction = "cancel setup")}
		/>
	</div>
	<div class="w-[300px] self-start">
		<SetupBlock title="Add a repository" options={[]} loading newValue="" newPlaceholder="new-repo-name" newLabel="Create repo" onpick={() => {}} onnewinput={() => {}} oncreate={() => {}} oncancel={() => {}} />
	</div>
	<div class="w-[300px] self-start">
		<SetupBlock title="Add a repository" options={[]} emptyText="Every repository the GitHub app can see is already on the canvas." newValue="" newPlaceholder="new-repo-name" newLabel="Create repo" onpick={() => {}} onnewinput={() => {}} oncreate={() => {}} oncancel={() => {}} />
	</div>
	<div class="w-[300px] self-start">
		<SetupBlock title="Add a repository" options={[{ id: "northport/api", label: "northport/api", description: "Mount read-only from GitHub" }]} busy busyText="Adding the repository…" newValue="" newPlaceholder="new-repo-name" newLabel="Create repo" onpick={() => {}} onnewinput={() => {}} oncreate={() => {}} oncancel={() => {}} />
	</div>
	<div class="w-[300px] self-start">
		<SetupBlock
			title="Add a repository"
			options={[{ id: "northport/api", label: "northport/api", description: "Mount read-only from GitHub" }]}
			error="northport/api could not be added. GitHub refused the clone: the app has no access to this repository."
			newValue=""
			newPlaceholder="new-repo-name"
			newLabel="Create repo"
			onpick={() => {}}
			onnewinput={() => {}}
			oncreate={() => {}}
			oncancel={() => {}}
		/>
	</div>
</Demo>

<Demo name="RepoPicker" note="the toolbar's repository menu: search (try “docs”, arrow keys, Enter), on-canvas marker, adding, create open, loading, nothing connected (with “Connect a repository”)" surface="canvas">
	<div class="w-[348px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<RepoPicker
			items={pickerItems}
			query={pickerQuery}
			activeId={pickerShown}
			canCreate
			canConnect
			creating={pickerCreating}
			newName={pickerName}
			onquery={(value) => (pickerQuery = value)}
			onactive={(id) => (pickerActive = id)}
			onpick={(id) => (lastAction = `pick ${id}`)}
			oncreateopen={() => {
				pickerCreating = true;
				if (pickerItems.length === 0) pickerName = pickerQuery.trim();
			}}
			oncreateclose={() => (pickerCreating = false)}
			onnewname={(value) => (pickerName = value)}
			oncreate={() => {
				lastAction = `create ${pickerName}`;
				pickerCreating = false;
			}}
			onconnect={() => (lastAction = "connect")}
		/>
	</div>
	<div class="w-[348px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<RepoPicker items={pickerRepos.slice(0, 3)} query="" activeId="r2" busyId="r2" canCreate onquery={() => {}} onactive={() => {}} onpick={() => {}} />
	</div>
	<div class="w-[348px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<RepoPicker items={[]} query="billing-service" activeId={REPO_PICKER_CREATE} canCreate creating newName="billing-service" error="billing-service could not be created. The GitHub app may not create repositories in this organization." onquery={() => {}} onactive={() => {}} onpick={() => {}} />
	</div>
	<div class="w-[348px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<RepoPicker items={[]} query="" loading activeId={null} onquery={() => {}} onactive={() => {}} onpick={() => {}} />
	</div>
	<div class="w-[348px] self-start overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay">
		<RepoPicker items={[]} query="" activeId={REPO_PICKER_CREATE} canCreate canConnect onquery={() => {}} onactive={() => {}} onpick={() => {}} onconnect={() => (lastAction = "connect")} />
	</div>
</Demo>

<Demo name="DropGhost" note="where a block dragged out of a group would land; still over its own group" surface="canvas">
	<div class="relative h-[130px] w-full overflow-hidden">
		<DropGhost x={10} y={10} width={280} height={110} title="Open questions" hint="Release to put it on the canvas" />
		<DropGhost x={320} y={10} width={240} height={90} title="support.northport.dev/t/4471" hint="Drag it outside the group to take it out" tone="idle" />
	</div>
</Demo>

<Demo name="EdgeLayer" note="repository to extracted file; a connector with a label (yard-canvas connect)" surface="canvas">
	<div class="relative h-[300px] w-full overflow-hidden">
		<EdgeLayer
			edges={[
				{ id: "s", kind: "source", d: sourceEdgePath({ x: 20, y: 20, w: 220, h: 60 }, { x: 360, y: 90, w: 220, h: 60 }) },
				{ id: "l", kind: "link", label: "depends on", ...linkEdgePath({ x: 360, y: 90, w: 220, h: 60 }, { x: 120, y: 210, w: 220, h: 60 }) },
			]}
		/>
		<div class="absolute left-[20px] top-[20px] h-[60px] w-[220px] rounded-panel border border-line bg-surface p-2.5 text-small text-fg-muted">Repository</div>
		<div class="absolute left-[360px] top-[90px] z-[3] h-[60px] w-[220px] rounded-panel border border-accent bg-surface p-2.5 text-small text-fg-muted">File</div>
		<div class="absolute left-[120px] top-[210px] z-[3] h-[60px] w-[220px] rounded-panel border border-line bg-surface p-2.5 text-small text-fg-muted">Note</div>
	</div>
</Demo>

<Demo name="Marquee" note="selection rectangle" surface="canvas">
	<div class="relative h-[120px] w-full"><Marquee x={30} y={16} width={260} height={84} /></div>
</Demo>

<Demo name="CanvasToolbar" note="first tool emphasised; Organize… and Undo / Redo in groups of their own (tooltips name the step; Redo disabled with nothing to redo); a tool that opens a menu (closed, open); disabled tools while read-only" surface="canvas">
	<CanvasToolbar {tools} ontool={(id) => (lastAction = `tool ${id}`)} />
	<CanvasToolbar tools={tools.map((t) => (t.id === "repo" ? { ...t, expanded: false } : t))} ontool={(id) => (lastAction = `tool ${id}`)} />
	<CanvasToolbar tools={tools.map((t) => (t.id === "repo" ? { ...t, expanded: true } : t))} ontool={(id) => (lastAction = `tool ${id}`)} />
	<CanvasToolbar tools={tools.map((t) => ({ ...t, disabled: t.id !== "block" }))} ontool={(id) => (lastAction = `tool ${id}`)} />
	<CanvasToolbar tools={tools.map((t) => ({ ...t, primary: t.id === "upload" }))} ontool={(id) => (lastAction = `tool ${id}`)} />
	<div class="flex items-end gap-[24px] pr-[180px]">
		<CanvasToolbar vertical tools={verticalTools} ontool={(id) => (lastAction = `tool ${id}`)} />
		<CanvasToolbar vertical tools={verticalTools.map((t) => (t.id === "settings" ? { ...t, expanded: true } : { ...t, disabled: t.id !== "settings" }))} ontool={(id) => (lastAction = `tool ${id}`)} />
	</div>
</Demo>

<Demo name="CanvasSettings" note="the toolbar's settings popover: grid, snapping to blocks and to the grid, and how close a dragged block must come to a note to merge; saved with the account" surface="canvas">
	<div class="w-[280px] rounded-panel border border-line bg-surface p-[12px]">
		<CanvasSettings value={canvasSettingsDemo} onchange={(change) => (canvasSettingsDemo = { ...canvasSettingsDemo, ...change })} />
	</div>
</Demo>

<Demo name="ShortcutSheet" note="? on the board: every shortcut the page has, by group">
	<button type="button" class="h-8 rounded-control border border-line-strong bg-transparent px-2.5 text-small text-fg" data-demo-shortcuts onclick={() => (sheetOpen = true)}>Open the shortcut sheet</button>
</Demo>

{#if sheetOpen}
	<ShortcutSheet groups={shortcutGroups} onclose={() => (sheetOpen = false)} />
{/if}

<Demo name="OrganizeDialog" note="Organize on the board: by type (default) or by proximity with an island distance; before and after drawn at the same scale, coloured by kind; the summary; Apply names how many blocks move">
	<button type="button" class="h-8 rounded-control border border-line-strong bg-transparent px-2.5 text-small text-fg" data-demo-organize="type" onclick={() => ((organizeMode = "type"), (organizeOpen = true))}>Open by type</button>
	<button type="button" class="h-8 rounded-control border border-line-strong bg-transparent px-2.5 text-small text-fg" data-demo-organize="proximity" onclick={() => ((organizeMode = "proximity"), (organizeOpen = true))}>Open by proximity</button>
</Demo>

{#if organizeOpen}
	<OrganizeDialog
		mode={organizeMode}
		distance={organizeDistance}
		distances={[
			{ value: 60, label: "Close" },
			{ value: 120, label: "Near" },
			{ value: 240, label: "Far" },
		]}
		summary={organizeSummary(organized, organizeMode)}
		before={organized.before}
		after={organized.after}
		moves={organized.moves.length}
		onmode={(next) => (organizeMode = next)}
		ondistance={(next) => (organizeDistance = next)}
		onapply={() => ((organizeOpen = false), (lastAction = `organize ${organizeMode}`))}
		oncancel={() => (organizeOpen = false)}
	/>
{/if}

<Demo name="ArchivedList" note="the toolbar's “Archived (N)” popover: blocks archived once their projects were done, with Restore; a viewer's list has no Restore; empty" surface="canvas">
	<div class="flex flex-wrap items-start gap-[16px]">
		<div class="w-[320px] rounded-panel border border-line bg-surface p-[8px] shadow-overlay">
			<ArchivedList
				items={[
					{ id: "a1", title: "Bulk select: interview notes", kind: "Note", project: "Bulk select in the asset library", when: "2h ago" },
					{ id: "a2", title: "figma.com/file/AL3", kind: "Link", project: "Billing banner copy", when: "3 Oct" },
				]}
				onrestore={(id) => (lastAction = `restore ${id}`)}
			/>
		</div>
		<div class="w-[320px] rounded-panel border border-line bg-surface p-[8px] shadow-overlay">
			<ArchivedList items={[{ id: "a3", title: "UI rules", kind: "Group", project: "Billing banner copy", when: "3 Oct" }]} />
		</div>
		<div class="w-[320px] rounded-panel border border-line bg-surface p-[8px] shadow-overlay">
			<ArchivedList items={[]} />
		</div>
	</div>
</Demo>

<Demo name="SelectionBar" note="a selection on a board: Pin, Prototype, Create spec and the one primary, Start work; without Prototype; everything selected is pinned (Unpin); with a More menu (Frame, Show on sheet); with Group; disabled; where nothing starts work, Create spec is the primary; docked across a narrow board; on a phone, one row with the other buttons in More" surface="canvas">
	<SelectionBar count={2} summary="Folder sharing requests, Support thread #4502" onpin={() => (lastAction = "pin")} onprototype={() => (lastAction = "prototype")} oncreate={() => (lastAction = "create spec")} onstart={() => (lastAction = "start work")} />
	<SelectionBar count={1} summary="northport/atlas" onpin={() => (lastAction = "unpin")} pinLabel="Unpin" oncreate={() => (lastAction = "create spec")} onstart={() => (lastAction = "start work")} />
	<SelectionBar count={3} summary="Header typo, UI rules, hannah-sketch.png" onpin={() => (lastAction = "pin")} actions={[{ id: "frame", label: "Frame" }, { id: "show-on-sheet", label: "Show on sheet", menu: true }]} onaction={(id) => (lastAction = `selection: ${id}`)} oncreate={() => (lastAction = "create spec")} onstart={() => (lastAction = "start work")} />
	<SelectionBar docked count={2} summary="Header typo, UI rules" onpin={() => (lastAction = "pin")} oncreate={() => (lastAction = "create spec")} onstart={() => (lastAction = "start work")} />
	<div class="w-[358px] max-w-full"><SelectionBar docked compact count={2} summary="Header typo, UI rules" onpin={() => (lastAction = "pin")} onprototype={() => (lastAction = "prototype")} oncreate={() => (lastAction = "create spec")} onstart={() => (lastAction = "start work")} /></div>
	<SelectionBar count={2} summary="Header typo, UI rules" oncreate={() => (lastAction = "create spec")} onstart={() => (lastAction = "work")} />
	<SelectionBar
		count={4}
		summary="Bulk select in the asset library, hannah-sketch.png, northport/atlas, Support thread #4471"
		groupable={4}
		groupKeys="⌘G"
		ongroup={() => (lastAction = "group 4 blocks")}
		oncreate={() => (lastAction = "create spec")}
	/>
	<SelectionBar count={2} summary="northport/atlas, UI rules" disabled oncreate={() => {}} onstart={() => {}} />
	<SelectionBar
		count={3}
		summary="Edge cases, selection-states.png, Review notes"
		groupable={3}
		ongroup={() => (lastAction = "group 3 blocks")}
		actions={[{ id: "take", label: "Take into workspace", title: "Copy the selected blocks onto the workspace canvas" }]}
		onaction={(id) => (lastAction = `selection: ${id}`)}
		oncreate={() => (lastAction = "create spec from a project's canvas")}
	/>
</Demo>

<Demo name="ModeSwitch" note="Select V / Hand H; arrow keys switch" surface="canvas">
	<ModeSwitch {mode} onchange={(m) => (mode = m)} />
	<ModeSwitch mode="hand" onchange={() => {}} />
</Demo>

<Demo name="ZoomControl" note="− / percent (resets) / + / Fit" surface="canvas">
	<ZoomControl {zoom} onzoomin={() => (zoom = Math.min(3, zoom + 0.25))} onzoomout={() => (zoom = Math.max(0.25, zoom - 0.25))} onreset={() => (zoom = 1)} onfit={() => (zoom = 0.6)} />
</Demo>

<Demo name="PresenceCursor" note="other people on the canvas" surface="canvas">
	<div class="relative h-[110px] w-full overflow-hidden">
		<PresenceCursor x={40} y={20} name="Hannah" colorClass="bg-avatar-2" textClass="text-fg" />
		<PresenceCursor x={220} y={50} name="Sam Ortiz" colorClass="bg-avatar-3" textClass="text-fg" />
		<PresenceCursor x={420} y={24} name="Priya" colorClass="bg-avatar-4" />
	</div>
</Demo>

<Demo name="LinkedCard" note="container canvas cards: note with a local edit (editable), link, file; click to select" surface="canvas">
	<div class="relative h-[130px] w-full">
		{#each cards as card (card.id)}
			<LinkedCard
				x={card.x}
				y={card.y}
				kind={card.kind}
				title={card.title}
				sub={card.sub}
				edited={card.edited}
				selected={cardSelected === card.id}
				editable={card.id !== "f1"}
				ontitle={(v) => (cards = cards.map((c) => (c.id === card.id ? { ...c, title: v, edited: true } : c)))}
				onsub={(v) => (cards = cards.map((c) => (c.id === card.id ? { ...c, sub: v, edited: true } : c)))}
				onpointerdown={() => (cardSelected = card.id)}
			/>
		{/each}
	</div>
</Demo>

<Demo name="LocalEditsBar" note="idle and syncing" surface="canvas">
	<LocalEditsBar
		count={cards.filter((c) => c.edited).length}
		busy={syncing}
		ondiscard={() => (cards = cards.map((c) => ({ ...c, edited: false })))}
		onsync={() => {
			syncing = true;
			setTimeout(() => {
				syncing = false;
				cards = cards.map((c) => ({ ...c, edited: false }));
			}, 900);
		}}
	/>
	<LocalEditsBar count={2} busy ondiscard={() => {}} onsync={() => {}} />
</Demo>

<Demo name="RepoTree" note="directories toggle, stars highlight, files open and extract">
	<div class="w-[260px] self-start rounded-panel border border-line px-[8px] py-[10px]">
		<RepoTree
			nodes={treeNodes}
			ontoggle={(path) => {
				const dir = path.replace(/\/$/, "");
				openDirs = openDirs.includes(dir) ? openDirs.filter((d) => d !== dir) : [...openDirs, dir];
			}}
			onopen={(path) => {
				openFile = path;
				selection = null;
			}}
			onstar={toggleStar}
			onextract={(path) => (lastAction = `extract ${short(path)}`)}
		/>
	</div>
	<span class="self-start text-small text-fg-muted">Open: {short(openFile)}, last action: {lastAction}</span>
</Demo>

<Demo name="CodeLines" note="click a line number, click another to make a range; existing highlights are tinted" column>
	<div class="grid grid-cols-2 gap-[12px]">
		<div class="rounded-panel border border-line">
			<CodeLines
				lines={(FILES[openFile] ?? []).map((text, i) => ({ n: i + 1, text }))}
				{selection}
				highlighted={highlights.filter((h) => h.path === openFile && h.lines).map((h) => h.lines!)}
				onlineclick={pickLine}
			/>
		</div>
		<div class="max-h-[190px] overflow-hidden rounded-panel border border-line">
			<CodeLines
				lines={[
					...bulkBarHtml.map((html, i) => ({ n: i + 97, html })),
					{ n: 103, html: "" },
					{ n: 104, html: '<span class="hljs-comment">// A long line that wraps when `wrap` is on: the bar stays sticky at the bottom of the grid while the selection is not empty.</span>' },
				]}
				selection={wrapSelection}
				highlighted={[{ from: 100, to: 101 }]}
				onlineclick={(n) => (wrapSelection = { from: n, to: n })}
				wrap
			/>
		</div>
	</div>
</Demo>

<Demo name="HighlightComposer" note="with a line range, and with no lines selected" column>
	<HighlightComposer
		rangeLabel={selection ? `${fileName}:${rangeText(selection)}` : "No lines selected"}
		note={composerNote}
		buttonLabel={selection ? "Highlight lines" : "Highlight file"}
		onnote={(v) => (composerNote = v)}
		onadd={addHighlight}
	/>
	<HighlightComposer rangeLabel="No lines selected" note="" buttonLabel="Highlight file" onnote={() => {}} onadd={() => {}} />
</Demo>

<Demo name="HighlightCard" note="dir / file / lines, with and without a note; a label that opens its target; read-only" surface="deep">
	<div class="flex w-[256px] flex-col gap-[8px] self-start">
		<span class="text-small font-medium text-fg-muted">Highlights ({highlights.length})</span>
		{#each highlights as h (h.id)}
			<HighlightCard
				kind={h.kind}
				label={short(h.path) + (h.lines ? `:${rangeText(h.lines)}` : "")}
				note={h.note}
				onnote={(v) => (highlights = highlights.map((x) => (x.id === h.id ? { ...x, note: v } : x)))}
				onremove={() => (highlights = highlights.filter((x) => x.id !== h.id))}
			/>
		{/each}
		<span class="text-small text-fg-muted">Highlights set priority. The agent can still read the whole repo.</span>
	</div>
	<div class="flex w-[256px] flex-col gap-[8px] self-start">
		<HighlightCard kind="dir" label="users/" note={cardNote} onnote={(v) => (cardNote = v)} onremove={() => {}} />
		<HighlightCard kind="lines" label="packages/design-system/src/components/forms/Checkbox.tsx:112–148" note="" onnote={() => {}} onremove={() => {}} />
		<HighlightCard kind="file" label="users/BulkActionBar.tsx" note="Reuse this bar" onnote={() => {}} onremove={() => {}} onopen={() => (lastAction = "open users/BulkActionBar.tsx")} />
		<HighlightCard kind="dir" label="src/assets/" note="" readonly onnote={() => {}} onremove={() => {}} />
	</div>
</Demo>

<Demo name="ExpandShell" note="the overlay: a large panel centred over the canvas on a scrim (Close, Esc or a press on the scrim closes it), around the repo explorer; below, the full-screen variant a narrow screen gets, with its large Close" surface="canvas" column>
	{#snippet children(theme)}
		<div class="canvas-dots relative flex h-[520px] w-full">
			{#if expandOpen && theme === "light"}
				<ExpandShell kind="Repository" title="northport/atlas" oncollapse={() => (expandOpen = false)}>
					{#snippet tools()}
						<span class="hidden text-small text-fg-muted lg:inline">Highlight files or lines with notes. Extract any file as its own read-only block.</span>
					{/snippet}
					<div class="grid min-h-0 flex-1 grid-cols-[minmax(200px,260px)_minmax(0,1fr)_minmax(200px,280px)]">
						<div class="overflow-auto border-r border-line px-[8px] py-[10px]">
							<RepoTree
								nodes={treeNodes}
								ontoggle={(path) => {
									const dir = path.replace(/\/$/, "");
									openDirs = openDirs.includes(dir) ? openDirs.filter((d) => d !== dir) : [...openDirs, dir];
								}}
								onopen={(path) => {
									openFile = path;
									selection = null;
								}}
								onstar={toggleStar}
								onextract={(path) => (lastAction = `extract ${short(path)}`)}
							/>
						</div>
						<div class="flex min-w-0 flex-col">
							<div class="flex gap-[10px] border-b border-line px-[14px] py-[8px] font-mono text-small text-fg-muted">
								<span class="min-w-0 flex-1 truncate">{openFile}</span>
							</div>
							<div class="min-h-0 flex-1 overflow-auto">
								<CodeLines
									lines={(FILES[openFile] ?? []).map((text, i) => ({ n: i + 1, text }))}
									{selection}
									highlighted={highlights.filter((h) => h.path === openFile && h.lines).map((h) => h.lines!)}
									onlineclick={pickLine}
								/>
							</div>
							<HighlightComposer
								rangeLabel={selection ? `${fileName}:${rangeText(selection)}` : "No lines selected"}
								note={composerNote}
								buttonLabel={selection ? "Highlight lines" : "Highlight file"}
								onnote={(v) => (composerNote = v)}
								onadd={addHighlight}
							/>
						</div>
						<div class="flex flex-col gap-[8px] overflow-auto border-l border-line bg-bg p-[12px]">
							<span class="text-small font-medium text-fg-muted">Highlights ({highlights.length})</span>
							{#each highlights as h (h.id)}
								<HighlightCard
									kind={h.kind}
									label={short(h.path) + (h.lines ? `:${rangeText(h.lines)}` : "")}
									note={h.note}
									onnote={(v) => (highlights = highlights.map((x) => (x.id === h.id ? { ...x, note: v } : x)))}
									onremove={() => (highlights = highlights.filter((x) => x.id !== h.id))}
								/>
							{/each}
							<span class="text-small text-fg-muted">Highlights set priority. The agent can still read the whole repo.</span>
						</div>
					</div>
				</ExpandShell>
			{:else if theme === "light"}
				<button type="button" class="m-auto h-8 rounded-control border border-line-strong bg-transparent px-2.5 text-small text-fg" onclick={() => (expandOpen = true)}>Expand again</button>
			{:else}
				<span class="m-auto text-small text-fg-muted">The window opens once, over the page, from the light copy.</span>
			{/if}
		</div>
		<div class="relative h-[300px] w-full max-w-[420px]">
			<ExpandShell kind="Image" title="hannah-sketch.png" variant="full" oncollapse={() => (expandZoom = 1)}>
				{#snippet tools()}
					<ZoomControl zoom={expandZoom} onzoomin={() => (expandZoom = Math.min(3, expandZoom + 0.25))} onzoomout={() => (expandZoom = Math.max(0.5, expandZoom - 0.25))} onreset={() => (expandZoom = 1)} onfit={() => (expandZoom = 0.5)} />
				{/snippet}
				<div class="flex flex-1 items-center justify-center overflow-auto bg-bg">
					<div
						class="placeholder-stripes flex flex-none items-center justify-center rounded-panel border border-line font-mono text-small text-fg-muted"
						style="width:{Math.round(260 * expandZoom)}px;height:{Math.round(150 * expandZoom)}px"
					>
						hannah-sketch.png
					</div>
				</div>
			</ExpandShell>
		</div>
	{/snippet}
</Demo>

<Demo name="UploadDropzone" note="shown while files are dragged over the canvas" surface="canvas" column>
	<div class="relative h-[200px] w-full">
		<UploadDropzone visible={dropVisible} hint="Images become image blocks, other files become attachments" />
	</div>
	<button type="button" class="self-start h-8 rounded-control border border-line-strong bg-transparent px-2.5 text-small text-fg" onclick={() => (dropVisible = !dropVisible)}>
		{dropVisible ? "Hide" : "Show"} dropzone
	</button>
</Demo>

<!-- Composed: the prototype's initial canvas. Not a component of its own. -->
<section class="flex min-w-0 flex-col gap-[8px]" data-component="MiniCanvas">
	<div class="flex items-baseline gap-[10px]">
		<h3 class="m-0 text-body font-semibold text-fg">Mini canvas</h3>
		<span class="text-small text-fg-muted">{miniNote}</span>
	</div>
	<div class="canvas-dots relative h-[640px] overflow-hidden rounded-panel border border-line bg-bg">
		<div class="absolute inset-0 overflow-auto">
			<div class="relative h-[620px] w-[1440px]" style="cursor:{miniMode === 'hand' ? 'grab' : 'default'}">
				<EdgeLayer {edges} />

				<BlockFrame {...frame("n1")} toolbar={single === "n1" ? toolbarBlock : undefined}>
					<NoteBlock author="Alex" preview={notePreview} />
				</BlockFrame>
				<BlockFrame {...frame("i1")} toolbar={single === "i1" ? toolbarBlock : undefined}>
					<ImageBlock name="hannah-sketch.png" />
				</BlockFrame>
				<BlockFrame {...frame("r1")} toolbar={single === "r1" ? toolbarRepo : undefined}>
					<RepoBlock name="northport/atlas" branch="main" defaultBranch="main" onexplore={() => (miniNote = "Explore northport/atlas")} />
				</BlockFrame>
				<BlockFrame {...frame("f1")} toolbar={single === "f1" ? toolbarBlock : undefined}>
					<FileBlock path="apps/web/src/users/BulkActionBar.tsx" repo="northport/atlas" lines={bulkBar.slice(0, 4)} />
				</BlockFrame>
				<BlockFrame {...frame("r2")} toolbar={single === "r2" ? toolbarRepo : undefined}>
					<RepoBlock name="northport/design-system" branch="main" defaultBranch="main" onexplore={() => (miniNote = "Explore northport/design-system")} />
				</BlockFrame>
				<BlockFrame {...frame("l1")} badge={projectLinks.includes("l1") ? "In 1 project" : undefined} badgeLabel={'Linked into "Billing banner copy"'} onbadge={() => (miniNote = "Badge: unlink from Billing banner copy")} toolbar={single === "l1" ? toolbarBlock : undefined}>
					<LinkBlock title="Support thread #4471" url="support.northport.dev/t/4471" />
				</BlockFrame>
				<BlockFrame {...frame("cx1")} height={230} z={1} badge={projectLinks.includes("cx1") ? "In 1 project" : undefined} badgeLabel={'Linked into "Billing banner copy"'} onbadge={() => (miniNote = "Badge: unlink from Billing banner copy")} toolbar={single === "cx1" ? toolbarBlock : undefined}>
					<ContextBox title="UI rules" items={contextItems} />
				</BlockFrame>
				<Marquee x={24} y={40} width={592} height={206} />
				<PresenceCursor x={770} y={236} name="Hannah" colorClass="bg-avatar-2" textClass="text-fg" />
			</div>
		</div>

		<ModeSwitch class="absolute left-[14px] top-[14px] z-20" mode={miniMode} onchange={(m) => (miniMode = m)} />
		<div class="pointer-events-none absolute inset-x-[14px] bottom-[14px] z-20 flex flex-wrap items-end justify-between gap-[12px]">
			<CanvasToolbar {tools} ontool={(id) => (miniNote = `Tool: ${id}`)} />
			<SelectionBar
				count={selectedBlocks.length}
				summary={selectedBlocks.length ? selectedBlocks.map((id) => titles[id]).join(", ") : "Start from instructions alone"}
				oncreate={() => (miniNote = `Create spec from ${selectedBlocks.length} block(s)`)}
			/>
		</div>
	</div>
</section>

{#snippet toolbarBlock()}
	{@render actionBar(linkActions(false))}
{/snippet}
{#snippet toolbarRepo()}
	{@render actionBar([{ id: "explore", label: "Explore files" }, ...linkActions(false).slice(1)])}
{/snippet}
