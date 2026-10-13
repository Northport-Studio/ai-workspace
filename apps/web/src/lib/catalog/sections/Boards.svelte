<script lang="ts">
	import {
		BoardNav,
		DocComposer,
		DocEmbed,
		FiledCard,
		FilingRulesDialog,
		MoveToPopover,
		UploadsTable,
		WriteSpecDialog,
		type BoardNavDoc,
		type BoardNavGroup,
		type DocComposerAttachment,
		type DocComposerContextItem,
		type DocComposerMode,
		type DocComposerPrefs,
		type DocEmbedData,
		type SpecSource,
		type UploadRow,
	} from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	let note = $state("nothing yet");
	const noop = () => {};

	const SHOT = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" fill="gray" fill-opacity="0.12"/><rect x="8" y="8" width="36" height="84" fill="gray" fill-opacity="0.3"/><rect x="52" y="8" width="100" height="14" fill="gray" fill-opacity="0.3"/>${[0, 1, 2].map((i) => `<rect x="${52 + i * 34}" y="30" width="30" height="24" fill="gray" fill-opacity="0.22"/>`).join("")}</svg>`)}`;

	// ── Side nav ──
	let navQuery = $state("");
	let ticked = $state.raw<ReadonlySet<string>>(new Set(["hero"]));
	let folded = $state.raw<ReadonlySet<string>>(new Set(["notes", "links"]));
	const docs = $derived<BoardNavDoc[]>([
		{ id: "untitled", title: "Untitled", untitled: true, naming: true, open: true },
		{ id: "launch", title: "Launch", ticked: ticked.has("launch"), chats: [{ id: "q", label: "Questions", state: "now", current: true }, { id: "h", label: "Hero copy", state: "working 3/7", working: true }], expanded: true },
		{ id: "pricing", title: "Pricing", ticked: ticked.has("pricing"), chats: [{ id: "t", label: "Tier names", state: "yesterday" }] },
	]);
	const groups = $derived<BoardNavGroup[]>([
		{ id: "images", label: "Images", icon: "image", count: 2, folded: folded.has("images"), files: [{ id: "hero", title: "hero.png", icon: "image", thumb: SHOT, ticked: ticked.has("hero") }, { id: "today", title: "board-today.png", icon: "image", thumb: SHOT, open: true }] },
		{ id: "files", label: "Files", icon: "file", count: 2, folded: folded.has("files"), files: [{ id: "pdf", title: "pricing-research.pdf", icon: "file", meta: "2.1 MB" }, { id: "csv", title: "pricing-tiers.csv", icon: "file", fresh: true }] },
		{ id: "notes", label: "Notes", icon: "note", count: 9, folded: folded.has("notes"), files: [] },
		{ id: "research", label: "Research", icon: "folder", count: 3, folded: folded.has("research"), files: [{ id: "f1", title: "editors-compared", icon: "folder", folder: { count: 3 }, fresh: true }, { id: "md", title: "editors-compared.md", icon: "note", depth: 1, fresh: true }] },
		{ id: "links", label: "Links", icon: "link", count: 7, folded: folded.has("links"), files: [] },
	]);
	const toggle = (set: ReadonlySet<string>, id: string) => {
		const next = new Set(set);
		if (!next.delete(id)) next.add(id);
		return next;
	};

	// ── Composer ──
	const CONTEXT: DocComposerContextItem[] = [
		{ id: "doc:launch", icon: "file-text", title: "Launch", note: "this doc · 6 sections" },
		{ id: "block:i", icon: "file", title: "interviews-sept.docx", note: "placed in it" },
		{ id: "block:p", icon: "grid", title: "Board rethink · 4 kept screens", note: "placed in it" },
	];
	const ATTACHED: DocComposerAttachment[] = [
		{ id: "a", name: "interview-sam.m4a", kind: "M4A", detail: "Uploading 64%", state: "uploading", progress: 0.64 },
		{ id: "b", name: "competitor-board.png", kind: "PNG", thumb: SHOT, detail: "PNG · 1.4 MB", state: "ready" },
		{ id: "c", name: "walkthrough.mov", kind: "MOV", detail: "Too large: 212 MB, 50 MB max", state: "too-large" },
	];
	let text = $state("Make the hero match the new copy in hero-copy-v3.");
	let mode = $state<DocComposerMode>("work");
	let contextOpen = $state(false);
	let attachOpen = $state(false);
	let prefs = $state<DocComposerPrefs>({ kind: "web", directions: 2, also: ["empty"] });

	// ── Embeds ──
	const EMBEDS: { data: DocEmbedData; size: "card" | "full" }[] = [
		{ size: "card", data: { id: "n", kind: "note", icon: "note", label: "Note", by: "you", age: "5 d ago", title: "Interview: Sam (design lead)", text: "“I gather for a week, then I want to hand all of it to the agent at once.”" } },
		{ size: "card", data: { id: "i", kind: "image", icon: "image", label: "Image", by: "Alex", age: "4 d ago", title: "Planes: calm side panels", src: SHOT } },
		{ size: "card", data: { id: "l", kind: "link", icon: "link", label: "Link", by: "you", age: "5 d ago", title: "NotebookLM: tick the sources a question uses", meta: "notebooklm.google", fresh: true } },
		{ size: "full", data: { id: "f", kind: "file", icon: "file", label: "PDF", title: "pricing-research.pdf", meta: "PDF · 2.1 MB", from: "from Files" } },
		{ size: "full", data: { id: "c", kind: "code", icon: "code", label: "Code", title: "content.ts", meta: "src/lib/content.ts · L1–6 · atlas · main", lines: { from: 1, text: ["export function content(board: Board) {", "\treturn board.docs.map((doc) => doc.title);", "}"] } } },
		{ size: "full", data: { id: "p", kind: "project", icon: "layers", label: "Project", title: "Hero copy", status: "Working 4/9", from: "In Projects" } },
		{ size: "full", data: { id: "proto", kind: "prototype", icon: "grid", label: "Prototype", title: "Board rethink", meta: "round 24, follows the latest", screens: [{ id: "a", name: "A · Page", src: SHOT, comments: 2 }, { id: "b", name: "B · Side panels", src: SHOT, comments: 0 }], note: "Used whole: 2 kept screens and their 2 comments. 1 screen not kept is left out." } },
	];

	// ── Uploads ──
	const ROWS: UploadRow[] = [
		{ id: "u1", name: "interview-sam.m4a", kind: "M4A", icon: "file", detail: "M4A · 18 MB · transcribed", cameFrom: "Composer, asking on Launch", usedIn: "Chat · Questions", moved: null },
		{ id: "u2", name: "competitor-board.png", kind: "PNG", icon: "image", thumb: SHOT, detail: "PNG · 1.4 MB", cameFrom: "Composer, asking on Launch", usedIn: "Not used yet", moved: null },
		{ id: "u3", name: "pricing-tiers.csv", kind: "CSV", icon: "file", detail: "CSV · 12 KB", cameFrom: "Dropped on the side", usedIn: "Doc · Pricing", moved: "In Files" },
	];
	let selected = $state.raw<ReadonlySet<string>>(new Set(["u1"]));
	let moveAnchor = $state<HTMLElement | null>(null);
	let rulesOpen = $state(false);
	let specOpen = $state(false);
	const SOURCES: SpecSource[] = [
		{ id: "doc", icon: "file-text", title: "Launch", note: "whole doc · 6 sections", on: true },
		{ id: "proto", icon: "grid", title: "Hero concepts · round 112", note: "3 of 4 screens", on: true, expanded: true, screens: [{ id: "a", name: "A · Calm hero", thumb: SHOT, note: "2 comments", on: true }, { id: "c", name: "C · Library grid", thumb: SHOT, note: "kept", on: false }] },
		{ id: "overall", icon: "comment", title: "Overall comments", note: "2 prototypes", on: true },
	];
