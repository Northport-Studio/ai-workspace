import { defineStory, type ArgType, type Args } from "../story.ts";
import CanvasBlockStory from "./CanvasBlockStory.svelte";
import CanvasBoxStory from "./CanvasBoxStory.svelte";
import CanvasChromeStory from "./CanvasChromeStory.svelte";
import CanvasPickerStory from "./CanvasPickerStory.svelte";

const section = "canvas";
const surface = "canvas" as const;
const sel = (...options: string[]): ArgType => ({ control: "select", options });
const bool = (label?: string): ArgType => ({ control: "boolean", label });
const text = (label?: string): ArgType => ({ control: "text", label });
const num = (min: number, max: number, step = 1, label?: string): ArgType => ({ control: "range", min, max, step, label });
const open: ArgType = { control: "action", target: "open", label: "Open" };
/** Presets named after the values of one select arg. */
const by = (key: string, values: string[], extra: Args = {}) => Object.fromEntries(values.map((v) => [v, { [key]: v, ...extra }]));

const block = (component: string, note: string, rest: { argTypes: Record<string, ArgType>; args: Args; presets?: Record<string, Args>; frame?: { width?: number; height?: number } }) =>
	defineStory({ component, title: component, section, note, surface, render: CanvasBlockStory, ...rest, args: { kind: component, ...rest.args } });
const box = (component: string, note: string, rest: { argTypes: Record<string, ArgType>; args: Args; presets?: Record<string, Args>; frame?: { width?: number; height?: number } }) =>
	defineStory({ component, title: component, section, note, surface, render: CanvasBoxStory, ...rest, args: { kind: component, ...rest.args } });
const picker = (component: string, note: string, rest: { argTypes: Record<string, ArgType>; args: Args; presets?: Record<string, Args> }) =>
	defineStory({ component, title: component, section, note, surface, render: CanvasPickerStory, ...rest, args: { kind: component, ...rest.args } });
const chrome = (component: string, note: string, rest: { argTypes: Record<string, ArgType>; args: Args; presets?: Record<string, Args>; surface?: "canvas" | "paper" | "dark" | "deep" }) =>
	defineStory({ component, title: component, section, note, surface, render: CanvasChromeStory, ...rest, args: { kind: component, ...rest.args } });

const noteKinds = ["short", "long", "rich", "empty", "rich text"];
const fileKinds = ["markdown", "code", "text", "image", "audio", "other"];
const repoStates = ["default", "cloning", "clone failed", "runner offline", "fetching", "checking out", "read-only", "project canvas", "counts unknown"];
const containerStates = ["creating", "draft", "working", "needs input", "background run failing", "error", "stopped", "setup failed", "done"];

