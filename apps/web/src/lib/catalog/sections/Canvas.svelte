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
	let expandOpen = $state(false);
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





































{#if sheetOpen}
	<ShortcutSheet groups={shortcutGroups} onclose={() => (sheetOpen = false)} />
{/if}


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
