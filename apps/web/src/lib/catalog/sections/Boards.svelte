<script lang="ts">
	import {
		Composer,
		DocAnswered,
		DocEmbed,
		DocQuestion,
		FiledCard,
		FilingRulesDialog,
		MoveToPopover,
		UploadsTable,
		StartWorkButton,
		WorkDockHead,
		LinkedWorkBand,
		RepoSelect,
		type RepoChoice,
		type ComposerAttachment,
		type ComposerChip,
		type ComposerPrefs,
		type WorkMode,
		type DocEmbedData,
		type UploadRow,
	} from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	let note = $state("nothing yet");
	const noop = () => {};

	// ── Doc header ──
	let repoChoices = $state<RepoChoice[]>([
		{ id: "ai-workspace", name: "Northport-Studio/ai-workspace", branch: "main", on: true, reason: "mentioned 3 times" },
		{ id: "design-system", name: "Northport-Studio/design-system", branch: "main", on: true, reason: "dragged on from Files" },
		{ id: "billing", name: "Northport-Studio/billing", branch: "release/2", on: false },
	]);

	const SHOT = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" fill="gray" fill-opacity="0.12"/><rect x="8" y="8" width="36" height="84" fill="gray" fill-opacity="0.3"/><rect x="52" y="8" width="100" height="14" fill="gray" fill-opacity="0.3"/>${[0, 1, 2].map((i) => `<rect x="${52 + i * 34}" y="30" width="30" height="24" fill="gray" fill-opacity="0.22"/>`).join("")}</svg>`)}`;

	const toggle = (set: ReadonlySet<string>, id: string) => {
		const next = new Set(set);
		if (!next.delete(id)) next.add(id);
		return next;
	};

	// ── The work composer on a doc ──
	const CHIPS: ComposerChip[] = [
		{ id: "repo:web", label: "ai-workspace", icon: "branch", kind: "repo", branch: { label: "new from main", open: false } },
		{ id: "file:screens", label: "screens.md", icon: "paperclip" },
	];
	const ATTACHED: ComposerAttachment[] = [
		{ id: "a", name: "interview-sam.m4a", progress: 0.64 },
		{ id: "b", name: "competitor-board.png", thumb: SHOT },
		{ id: "c", name: "walkthrough.mov", error: "Too large: 212 MB, 50 MB max" },
	];
	let text = $state("Build the new navigation: one sidebar with a splitter, no Work or Boards headers.");
	let mode = $state<WorkMode>("work");
	let specFirst = $state(true);
	let outside = $state(true);
	let prefs = $state<ComposerPrefs>({ kind: "web", directions: 2, also: ["empty"] });
	const TARGETS = [
		{ id: "dev", label: "New project in Development" },
		{ id: "mkt", label: "New project in Marketing" },
	];

	// ── Embeds ──
	const EMBEDS: { data: DocEmbedData; size: "card" | "full" }[] = [
		{ size: "card", data: { id: "n", kind: "note", icon: "note", label: "Note", by: "you", age: "5 d ago", title: "Interview: Sam (design lead)", text: "“I gather for a week, then I want to hand all of it to the agent at once.”" } },
		{ size: "card", data: { id: "i", kind: "image", icon: "image", label: "Image", by: "Alex", age: "4 d ago", title: "Planes: calm side panels", src: SHOT } },
		{ size: "card", data: { id: "l", kind: "link", icon: "link", label: "Link", by: "you", age: "5 d ago", title: "NotebookLM: tick the sources a question uses", meta: "notebooklm.google", fresh: true } },
		{ size: "full", data: { id: "f", kind: "file", icon: "file", label: "PDF", title: "pricing-research.pdf", meta: "PDF · 2.1 MB", from: "from Files" } },
		{ size: "full", data: { id: "c", kind: "code", icon: "code", label: "Code", title: "content.ts", meta: "src/lib/content.ts · L1–6 · atlas · main", lines: { from: 1, text: ["export function content(board: Board) {", "\treturn board.docs.map((doc) => doc.title);", "}"] } } },
		{ size: "full", data: { id: "p", kind: "project", icon: "layers", label: "Project", title: "Hero copy", status: "Working 4/9", from: "In Projects" } },
		{ size: "full", data: { id: "proto", kind: "prototype", icon: "grid", label: "Prototype", title: "Board rethink", meta: "round 24, follows the latest", screens: [{ id: "a", name: "A · Page", src: SHOT, comments: 2 }, { id: "b", name: "B · Side panels", src: SHOT, comments: 0 }], note: "Used whole: 2 kept screens and their 2 comments. 1 screen not kept is left out." } },
		{ size: "full", data: { id: "t-code", kind: "code", icon: "file", label: "Linked file", tag: "Linked file", title: "docs/design/screens.md", meta: "ai-workspace · main · Workspace shell, lines 117–260" } },
		{ size: "full", data: { id: "t-repo", kind: "repo", icon: "repo", label: "Repository", tag: "Repo", title: "Northport-Studio/ai-workspace", meta: "Repository · read-only clone at main" } },
		{ size: "full", data: { id: "t-doc", kind: "doc", icon: "file-text", label: "Doc", tag: "Doc", title: "Design 2: Avoid and craft", meta: "Doc on this board" } },
		{ size: "full", data: { id: "t-proto", kind: "prototype", icon: "grid", label: "Prototype", tag: "Prototype", thumb: SHOT, title: "Unified sidebar", meta: "Prototype · round 3 · 2 screens", screens: [{ id: "a", name: "A · Page", src: SHOT, comments: 2 }, { id: "b", name: "B · Side panels", src: SHOT, comments: 0 }], note: "Used whole: 2 kept screens and their 2 comments." } },
		{ size: "full", data: { id: "t-project", kind: "project", icon: "layers", label: "Project", tag: "Project", title: "Fix sign-in latency", meta: "Project · needs input · 4 of 6 steps" } },
		{ size: "full", data: { id: "t-research", kind: "note", icon: "search", label: "Note", tag: "Research", title: "Why is sign-in slow?", meta: "Research · yesterday" } },
		{ size: "full", data: { id: "t-gone", kind: "missing", icon: "file-text", label: "Doc", tag: "Doc", title: "Old plan", meta: "Not on this board any more" } },
	];

	// ── Questions in a doc ──
	const ASKED = {
		question: "Where should research live?",
		of: "2 of 2",
		options: [
			{ label: "Under the board, next to projects", hint: "screens.md does this today" },
			{ label: "Under the doc that started it", hint: "" },
			{ label: "Both: under the doc, and listed on the board", hint: "" },
		],
	};

	// ── Uploads ──
	const ROWS: UploadRow[] = [
		{ id: "u1", name: "interview-sam.m4a", kind: "M4A", icon: "file", detail: "M4A · 18 MB · transcribed", cameFrom: "Composer, asking on Launch", usedIn: "Chat · Questions", moved: null },
		{ id: "u2", name: "competitor-board.png", kind: "PNG", icon: "image", thumb: SHOT, detail: "PNG · 1.4 MB", cameFrom: "Composer, asking on Launch", usedIn: "Not used yet", moved: null },
		{ id: "u3", name: "pricing-tiers.csv", kind: "CSV", icon: "file", detail: "CSV · 12 KB", cameFrom: "Dropped on the side", usedIn: "Doc · Pricing", moved: "In Files" },
	];
	let selected = $state.raw<ReadonlySet<string>>(new Set(["u1"]));
	let moveAnchor = $state<HTMLElement | null>(null);
	let repoListOpen = $state(false);
	let rulesOpen = $state(false);
</script>













<p class="m-0 text-small text-fg-muted">Last action: {note}</p>
