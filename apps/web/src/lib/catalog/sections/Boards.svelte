<script lang="ts">
	import {
		BoardFiles,
		Composer,
		DocAnswered,
		DocEmbed,
		DocQuestion,
		FiledCard,
		FilingRulesDialog,
		MoveToPopover,
		UploadsTable,
		type BoardNavFile,
		type BoardNavGroup,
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

	// ── Files ──
	let navQuery = $state("");
	let ticked = $state.raw<ReadonlySet<string>>(new Set(["hero"]));
	let folded = $state.raw<ReadonlySet<string>>(new Set(["notes", "links"]));
	const uploaded = $derived<BoardNavFile[]>([
		{ id: "board-sections", title: "board-sections.png", icon: "image", thumb: SHOT, fresh: true, ticked: ticked.has("board-sections") },
		{ id: "notes-call", title: "notes-call-oct-12.pdf", icon: "file", meta: "380 KB" },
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
	let rulesOpen = $state(false);
</script>

<Demo name="BoardFiles" note="a board's files, inside the board: a panel at the right of the doc page (Files, with filter, upload and close; a search; Uploads unfolded with its newest files and N new; the kinds folding, Research as its folders; open rows tinted, ticked rows checked; drop or paste on it) and a phone's bottom sheet with the board's name and Take a photo or pick a file" surface="deep">
	{#snippet children()}
		<div class="flex gap-6">
			<div class="flex h-[620px] w-[288px] flex-col bg-bg">
				<BoardFiles
					query={navQuery}
					onquery={(v) => (navQuery = v)}
					uploads={{ count: 23, fresh: 3, href: "#uploads", files: uploaded }}
					onuploads={(event) => (event.preventDefault(), (note = "uploads"))}
					{groups}
					onfold={(id) => (folded = toggle(folded, id))}
					onfileopen={(id) => (note = `open ${id}`)}
					onfiletick={(id) => (ticked = toggle(ticked, id))}
					onfiles={(files) => (note = `${files.length} dropped`)}
					onclose={() => (note = "closed")}
					draggable
				/>
			</div>
			<div class="flex h-[620px] w-[390px] flex-col bg-surface">
				<BoardFiles variant="sheet" board="Development" query="" onquery={noop} uploads={{ count: 23, fresh: 3, href: "#uploads", files: uploaded }} {groups} onfold={(id) => (folded = toggle(folded, id))} onfileopen={(id) => (note = `open ${id}`)} onfiletick={(id) => (ticked = toggle(ticked, id))} onfiles={(files) => (note = `${files.length} picked`)} onclose={() => (note = "closed")} />
			</div>
		</div>
	{/snippet}
</Demo>

<Demo name="Composer" note="the work variant floating over a doc (the dock): its head, the doc not in context, repository and file chips (a repository's branch), the modes, where the project goes, Create a spec first and the button that follows it; Prototype with Specify; Refine on an open round; offline" surface="deep" column>
	<div class="flex w-full max-w-[760px] flex-col gap-6">
		<div class="rounded-panel shadow-overlay">
			<Composer
				variant="work"
				value={text}
				placeholder="What do you want to work on?"
				attachments={ATTACHED}
				oninput={(v) => (text = v)}
				onsend={() => (note = `started: ${mode}`)}
				onattach={noop}
				onremoveattachment={(id) => (note = `removed ${id}`)}
				chips={CHIPS}
				onremovechip={(id) => (note = `left out ${id}`)}
				onaddchip={noop}
				addChipLabel="Drag in docs, files, prototypes, projects, research"
				modelLabel="Opus 5.5"
				onpickmodel={noop}
				dictation={{ listening: false, supported: true, ontoggle: noop }}
				commands={[{ name: "spec", summary: "Work, with a spec written first" }]}
				{mode}
				onmode={(m) => (mode = m)}
				{specFirst}
				onspecfirst={(on) => (specFirst = on)}
				target={{ value: "dev", options: TARGETS, onchange: (id) => (note = `target ${id}`) }}
				specify={{ open: mode === "prototype", prefs, summary: "Left as it is, it would make a web app, in the product's styles, two directions, with empty states, from Launch.", ontoggle: noop, onchange: (p) => (prefs = p) }}
			/>
		</div>
		<div class="rounded-panel border border-line-strong bg-surface">
			<WorkDockHead onminimise={noop} onclose={noop} ongrip={noop} outside={outside ? { title: "Rethinking the board", onadd: () => (outside = false), ondismiss: () => (outside = false) } : null} />
		</div>
		<Composer variant="work" value="" placeholder="An overall comment for the next round (optional)" attachments={[]} oninput={noop} onsend={noop} onattach={noop} onremoveattachment={noop} modes={["ask", "work", "prototype", "investigate", "refine"]} mode="refine" onmode={noop} roundChip="Round 24 · 6 comments" modelLabel="Opus 5.5" onpickmodel={noop} dictation={{ listening: false, supported: true, ontoggle: noop }} />
		<Composer variant="work" value="Which screens does this touch?" placeholder="" attachments={[]} oninput={noop} onsend={noop} onattach={noop} onremoveattachment={noop} mode="ask" onmode={noop} offline modelLabel="Opus 5.5" onpickmodel={noop} />
		<p class="m-0 text-small text-fg-muted">Last: {note}</p>
	</div>
</Demo>

<Demo name="WorkDockHead" note="the floating work composer's head: grip, Start work · stays here while you look around, minimise and close; with the page's doc not in context: Add this doc and dismiss" surface="deep" column>
	<div class="w-full max-w-[760px] rounded-panel border border-line-strong bg-surface"><WorkDockHead onminimise={noop} onclose={noop} ongrip={noop} outside={{ title: "Rethinking the board", onadd: noop, ondismiss: noop }} /></div>
	<div class="w-full max-w-[760px] rounded-panel border border-line-strong bg-surface"><WorkDockHead onminimise={noop} onclose={noop} /></div>
</Demo>

<Demo name="StartWorkButton" note="floats at the bottom of a doc or a prototype and opens the work composer (⌘J); with a draft kept in it" surface="deep">
	<StartWorkButton onclick={noop} />
	<StartWorkButton label="Start work · draft" draft onclick={noop} />
</Demo>

<Demo name="DocEmbed" note="a block placed in a doc: as a card of a Cards block (note, image, link filed a moment ago), and on its own (file, code excerpt, project, prototype used whole); typed cards with their tag (Linked file, Repo, Doc, Prototype with its thumbnail, Project, Research, a doc that is gone)" surface="deep" column>
	{#snippet children()}
		<div class="grid w-full max-w-[720px] grid-cols-3 gap-2">
			{#each EMBEDS.filter((e) => e.size === "card") as embed (embed.data.id)}<DocEmbed data={embed.data} size="card" onopen={() => (note = `open ${embed.data.title}`)} />{/each}
		</div>
		<div class="flex w-full max-w-[720px] flex-col gap-3">
			{#each EMBEDS.filter((e) => e.size === "full") as embed (embed.data.id)}<DocEmbed data={embed.data} size="full" onopen={() => (note = `open ${embed.data.title}`)} ondropscreen={(id) => (note = `don't keep ${id}`)} />{/each}
		</div>
	{/snippet}
</Demo>

<Demo name="DocQuestion" note="a question the agent asked in a doc, in the section it is about: from which chat, N of M, the options with a hint, Something else… (opens a field, Enter answers); read-only" surface="deep" column>
	{#snippet children()}
		<div class="flex w-full max-w-[720px] flex-col gap-3">
			<DocQuestion data={ASKED} from="Pain points" onpick={(answer) => (note = `picked ${answer}`)} />
			<DocQuestion data={{ ...ASKED, of: "" }} from="Pain points" disabled onpick={noop} />
		</div>
	{/snippet}
</Demo>

<Demo name="DocAnswered" note="under a pick written into a doc in place of the agent's question: when, and Change to ask again; read-only without Change" surface="deep" column>
	{#snippet children()}
		<div class="flex w-full max-w-[720px] flex-col gap-3">
			<p class="m-0 border-l-[3px] border-accent-text pl-3.5 text-body text-fg">Files move into the doc as linked blocks.<DocAnswered age="just now" onchange={() => (note = "change the pick")} /></p>
			<p class="m-0 border-l-[3px] border-accent-text pl-3.5 text-body text-fg">Under the board, next to projects.<DocAnswered age="yesterday" /></p>
		</div>
	{/snippet}
</Demo>

<Demo name="UploadsTable" note="a board's Uploads by day: name and kind, where it came from and where it is used, Move to… and Delete; a moved row is dimmed and says where it went" surface="deep">
	{#snippet children(theme)}
		<div class="w-full max-w-[860px] bg-bg">
			<UploadsTable days={[{ day: "Today", rows: ROWS }]} {selected} ontoggle={(id) => (selected = toggle(selected, id))} onmove={(id, anchor) => theme === "light" && ((moveAnchor = anchor), (note = `move ${id}`))} ondelete={(id) => (note = `delete ${id}`)} />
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

<Demo name="RepoSelect" note="a doc's repositories in its header: the ones it references (on unless turned off, with why), the workspace's others, and Connect another repository…; last: {note}" surface="deep">
	{#snippet children(theme)}
		<div class="flex h-[340px] w-[380px] items-start justify-end">
			<RepoSelect repos={repoChoices} open={theme === "light"} ontoggle={(id, on) => ((repoChoices = repoChoices.map((repo) => (repo.id === id ? { ...repo, on } : repo))), (note = `${id} ${on ? "on" : "off"}`))} onconnect={() => (note = "connect a repository")} />
		</div>
	{/snippet}
</Demo>

<Demo name="LinkedWorkBand" note="the band under a doc's header: the projects started from it, the active ones first" surface="deep" column>
	<div class="w-full max-w-[760px]">
		<LinkedWorkBand
			items={[
				{ id: "c1", title: "Docs gather: sidebar groups", state: "Working", tone: "info", progress: 0.5, step: "step 3 of 6", onopen: () => (note = "open c1") },
				{ id: "c2", title: "Files beside the sidebar", state: "Needs you", tone: "warn", progress: null, onopen: () => (note = "open c2") },
			]}
		/>
	</div>
</Demo>

<p class="m-0 text-small text-fg-muted">Last action: {note}</p>
