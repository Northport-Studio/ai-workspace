<script lang="ts">
	import { DocAnswered, DocEmbed, DocQuestion, type DocEmbedData } from "@yard/shared/ui";

	let {
		kind = "DocEmbed",
		embed = "note",
		disabled = false,
		answerAge = "just now",
		canChange = true,
		tone = "info",
		inline = false,
	}: {
		kind?: string;
		embed?: string;
		disabled?: boolean;
		answerAge?: string;
		canChange?: boolean;
		tone?: string;
		inline?: boolean;
	} = $props();

	let note = $state("");
	const say = (text: string) => () => (note = text);

	const SHOT = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" fill="gray" fill-opacity="0.12"/><rect x="8" y="8" width="36" height="84" fill="gray" fill-opacity="0.3"/><rect x="52" y="8" width="100" height="14" fill="gray" fill-opacity="0.3"/>${[0, 1, 2].map((i) => `<rect x="${52 + i * 34}" y="30" width="30" height="24" fill="gray" fill-opacity="0.22"/>`).join("")}</svg>`)}`;


	// DocEmbed
	const EMBEDS: Record<string, { data: DocEmbedData; size: "card" | "full" }> = {
		note: { size: "card", data: { id: "n", kind: "note", icon: "sticky-note", label: "Note", by: "you", age: "5 d ago", title: "Interview: Sam (design lead)", text: "“I gather for a week, then I want to hand all of it to the agent at once.”" } },
		image: { size: "card", data: { id: "i", kind: "image", icon: "image", label: "Image", by: "Alex", age: "4 d ago", title: "Planes: calm side panels", src: SHOT } },
		link: { size: "card", data: { id: "l", kind: "link", icon: "link", label: "Link", by: "you", age: "5 d ago", title: "NotebookLM: tick the sources a question uses", meta: "notebooklm.google", fresh: true } },
		file: { size: "full", data: { id: "f", kind: "file", icon: "file", label: "PDF", title: "pricing-research.pdf", meta: "PDF · 2.1 MB", from: "from Files" } },
		code: { size: "full", data: { id: "c", kind: "code", icon: "code", label: "Code", title: "content.ts", meta: "src/lib/content.ts · L1–6 · atlas · main", lines: { from: 1, text: ["export function content(board: Board) {", "\treturn board.docs.map((doc) => doc.title);", "}"] } } },
		project: { size: "full", data: { id: "p", kind: "project", icon: "layers", label: "Project", title: "Hero copy", status: "Working 4/9", from: "In Projects" } },
		prototype: { size: "full", data: { id: "proto", kind: "prototype", icon: "layout-grid", label: "Prototype", title: "Board rethink", meta: "round 24, follows the latest", screens: [{ id: "a", name: "A · Page", src: SHOT, comments: 2 }, { id: "b", name: "B · Side panels", src: SHOT, comments: 0 }], note: "Used whole: 2 kept screens and their 2 comments. 1 screen not kept is left out." } },
		"linked file": { size: "full", data: { id: "t-code", kind: "code", icon: "file", label: "Linked file", tag: "Linked file", title: "docs/design/screens.md", meta: "ai-workspace · main · Workspace shell, lines 117–260" } },
		repo: { size: "full", data: { id: "t-repo", kind: "repo", icon: "book-marked", label: "Repository", tag: "Repo", title: "Northport-Studio/ai-workspace", meta: "Repository · read-only clone at main" } },
		doc: { size: "full", data: { id: "t-doc", kind: "doc", icon: "file-text", label: "Doc", tag: "Doc", title: "Design 2: Avoid and craft", meta: "Doc on this board" } },
		research: { size: "full", data: { id: "t-research", kind: "note", icon: "search", label: "Note", tag: "Research", title: "Why is sign-in slow?", meta: "Research · yesterday" } },
		gone: { size: "full", data: { id: "t-gone", kind: "missing", icon: "file-text", label: "Doc", tag: "Doc", title: "Old plan", meta: "Not on this board any more" } },
		canvas: { size: "full", data: { id: "t-canvas", kind: "canvas", icon: "layout-grid", label: "Canvas", tag: "Canvas", title: "Checkout evidence", meta: "Canvas · 6 blocks · updated 2 h ago" } },
		"canvas gone": { size: "full", data: { id: "t-canvas-gone", kind: "missing", icon: "layout-grid", label: "Canvas", tag: "Canvas", title: "Old evidence", meta: "Not available: the canvas was deleted, or you cannot open it" } },
	};
	/** A canvas embed starts as one row; Expand shows its quick view (drawn by the app; a stand-in here). */
	let canvasFolded = $state(true);
	const chosen = $derived(EMBEDS[embed] ?? EMBEDS.note!);

	const ASKED = {
		question: "Where should research live?",
		of: "2 of 2",
		options: [
			{ label: "Under the board, next to projects", hint: "screens.md does this today" },
			{ label: "Under the doc that started it", hint: "" },
			{ label: "Both: under the doc, and listed on the board", hint: "" },
		],
	};
</script>

{#if kind === "DocEmbed"}
	<div class={chosen.size === "card" ? "w-[240px]" : "w-full max-w-[720px]"}>
		{#if chosen.data.kind === "canvas"}
			{#snippet quick()}
				<div class="canvas-dots relative h-full w-full bg-canvas">
					<div class="absolute left-[12%] top-[22%] w-[34%] rounded-(--r-3) border border-line bg-(--panel) p-3 text-(length:--text-sm)/(--lh)">Where it slows</div>
					<div class="absolute left-[54%] top-[22%] w-[34%] rounded-(--r-3) border border-line bg-(--panel) p-3 text-(length:--text-sm)/(--lh)">What to try</div>
				</div>
			{/snippet}
			<DocEmbed data={chosen.data} size="full" collapsed={canvasFolded} ontoggle={(folded) => (canvasFolded = folded)} preview={canvasFolded ? undefined : quick} onopen={() => (note = `open ${chosen.data.title}`)} onfullscreen={() => (note = "full screen")} />
		{:else}
			<DocEmbed data={chosen.data} size={chosen.size} onopen={() => (note = `open ${chosen.data.title}`)} ondropscreen={(id) => (note = `don't keep ${id}`)} />
		{/if}
	</div>
{:else if kind === "DocQuestion"}
	<div class="w-full max-w-[720px]">
		<DocQuestion data={ASKED} from="Pain points" {disabled} onpick={(answer) => (note = `picked ${answer}`)} />
	</div>
{:else if kind === "DocAnswered"}
	<div class="w-full max-w-[720px]">
		<p class="m-0 border-l-[3px] border-accent-text pl-3.5 text-(length:--text-md)/(--lh) text-fg">Files move into the doc as linked blocks.<DocAnswered age={answerAge} onchange={canChange ? say("change the pick") : undefined} /></p>
	</div>
{/if}
{#if note}<p class="m-0 mt-2 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-catalog-event>last: {note}</p>{/if}