</script>

<Demo name="BoardNav" note="a board's side nav: Docs with their chats, Files by kind (Uploads first, Research as its folders), open rows in lichen, ticked rows checked; drop or paste on its foot" surface="deep">
	{#snippet children()}
		<div class="flex h-[620px] w-[264px] flex-col bg-surface">
			<BoardNav
				workspace="useyard.app"
				board="Development"
				onback={() => (note = "back to the workspace")}
				query={navQuery}
				onquery={(v) => (navQuery = v)}
				{docs}
				onadddoc={() => (note = "new doc")}
				ondocopen={(id) => (note = `open doc ${id}`)}
				ondoctick={(id) => (ticked = toggle(ticked, id))}
				ondocexpand={(id) => (note = `chats of ${id}`)}
				onchatopen={(_d, id) => (note = `open chat ${id}`)}
				uploads={{ count: 23, fresh: 3, href: "#uploads" }}
				onuploads={(event) => (event.preventDefault(), (note = "uploads"))}
				{groups}
				onfold={(id) => (folded = toggle(folded, id))}
				onfileopen={(id) => (note = `open ${id}`)}
				onfiletick={(id) => (ticked = toggle(ticked, id))}
				onfiles={(files) => (note = `${files.length} dropped`)}
				draggable
			/>
		</div>
	{/snippet}
</Demo>

<Demo name="DocComposer" note="the composer floating over a doc: ready with context and files (one uploading, one too large), the agent and model pill, / commands, the context list open, Attach open, Prototype with Specify; while the agent answers, its queue (edit, steer, take back, clear), Steer, Queue and Stop; offline, and a phone's one row" surface="deep" column>
	{#snippet children(theme)}
		<div class="flex w-full max-w-[720px] flex-col gap-6">
			<DocComposer
				{text}
				ontext={(v) => (text = v)}
				placeholder="Ask about Launch, or tick something to ask about it"
				chip="Launch and its 2 references"
				context={CONTEXT}
				contextOpen={theme === "light" && contextOpen}
				oncontextopen={(open) => (contextOpen = open)}
				onremovecontext={(id) => (note = `left out ${id}`)}
				notRead="Not read: other docs, the rest of the board, the repository. Tick them in the side or add with @."
				attachments={ATTACHED}
				onremoveattachment={(id) => (note = `removed ${id}`)}
				onretry={noop}
				transcribed
				attachOpen={theme === "light" && attachOpen}
				onattachopen={(open) => (attachOpen = open)}
				onattach={(kind) => (note = `attach from ${kind}`)}
				search={null}
				onsearch={noop}
				onsearchquery={noop}
				onsearchpick={noop}
				modes={["ask", "work", "spec", "prototype"]}
				{mode}
				onmode={(m) => (mode = m)}
				specify={{ open: mode === "prototype", prefs, summary: "Left as it is, it would make a web app, in the product's styles, two directions, with empty states, from Launch." }}
				onspecify={noop}
				onprefs={(p) => (prefs = p)}
				canSend
				onsend={() => (note = "send")}
				onfiles={(files) => (note = `${files.length} files`)}
				modelLabel="Claude Opus, High"
				onpickmodel={() => (note = "pick the agent and model")}
				commands={[
					{ name: "model", summary: "Choose the agent and model", run: () => (note = "/model") },
					{ name: "attach", summary: "Attach files from this device", run: () => (note = "/attach") },
					{ name: "discard", summary: "Empty the message, its attachments and context", run: () => (note = "/discard") },
				]}
			/>
			<DocComposer
				text="Also check the empty state"
				ontext={noop}
				placeholder=""
				chip="Launch and its 4 references"
				context={CONTEXT}
				contextOpen={false}
				oncontextopen={noop}
				notRead=""
				attachments={[]}
				onremoveattachment={noop}
				attachOpen={false}
				onattachopen={noop}
				onattach={noop}
				search={null}
				onsearch={noop}
				onsearchquery={noop}
				onsearchpick={noop}
				modes={["ask", "work", "spec", "prototype"]}
				mode="ask"
				onmode={noop}
				canSend
				sending={{ line: "Answering in the chat · Questions" }}
				onsend={() => (note = "queue")}
				onstop={() => (note = "stop")}
				onsteer={() => (note = "steer")}
				onfiles={noop}
				modelLabel="Claude Sonnet"
				onpickmodel={noop}
				waiting={[
					{ id: "q1", text: "Then list the open questions", steerable: true, editable: true },
					{ id: "q2", text: "Sam: and who asked them", removable: false, editable: false, steerable: false },
				]}
				onremovequeued={(id) => (note = `took back ${id}`)}
				onclearqueued={() => (note = "clear the queue")}
				onsteerqueued={(id) => (note = `steer ${id}`)}
				oneditqueued={(id) => (note = `edit ${id}`)}
			/>
			<DocComposer text="Which screens does this touch?" ontext={noop} placeholder="" chip="Launch and its 4 references" context={CONTEXT} contextOpen={false} oncontextopen={noop} notRead="" attachments={[]} onremoveattachment={noop} attachOpen={false} onattachopen={noop} onattach={noop} search={null} onsearch={noop} onsearchquery={noop} onsearchpick={noop} modes={["ask", "work", "spec", "prototype"]} mode="ask" onmode={noop} canSend offline onsend={noop} onfiles={noop} />
			<div class="w-[374px]"><DocComposer text="" ontext={noop} placeholder="Ask, or start work…" chip="Nothing picked: only your message" context={[]} contextOpen={false} oncontextopen={noop} notRead="" attachments={[]} onremoveattachment={noop} attachOpen={false} onattachopen={noop} onattach={noop} search={null} onsearch={noop} onsearchquery={noop} onsearchpick={noop} modes={["ask", "work", "spec", "prototype"]} mode="ask" onmode={noop} canSend={false} onsend={noop} onfiles={noop} phone /></div>
		</div>
	{/snippet}
</Demo>

<Demo name="DocEmbed" note="a block placed in a doc: as a card of a Cards block (note, image, link filed a moment ago), and on its own (file, code excerpt, project, prototype used whole)" surface="deep" column>
	{#snippet children()}
		<div class="grid w-full max-w-[720px] grid-cols-3 gap-2">
			{#each EMBEDS.filter((e) => e.size === "card") as embed (embed.data.id)}<DocEmbed data={embed.data} size="card" onopen={() => (note = `open ${embed.data.title}`)} />{/each}
		</div>
		<div class="flex w-full max-w-[720px] flex-col gap-3">
			{#each EMBEDS.filter((e) => e.size === "full") as embed (embed.data.id)}<DocEmbed data={embed.data} size="full" onopen={() => (note = `open ${embed.data.title}`)} ondropscreen={(id) => (note = `don't keep ${id}`)} />{/each}
		</div>
	{/snippet}
</Demo>

<Demo name="UploadsTable" note="a board's Uploads by day: name and kind, where it came from and where it is used, Move to…; a moved row is dimmed and says where it went" surface="deep">
	{#snippet children(theme)}
		<div class="w-full max-w-[860px] bg-bg">
			<UploadsTable days={[{ day: "Today", rows: ROWS }]} {selected} ontoggle={(id) => (selected = toggle(selected, id))} onmove={(id, anchor) => theme === "light" && ((moveAnchor = anchor), (note = `move ${id}`))} />
		</div>
	{/snippet}
</Demo>

<Demo name="MoveToPopover" note="Move to…: where files like it already are and the kind's folder, every folder with its count, New folder…" surface="deep">
	{#snippet children(theme)}
		<button type="button" class="h-9 rounded-control border border-line-strong bg-surface px-3 text-small text-fg" onclick={(event) => theme === "light" && (moveAnchor = event.currentTarget)}>Move to…</button>
		{#if theme === "light" && moveAnchor}
			<MoveToPopover anchor={moveAnchor} title="Move 2 files to" query="" onquery={noop} suggested={[{ id: "r", icon: "folder", label: "Research › interviews", note: "where the other 5 are" }, { id: "i", icon: "image", label: "Images", note: "for the picture" }]} folders={[{ id: "images", icon: "image", label: "Images", note: "14" }, { id: "research", icon: "folder", label: "Research", note: "3 folders" }]} docs={[]} onpick={(id) => ((note = `moved to ${id}`), (moveAnchor = null))} naming={false} folderName="" onnaming={noop} onfoldername={noop} onmakefolder={noop} onclose={() => (moveAnchor = null)} />
		{/if}
	{/snippet}
</Demo>

<Demo name="FiledCard" note="under a reply that filed things: the board's rules it followed, Open the write-up, Link it in the open doc" surface="deep">
	{#snippet children()}
		<div class="w-[380px]">
			<FiledCard rules={["Research: one folder per topic, the write-up named after it", "Pictures for a write-up go in its folder, under screenshots/", "Lowercase names with dashes, nothing loose at the top"]} items={[{ id: "md", title: "editors-compared.md", folder: "Research/editors-compared" }, { id: "s1", title: "notion.png", folder: "Research/editors-compared/screenshots" }]} doc="Launch" onrules={() => (note = "edit rules")} onopen={(id) => (note = `open ${id}`)} onlink={(ids) => (note = `link ${ids.join(", ")}`)} />
		</div>
	{/snippet}
</Demo>

<Demo name="FilingRulesDialog" note="a board's filing rules, edited in a dialog" surface="deep">
	{#snippet children(theme)}
		<button type="button" class="h-9 rounded-control border border-line-strong bg-surface px-3 text-small text-fg" onclick={() => theme === "light" && (rulesOpen = true)}>Edit rules</button>
		{#if theme === "light" && rulesOpen}
			<FilingRulesDialog rules={"- Research: one folder per topic.\n- Lowercase names with dashes."} defaults={"- Research: one folder per topic."} board="Development" onsave={() => ((rulesOpen = false), (note = "rules saved"))} onclose={() => (rulesOpen = false)} />
		{/if}
	{/snippet}
</Demo>

<Demo name="WriteSpecDialog" note="Write a spec from what is picked: what it reads (a prototype comes in whole, single screens left out), the draft as it comes in, Edit spec and Create project" surface="deep">
	{#snippet children(theme)}
		<button type="button" class="h-9 rounded-control border border-line-strong bg-surface px-3 text-small text-fg" onclick={() => theme === "light" && (specOpen = true)}>Write a spec</button>
		{#if theme === "light" && specOpen}
			<WriteSpecDialog board="Development" sources={SOURCES} ontoggle={noop} ontogglescreen={noop} onexpand={noop} line="Draft · written from 3 sources, 3 screens" writing file="board-docs-and-files.md" onedit={() => (note = "edit spec")} oncreate={() => (note = "create project")} onclose={() => (specOpen = false)}>
				{#snippet draft()}<h2 class="m-0 text-h3 font-bold">A board is docs and files</h2><p class="m-0 text-body"><strong>Goal.</strong> A board opens on a document instead of a canvas.</p>{/snippet}
			</WriteSpecDialog>
		{/if}
	{/snippet}
</Demo>

<p class="m-0 text-small text-fg-muted">Last action: {note}</p>