export default [
	// ── Blocks ──────────────────────────────────────────────────────────────
	block("NoteBlock", "static preview, a new note's placeholders, clamped preview, numbered lists with quote, code, rule and table, rich-text children", {
		argTypes: { author: text(), time: text(), content: sel(...noteKinds), placeholders: bool("Placeholders (empty note)"), maxLines: num(0, 12, 1, "Max lines (0 = none)"), width: num(200, 400, 20) },
		args: { author: "Alex", time: "", content: "short", placeholders: true, maxLines: 0, width: 300 },
		presets: { Short: {}, "New note": { content: "empty", time: "just now" }, Clamped: { content: "long", maxLines: 7, author: "Hannah" }, Rich: { content: "rich", author: "Sam" }, "Rich text": { content: "rich text", author: "Sam" } },
	}),
	block("NoteAttachment", "blocks inside a note: image, an image that is missing, file, link card; compact for the canvas", {
		argTypes: { attachment: sel("image", "file", "link"), title: text(), meta: text(), loaded: bool("Picture loaded"), compact: bool(), width: num(200, 400, 20) },
		args: { attachment: "file", title: "support-export-4471.csv", meta: "CSV, 48 KB", loaded: false, compact: false, width: 300 },
		presets: {
			Image: { attachment: "image", title: "component-sheet.png", meta: "", loaded: true },
			"Image missing": { attachment: "image", title: "hannah-sketch.png", meta: "uploads/hannah-sketch.png" },
			File: {},
			Link: { attachment: "link", title: "Support thread #4471", meta: "support.northport.dev/t/4471" },
			Compact: { title: "a-very-long-file-name-for-an-export-2026-10-02.pdf", meta: "PDF, 2.4 MB", compact: true, width: 230 },
		},
	}),
	block("ReferenceCard", "a reference in a spec: image, note, code, file, link, repository, one whose block is gone; as a chip inside a sentence; compact", {
		argTypes: { refKind: sel("image", "note", "code", "file", "link", "repo", "block", "context"), title: text(), label: text(), meta: text(), missing: bool(), compact: bool(), inline: bool(), loaded: bool("Picture loaded"), brokenImage: bool("Picture fails"), width: num(200, 400, 20) },
		args: { refKind: "note", title: "Open questions", label: "Note", meta: "on this canvas", missing: false, compact: false, inline: false, loaded: false, brokenImage: false, width: 320 },
		presets: {
			Note: {},
			Image: { refKind: "image", title: "Sketch of the grid", label: "Image", meta: "uploads/hannah-sketch.png", loaded: true },
			"Image fails": { refKind: "image", title: "a-picture-that-does-not-load.png", label: "Image", meta: "uploads/gone.png", brokenImage: true },
			Code: { refKind: "code", title: "BulkActionBar.tsx", label: "Code", meta: "atlas, lines 1 to 14" },
			Repository: { refKind: "repo", title: "northport/atlas", label: "Repository", meta: "ctr/bulk-select" },
			Missing: { refKind: "block", title: "Old pricing notes", label: "Block", meta: "no longer on this canvas", missing: true },
			Inline: { refKind: "repo", title: "northport/atlas", inline: true },
			Compact: { refKind: "context", title: "UI rules", label: "Group", meta: "3 blocks", compact: true, width: 220 },
		},
	}),
	block("ImageBlock", "placeholder, uploading with progress, loaded, custom height, filling a resized block (scaled to fit)", {
		argTypes: { name: text(), state: sel("placeholder", "loaded", "uploading"), progress: num(0, 1, 0.05), height: num(0, 300, 10, "Height (0 = auto)"), fill: bool(), width: num(120, 360, 10) },
		args: { name: "hannah-sketch.png", state: "placeholder", progress: 0.62, height: 0, fill: false, width: 230 },
		presets: { Placeholder: {}, Loaded: { state: "loaded", name: "component-sheet.png" }, Uploading: { state: "uploading", name: "upload-9.png" }, Filling: { state: "loaded", fill: true, width: 150, name: "component-sheet.png" }, "Custom height": { name: "a-very-long-file-name-for-a-screenshot-2026-10-02.png", height: 80, width: 180 } },
	}),
	block("LinkBlock", "plain, favicon, long text; with a page preview (compact, a cover when wide or tall, a picture that does not load, reading); Show page: the page live in the block, and a site that refuses frames", {
		argTypes: {
			view: sel("card", "web"),
			title: text(),
			url: text(),
			site: text(),
			description: text(),
			cover: sel("none", "loads", "broken"),
			favicon: bool(),
			loading: bool("Reading the page"),
			notice: bool("Site refuses frames"),
			width: num(200, 400, 20),
			height: num(0, 300, 10, "Height (0 = auto)"),
		},
		args: { view: "card", title: "Support thread #4471", url: "support.northport.dev/t/4471", site: "", description: "", cover: "none", favicon: false, loading: false, notice: false, width: 240, height: 0 },
		presets: {
			Plain: {},
			Favicon: { title: "Figma: Asset library v3", url: "figma.com/file/AL3", favicon: true },
			"With preview": { title: "Bulk actions for the asset grid", url: "linear.app/northport/issue/AL-212", site: "Linear", description: "Select many assets and delete, move or tag them in one go. Design is signed off; the grid needs a selection model first.", cover: "loads" },
			Wide: { title: "Bulk actions for the asset grid", url: "linear.app/northport/issue/AL-212", site: "Linear", description: "Select many assets and delete, move or tag them in one go.", cover: "loads", width: 340 },
			"Picture fails": { title: "A picture that does not load is left out", site: "support.northport.dev", cover: "broken", width: 340 },
			Reading: { title: "example.com/reading", url: "example.com/reading", loading: true },
			"Show page": { view: "web", title: "Northport", site: "northport.dev", url: "northport.dev", width: 360, height: 240 },
			Refused: { view: "web", title: "GitHub", site: "GitHub", url: "github.com/northport/assets", notice: true, width: 360, height: 240 },
		},
	}),
	block("WebFrame", "a web page framed in a block (sandboxed, no referrer, lazy): covered until the block is selected, then it takes the pointer; a site that refuses frames shows a notice with Open", {
		argTypes: { title: text(), interactive: bool(), refused: bool("Site refuses frames"), width: num(200, 400, 20) },
		args: { title: "Covered: the canvas keeps the pointer", interactive: false, refused: false, width: 260 },
		presets: { Covered: {}, Interactive: { interactive: true, title: "Interactive" }, Refused: { refused: true, title: "Refused" } },
	}),
	block("FilePreviewBlock", "a file on the canvas with its preview: Markdown rendered, code highlighted, plain text, image, audio; reading; offline without a copy; binary kinds are the plain card", {
		argTypes: { name: text(), size: text(), type: text(), fileKind: sel(...fileKinds), state: sel("ready", "loading", "error") },
		args: { name: "brief.md", size: "2.1 KB", type: "MD", fileKind: "markdown", state: "ready" },
		presets: {
			Markdown: {},
			Code: { name: "main.rs", size: "80 KB", type: "RS", fileKind: "code" },
			HTML: { name: "index.html", size: "310 B", type: "HTML", fileKind: "code" },
			Text: { name: "interview-4.txt", size: "96 B", type: "TXT", fileKind: "text" },
			Image: { name: "sketch.webp", size: "18 KB", type: "WEBP", fileKind: "image" },
			Audio: { name: "standup.mp3", size: "1.2 MB", type: "MP3", fileKind: "audio" },
			Reading: { name: "notes.md", state: "loading" },
			Offline: { name: "plan.md", state: "error" },
			Other: { name: "export.zip", size: "12 MB", type: "ZIP", fileKind: "other" },
		},
	}),
	block("FilePreview", "the expanded view of a file: as much as was read, scrolling; a truncated file says so; a PDF in the browser's viewer (here without a file: its placeholder)", {
		argTypes: { fileKind: sel("markdown", "code", "pdf"), name: text(), truncated: bool(), width: num(240, 520, 20) },
		args: { fileKind: "markdown", name: "brief.md", truncated: false, width: 420 },
		presets: { Markdown: {}, Code: { fileKind: "code", name: "main.rs", truncated: true }, PDF: { fileKind: "pdf", name: "brief.pdf", width: 300 } },
	}),
	block("FileAttachmentBlock", "an uploaded file with its path, uploading, long name", {
		argTypes: { name: text(), size: text(), type: text(), path: text(), uploading: bool(), progress: num(0, 1, 0.05) },
		args: { name: "asset-library-brief.pdf", size: "2.4 MB", type: "PDF", path: "uploads/asset-library-brief.pdf", uploading: false, progress: 0.35 },
		presets: { Uploaded: {}, Uploading: { name: "usage-export.csv", size: "18.2 MB", type: "CSV", path: "", uploading: true }, "Long name": { name: "northport-asset-library-research-interviews-round-2.docx", size: "412 KB", type: "DOCX", path: "" } },
	}),
	block("FileBlock", "plain lines, highlighted html with a line range, long path, filling a resized block; Markdown and JSON open rendered, with View and Raw tabs", {
		argTypes: { content: sel("plain", "highlighted", "markdown", "json"), path: text(), repo: text(), range: text(), fill: bool(), width: num(200, 400, 10) },
		args: { content: "plain", path: "apps/web/src/users/BulkActionBar.tsx", repo: "northport/atlas", range: "", fill: false, width: 290 },
		presets: {
			Plain: {},
			Highlighted: { content: "highlighted", path: "users/BulkActionBar.tsx", range: ":1–6" },
			"Long path": { path: "packages/design-system/src/components/forms/Checkbox.tsx", repo: "northport/design-system", range: ":12–18" },
			Markdown: { content: "markdown", width: 300 },
			JSON: { content: "json", width: 300 },
			"JSON, filling": { content: "json", width: 300, fill: true },
		},
	}),
	block("ViewSwitch", "the tabs in the top right of a file that has a rendered view; arrow keys switch", {
		argTypes: { view: sel("preview", "raw") },
		args: { view: "preview" },
		presets: { Preview: {}, Raw: { view: "raw" } },
	}),
	block("JsonTree", "a JSON document as a tree: fold a node, filter keys and values, Expand all, Collapse all; a long array is paged", {
		argTypes: { source: sel("package.json", "long array"), depth: num(0, 4, 1, "Open levels (0 = default)") },
		args: { source: "package.json", depth: 0 },
		presets: { Default: {}, "Two levels open": { depth: 2 }, "Long array": { source: "long array", depth: 2 } },
	}),
	block("ChatLogBlock", "last lines by tone, long text, empty, made taller (lines wrap and scroll)", {
		argTypes: { title: text(), count: num(0, 99), log: sel("several", "done", "none"), wrap: bool(), width: num(200, 400, 10), height: num(60, 240, 10) },
		args: { title: "Bulk select in the asset library", count: 12, log: "several", wrap: false, width: 290, height: 130 },
		presets: { Lines: {}, Wrapped: { wrap: true, width: 250, height: 150 }, Done: { title: "Billing banner copy", count: 1, log: "done" }, Empty: { title: "Deleted container", count: 0, log: "none" } },
	}),
	block("TreeBlock", "branches coloured per top-level branch, a folded branch with its count, nodes that open what they link to; zoomed out; empty", {
		argTypes: { title: text(), depth: num(0, 3, 1, "Zoomed-out depth (0 = full)"), empty: bool() },
		args: { title: "Launch plan", depth: 0, empty: false },
		presets: { Full: {}, "Zoomed out": { depth: 2 }, Empty: { title: "Empty", empty: true } },
	}),
	block("SetupBlock", "the repository placeholder older canvases still hold: options, loading, empty, adding (busy), a pick that failed", {
		argTypes: { title: text(), state: sel("options", "loading", "empty", "busy", "error") },
		args: { title: "Add a repository", state: "options" },
		presets: by("state", ["options", "loading", "empty", "busy", "error"]),
	}),

	// ── Boxes ───────────────────────────────────────────────────────────────
	box("RepoBlock", "the branch it reads with head and fetched, its projects, the quick actions with counts and the menu; cloning, error, checking a branch out, read-only, a project's canvas", {
		argTypes: { name: text(), branch: text(), state: sel(...repoStates), projects: bool("Show projects"), menuOpen: bool("Menu open"), tall: bool("Tall, with files"), width: num(260, 400, 20) },
		args: { name: "Northport-Studio/ai-workspace", branch: "main", state: "default", projects: true, menuOpen: false, tall: false, width: 360 },
		presets: {
			Default: {},
			"Other branch": { branch: "release/2.4" },
			"Tall with files": { name: "northport/atlas", tall: true, menuOpen: true },
			"Counts unknown": { name: "northport/atlas", state: "counts unknown", width: 300 },
			"Read-only": { name: "northport/brand-reference", state: "read-only", width: 300 },
			Cloning: { name: "northport/docs", state: "cloning", width: 260 },
			"Clone failed": { name: "northport/mobile-app", state: "clone failed", width: 300 },
			"Checking out": { name: "northport/atlas", state: "checking out", width: 300 },
			"Long branch": { name: "northport/atlas", branch: "feat/asset-folders-with-nested-permissions-and-audit-trail", width: 300, projects: false },
			"Project canvas": { name: "northport/atlas", branch: "ctr/bulk-select", state: "project canvas", width: 300 },
			Fetching: { name: "northport/atlas", state: "fetching", width: 300 },
			"Runner offline": { name: "northport/atlas", state: "runner offline", width: 300 },
		},
	}),
	box("BlockTile", "a block shown small, in a group or in a project's frame: note, image, file, link, code, repo, a group; linked from the workspace; being dragged out; as a button", {
		argTypes: { tile: sel("note", "image", "file", "link", "code", "repo", "group"), linkedTile: bool("Linked from workspace"), lifted: bool("Being dragged out"), grab: bool("Can be picked up"), button: bool("As a button") },
		args: { tile: "note", linkedTile: false, lifted: false, grab: false, button: false },
		presets: { ...by("tile", ["note", "image", "file", "link", "code", "repo", "group"]), Linked: { linkedTile: true, tile: "file", grab: true }, Button: { tile: "link", button: true } },
	}),
	box("ContextBox", "a group: a card with a read-only mini canvas of its blocks; a preview per kind; drop active; empty; clickable, draggable tiles; its name being typed", {
		argTypes: { title: text(), content: sel("notes and image", "every kind", "empty"), dropActive: bool("Drop active"), renaming: bool("Renaming"), width: num(240, 460, 20), height: num(180, 360, 10) },
		args: { title: "UI rules", content: "notes and image", dropActive: false, renaming: false, width: 300, height: 230 },
		presets: { Default: {}, "Every kind": { title: "Everything about bulk select", content: "every kind", width: 420, height: 320 }, "Drop active": { dropActive: true }, Empty: { title: "Mobile guidelines", content: "empty" }, Renaming: { renaming: true, title: "Group" } },
	}),
	box("ContainerBox", "a project as a card with what the workspace linked into it: creating, draft, working, needs input, stopped, setup failed, done", {
		argTypes: { title: text(), state: sel(...containerStates), selected: bool(), linkedBlocks: bool("Linked blocks"), worktrees: num(1, 4) },
		args: { title: "Bulk select in the asset library", state: "draft", selected: false, linkedBlocks: true, worktrees: 1 },
		presets: { ...by("state", containerStates), Selected: { state: "working", selected: true }, "Nothing linked": { linkedBlocks: false } },
	}),
	box("BlockFrame", "positioned wrapper: idle, selected with toolbar and grips, drop target, dimmed, local edit badge, fixed height, being dragged, pinned, with its maker's dot", {
		argTypes: { title: text(), width: num(160, 320, 10), selected: bool(), resizable: bool(), dragging: bool(), dimmed: bool(), dropTarget: bool("Drop target"), pinned: bool(), fixedHeight: bool("Fixed height"), badge: text(), badgeTone: sel("neutral", "amber", "green"), owner: text("Made by") },
		args: { title: "Idle block", width: 230, selected: false, resizable: false, dragging: false, dimmed: false, dropTarget: false, pinned: false, fixedHeight: false, badge: "", badgeTone: "neutral", owner: "" },
		presets: {
			Idle: {},
			Selected: { selected: true, resizable: true, badge: "In 2 projects", title: "Selected, with toolbar and grips" },
			"Drop target": { dropTarget: true, badge: "In 1 project", title: "Drop target" },
			Dimmed: { dimmed: true, title: "Dimmed while dragging" },
			"Local edit": { badge: "Local edit", badgeTone: "amber", title: "Edited only in a project" },
			Done: { badge: 'Done in "Bulk select in the asset li…"', badgeTone: "green", title: "Done: its project merged" },
			"Fixed height": { fixedHeight: true, resizable: true, title: "A height of its own: the content fills it" },
			Dragging: { selected: true, dragging: true, title: "Being dragged" },
			Pinned: { pinned: true, title: "Pinned: always in the agent's context" },
			"Pinned and selected": { pinned: true, selected: true, title: "Pinned and selected" },
			"Made by Noor": { owner: "Noor", title: "Made by Noor" },
		},
	}),
	box("BlockActionBar", "quick actions as icons (tooltips) and the rest in “…”; closed, open; a file block on a project's canvas; one text action", {
		argTypes: { set: sel("icons", "with menu", "menu open", "project file", "one text action") },
		args: { set: "icons" },
		presets: by("set", ["icons", "with menu", "menu open", "project file", "one text action"]),
	}),
	box("CommentBadge", "open threads on a block", {
		argTypes: { count: num(1, 99) },
		args: { count: 1 },
		presets: { One: {}, Three: { count: 3 } },
	}),
	box("CommentThread", "a thread with an answer box; a resolved one on a passage; a viewer reading", {
		argTypes: { state: sel("open", "resolved", "viewer") },
		args: { state: "open" },
		presets: by("state", ["open", "resolved", "viewer"]),
	}),
	box("CommentComposer", "the one comment field: grows with its text, ⌘↵ sends, Esc cancels, a pasted or dropped file attaches with its progress, @ offers people; the field with buttons under it, and the inline box of a popover", {
		argTypes: { variant: sel("field", "inline"), attachments: sel("none", "uploading", "failed", "attached"), text: text("Text") },
		args: { variant: "field", attachments: "none", text: "" },
		presets: { Field: {}, Inline: { variant: "inline" }, Uploading: { attachments: "uploading", text: "The header in this sketch" }, Failed: { attachments: "failed", variant: "inline" }, Attached: { attachments: "attached", text: "See the plan" } },
	}),
	box("CommentList", "comments in order: a thread (Delete on your own), a prototype screen's numbered pins with replies and attachments, a review's rows (sent, used, Edit and Delete)", {
		argTypes: { variant: sel("thread", "pins", "review") },
		args: { variant: "thread" },
		presets: by("variant", ["thread", "pins", "review"]),
	}),
	box("ZoomImage", "a picture to look at closely: zoom with the controls or the wheel, drag to move, 1:1; on a canvas, or plain in a frame", {
		argTypes: { canvas: bool("On a canvas") },
		args: { canvas: true },
		presets: { Canvas: {}, Plain: { canvas: false } },
	}),
	box("AttachmentChips", "a comment's files, docs and blocks: links once saved; the draft's with progress, an error with Retry, and remove", {
		argTypes: { state: sel("saved", "draft") },
		args: { state: "saved" },
		presets: by("state", ["saved", "draft"]),
	}),

	// ── Pickers and lists ───────────────────────────────────────────────────
	picker("BranchPicker", "a repository's branch list: searchable (try “feat”, arrow keys), short, checking one out, loading, could not be read, no match", {
		argTypes: { state: sel("list", "with details", "checking out", "loading", "error", "no match"), size: sel("long", "short"), searchable: bool() },
		args: { state: "list", size: "long", searchable: true },
		presets: { List: {}, "With details": { state: "with details" }, Short: { size: "short", searchable: false }, "Checking out": { state: "checking out", size: "short" }, Loading: { state: "loading" }, Error: { state: "error" }, "No match": { state: "no match" } },
	}),
	picker("RepoRefList", "the repo block's Pull requests and Branches windows: each row starts a new project with an intent; a fork's pull request cannot; loading, could not be read", {
		argTypes: { noun: sel("pull requests", "branches"), state: sel("rows", "loading", "error", "empty") },
		args: { noun: "pull requests", state: "rows" },
		presets: { "Pull requests": {}, Branches: { noun: "branches" }, Loading: { state: "loading" }, Error: { state: "error" }, Empty: { state: "empty" } },
	}),
	picker("ReferencePicker", "what “Reference a block…”, “Mention a repository…” and @ open: type to filter, arrows move, Enter picks; a row being linked; without its own search; nothing matching; a doc's Code from a repository opened into a repository's files, then a file's lines (the row above the search, or Backspace, goes back)", {
		argTypes: { state: sel("list", "linking", "no search", "nothing matching", "repository files", "lines") },
		args: { state: "list" },
		presets: by("state", ["list", "linking", "no search", "nothing matching", "repository files", "lines"]),
	}),
	picker("RepoPicker", "the toolbar's repository menu: search (try “docs”), on-canvas marker, adding, create open, loading, nothing connected", {
		argTypes: { state: sel("list", "adding", "create failed", "loading", "nothing connected") },
		args: { state: "list" },
		presets: by("state", ["list", "adding", "create failed", "loading", "nothing connected"]),
	}),

	// ── Canvas chrome ───────────────────────────────────────────────────────
	chrome("CanvasOfflinePill", "top centre of a canvas while it is read-only: red while the runner is offline, yellow while only the connection lags", {
		argTypes: { text: text(), tone: sel("offline", "warn"), detail: text("Tooltip"), width: num(160, 400, 20) },
		args: { text: "", tone: "offline", detail: "Changes are not saved until the runner is back.", width: 400 },
		presets: { Offline: {}, Lagging: { text: "Connection lagging, read-only", tone: "warn", detail: "The connection is lagging. Nothing can be changed until it recovers." }, Narrow: { width: 200 } },
		surface,
	}),
	chrome("LostViewPill", "top centre of a canvas whose blocks are all off screen: go to the nearest block, or fit them all", {
		argTypes: { width: num(200, 400, 20) },
		args: { width: 400 },
		presets: { Default: {}, Narrow: { width: 300 } },
		surface,
	}),
	chrome("CanvasToolbar", "first tool emphasised; Organize… and Undo / Redo in groups of their own; a tool that opens a menu; disabled tools while read-only; the vertical toolbar", {
		argTypes: { vertical: bool(), state: sel("default", "menu closed", "menu open", "read-only", "upload primary", "settings open") },
		args: { vertical: false, state: "default" },
		presets: { Default: {}, "Menu closed": { state: "menu closed" }, "Menu open": { state: "menu open" }, "Read-only": { state: "read-only" }, "Upload primary": { state: "upload primary" }, Vertical: { vertical: true }, "Vertical, settings": { vertical: true, state: "settings open" } },
		surface,
	}),
	chrome("CanvasSettings", "the toolbar's settings popover: grid, snapping to blocks and to the grid, and how close a dragged block must come to a note to merge", {
		argTypes: {},
		args: {},
		surface,
	}),
	chrome("ShortcutSheet", "? on the board: every shortcut the page has, by group", {
		argTypes: { open },
		args: { open: false },
	}),
	chrome("OrganizeDialog", "Organize on the board: by type or by proximity with an island distance; before and after at the same scale; Apply names how many blocks move", {
		argTypes: { open, mode: sel("type", "proximity") },
		args: { open: false, mode: "type" },
		presets: { "By type": {}, "By proximity": { mode: "proximity" } },
	}),
	chrome("ArchivedList", "the toolbar's “Archived (N)” popover: blocks archived once their projects were done, with Restore; a viewer's list has no Restore; empty", {
		argTypes: { content: sel("two", "one", "empty"), viewer: bool("Viewer (no Restore)") },
		args: { content: "two", viewer: false },
		presets: { Two: {}, Viewer: { content: "one", viewer: true }, Empty: { content: "empty" } },
		surface,
	}),
	chrome("SelectionBar", "a selection on a board: Pin, Prototype, Create spec and the one primary, Start work; Unpin; a More menu; Group; disabled; docked; compact", {
		argTypes: { count: num(1, 4), pin: bool("Pin"), pinned: bool("All pinned (Unpin)"), prototype: bool("Prototype"), start: bool("Start work"), more: bool("More menu"), groupable: bool("Group"), disabled: bool(), docked: bool(), compact: bool() },
		args: { count: 2, pin: true, pinned: false, prototype: true, start: true, more: false, groupable: false, disabled: false, docked: false, compact: false },
		presets: {
			Default: {},
			Unpin: { count: 1, pinned: true, prototype: false },
			"With More": { count: 3, more: true, prototype: false },
			Docked: { docked: true, prototype: false },
			"Docked, compact": { docked: true, compact: true },
			"No work to start": { pin: false, prototype: false, start: false },
			Group: { count: 4, groupable: true, pin: false, prototype: false, start: false },
			Disabled: { disabled: true, pin: false, prototype: false },
		},
		surface,
	}),
	chrome("ModeSwitch", "Select V / Hand H; arrow keys switch", {
		argTypes: { mode: sel("select", "hand") },
		args: { mode: "select" },
		presets: by("mode", ["select", "hand"]),
		surface,
	}),
	chrome("ZoomControl", "− / percent (resets) / + / Fit", {
		argTypes: {},
		args: {},
		surface,
	}),
	chrome("PresenceCursor", "other people on the canvas", {
		argTypes: { name: text(), color: sel("bg-avatar-2", "bg-avatar-3", "bg-avatar-4"), darkText: bool("Dark label text") },
		args: { name: "Hannah", color: "bg-avatar-2", darkText: true },
		presets: { Hannah: {}, "Sam Ortiz": { name: "Sam Ortiz", color: "bg-avatar-3" }, Priya: { name: "Priya", color: "bg-avatar-4", darkText: false } },
		surface,
	}),
	chrome("LinkedCard", "container canvas cards: note with a local edit (editable), link, file; click to select", {
		argTypes: { cardKind: sel("n1", "l1", "f1"), edited: bool("Local edit"), selected: bool(), editable: bool() },
		args: { cardKind: "n1", edited: true, selected: false, editable: true },
		presets: { Note: {}, Link: { cardKind: "l1", edited: false }, File: { cardKind: "f1", edited: false, editable: false }, Selected: { selected: true } },
		surface,
	}),
	chrome("LocalEditsBar", "idle and syncing", {
		argTypes: { count: num(1, 9), busy: bool("Syncing") },
		args: { count: 1, busy: false },
		presets: { Idle: {}, Syncing: { count: 2, busy: true } },
		surface,
	}),
	chrome("RepoTree", "directories toggle, stars highlight, files open and extract", {
		argTypes: {},
		args: {},
	}),
	chrome("CodeLines", "click a line number, click another to make a range; existing highlights are tinted; long lines wrap", {
		argTypes: { wrap: bool("Wrap (highlighted source)"), highlighted: bool("Highlighted range") },
		args: { wrap: false, highlighted: true },
		presets: { Plain: {}, Wrapped: { wrap: true } },
	}),
	chrome("HighlightComposer", "with a line range, and with no lines selected", {
		argTypes: { lines: bool("Lines selected") },
		args: { lines: true },
		presets: { "Line range": {}, "No lines": { lines: false } },
	}),
	chrome("HighlightCard", "dir / file / lines, with and without a note; a label that opens its target; read-only", {
		argTypes: { cardKind: sel("dir", "file", "lines"), label: text(), note: text(), readonly: bool(), opens: bool("Label opens target") },
		args: { cardKind: "file", label: "users/BulkActionBar.tsx", note: "Reuse this bar", readonly: false, opens: true },
		presets: {
			File: {},
			Directory: { cardKind: "dir", label: "users/", note: "", opens: false },
			Lines: { cardKind: "lines", label: "packages/design-system/src/components/forms/Checkbox.tsx:112–148", note: "", opens: false },
			"Read-only": { cardKind: "dir", label: "src/assets/", note: "", readonly: true, opens: false },
		},
		surface: "deep",
	}),
	chrome("DropGhost", "where a block dragged out of a group would land; still over its own group", {
		argTypes: { title: text(), hint: text(), tone: sel("landing", "idle") },
		args: { title: "Open questions", hint: "Release to put it on the canvas", tone: "landing" },
		presets: { Landing: {}, Idle: { title: "support.northport.dev/t/4471", hint: "Drag it outside the group to take it out", tone: "idle" } },
		surface,
	}),
	chrome("EdgeLayer", "repository to extracted file; a connector with a label (yard-canvas connect)", {
		argTypes: { link: bool("Connector"), label: text() },
		args: { link: true, label: "depends on" },
		presets: { "Source only": { link: false }, Connector: {} },
		surface,
	}),
	chrome("Marquee", "selection rectangle", {
		argTypes: { width: num(40, 280, 10), height: num(20, 100, 10) },
		args: { width: 260, height: 84 },
		surface,
	}),
	chrome("UploadDropzone", "shown while files are dragged over the canvas", {
		argTypes: { visible: bool(), hint: text() },
		args: { visible: true, hint: "Images become image blocks, other files become attachments" },
		presets: { Shown: {}, Hidden: { visible: false } },
		surface,
	}),
];
