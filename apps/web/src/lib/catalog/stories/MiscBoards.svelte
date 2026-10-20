<script lang="ts">
	import {
		Composer,
		DocAnswered,
		DocEmbed,
		DocQuestion,
		FiledCard,
		FilingRulesDialog,
		LinkedWorkBand,
		MoveToPopover,
		RepoSelect,
		StartWorkButton,
		UploadsTable,
		WorkDockHead,
		type ComposerAttachment,
		type ComposerChip,
		type ComposerPrefs,
		type GoalAlwaysAskItem,
		type GoalAutonomyValue,
		type DocEmbedData,
		type RepoChoice,
		type UploadRow,
		type WorkMode,
	} from "@yard/shared/ui";

	let {
		kind = "Composer",
		open = false,
		mode = "work",
		value = "Build the new navigation: one sidebar with a splitter, no Work or Boards headers.",
		specFirst = true,
		offline = false,
		attachments = true,
		chips = true,
		embed = "note",
		disabled = false,
		answerAge = "just now",
		canChange = true,
		outside = true,
		draft = false,
		label = "Start work",
		tone = "info",
		moved = false,
		repoOn = true,
	}: {
		kind?: string;
		open?: boolean;
		mode?: string;
		value?: string;
		specFirst?: boolean;
		offline?: boolean;
		attachments?: boolean;
		chips?: boolean;
		embed?: string;
		disabled?: boolean;
		answerAge?: string;
		canChange?: boolean;
		outside?: boolean;
		draft?: boolean;
		label?: string;
		tone?: string;
		moved?: boolean;
		repoOn?: boolean;
	} = $props();

	let note = $state("");
	const say = (text: string) => () => (note = text);
	const noop = () => {};

	const SHOT = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" fill="gray" fill-opacity="0.12"/><rect x="8" y="8" width="36" height="84" fill="gray" fill-opacity="0.3"/><rect x="52" y="8" width="100" height="14" fill="gray" fill-opacity="0.3"/>${[0, 1, 2].map((i) => `<rect x="${52 + i * 34}" y="30" width="30" height="24" fill="gray" fill-opacity="0.22"/>`).join("")}</svg>`)}`;

	// Composer
	const CHIPS: ComposerChip[] = [
		{ id: "repo:web", label: "ai-workspace", icon: "branch", kind: "repo", branch: { label: "new from main", open: false } },
		{ id: "file:screens", label: "screens.md", icon: "paperclip" },
	];
	const ATTACHED: ComposerAttachment[] = [
		{ id: "a", name: "interview-sam.m4a", progress: 0.64 },
		{ id: "b", name: "competitor-board.png", thumb: SHOT },
		{ id: "c", name: "walkthrough.mov", error: "Too large: 212 MB, 50 MB max" },
	];
	const TARGETS = [
		{ id: "dev", label: "New project in Development" },
		{ id: "mkt", label: "New project in Marketing" },
	];
	let text = $state("");
	let pickedMode = $state<WorkMode>("work");
	let spec = $state(true);
	let prefs = $state<ComposerPrefs>({ kind: "web", directions: 2, also: ["empty"] });
	let alwaysAsk = $state<GoalAlwaysAskItem[]>([
		{ kind: "apps", label: "App and domain changes" },
		{ kind: "secrets", label: "New secrets" },
		{ kind: "delete-data", label: "Deleting data" },
		{ kind: "spend", label: "Over €100 a month", amount: 100 },
	]);
	let autonomy = $state<GoalAutonomyValue>("ask");
	$effect(() => {
		text = value;
	});
	$effect(() => {
		pickedMode = mode as WorkMode;
	});
	$effect(() => {
		spec = specFirst;
	});

	// DocEmbed
	const EMBEDS: Record<string, { data: DocEmbedData; size: "card" | "full" }> = {
		note: { size: "card", data: { id: "n", kind: "note", icon: "note", label: "Note", by: "you", age: "5 d ago", title: "Interview: Sam (design lead)", text: "“I gather for a week, then I want to hand all of it to the agent at once.”" } },
		image: { size: "card", data: { id: "i", kind: "image", icon: "image", label: "Image", by: "Alex", age: "4 d ago", title: "Planes: calm side panels", src: SHOT } },
		link: { size: "card", data: { id: "l", kind: "link", icon: "link", label: "Link", by: "you", age: "5 d ago", title: "NotebookLM: tick the sources a question uses", meta: "notebooklm.google", fresh: true } },
		file: { size: "full", data: { id: "f", kind: "file", icon: "file", label: "PDF", title: "pricing-research.pdf", meta: "PDF · 2.1 MB", from: "from Files" } },
		code: { size: "full", data: { id: "c", kind: "code", icon: "code", label: "Code", title: "content.ts", meta: "src/lib/content.ts · L1–6 · atlas · main", lines: { from: 1, text: ["export function content(board: Board) {", "\treturn board.docs.map((doc) => doc.title);", "}"] } } },
		project: { size: "full", data: { id: "p", kind: "project", icon: "layers", label: "Project", title: "Hero copy", status: "Working 4/9", from: "In Projects" } },
		prototype: { size: "full", data: { id: "proto", kind: "prototype", icon: "grid", label: "Prototype", title: "Board rethink", meta: "round 24, follows the latest", screens: [{ id: "a", name: "A · Page", src: SHOT, comments: 2 }, { id: "b", name: "B · Side panels", src: SHOT, comments: 0 }], note: "Used whole: 2 kept screens and their 2 comments. 1 screen not kept is left out." } },
		"linked file": { size: "full", data: { id: "t-code", kind: "code", icon: "file", label: "Linked file", tag: "Linked file", title: "docs/design/screens.md", meta: "ai-workspace · main · Workspace shell, lines 117–260" } },
		repo: { size: "full", data: { id: "t-repo", kind: "repo", icon: "repo", label: "Repository", tag: "Repo", title: "Northport-Studio/ai-workspace", meta: "Repository · read-only clone at main" } },
		doc: { size: "full", data: { id: "t-doc", kind: "doc", icon: "file-text", label: "Doc", tag: "Doc", title: "Design 2: Avoid and craft", meta: "Doc on this board" } },
		research: { size: "full", data: { id: "t-research", kind: "note", icon: "search", label: "Note", tag: "Research", title: "Why is sign-in slow?", meta: "Research · yesterday" } },
		gone: { size: "full", data: { id: "t-gone", kind: "missing", icon: "file-text", label: "Doc", tag: "Doc", title: "Old plan", meta: "Not on this board any more" } },
		canvas: { size: "full", data: { id: "t-canvas", kind: "canvas", icon: "grid", label: "Canvas", tag: "Canvas", title: "Checkout evidence", meta: "Canvas · 6 blocks · updated 2 h ago" } },
		"canvas gone": { size: "full", data: { id: "t-canvas-gone", kind: "missing", icon: "grid", label: "Canvas", tag: "Canvas", title: "Old evidence", meta: "Not available: the canvas was deleted, or you cannot open it" } },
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

	// UploadsTable
	const ROWS: UploadRow[] = $derived([
		{ id: "u1", name: "interview-sam.m4a", kind: "M4A", icon: "file", detail: "M4A · 18 MB · transcribed", cameFrom: "Composer, asking on Launch", usedIn: "Chat · Questions", moved: null },
		{ id: "u2", name: "competitor-board.png", kind: "PNG", icon: "image", thumb: SHOT, detail: "PNG · 1.4 MB", cameFrom: "Composer, asking on Launch", usedIn: "Not used yet", moved: null },
		{ id: "u3", name: "pricing-tiers.csv", kind: "CSV", icon: "file", detail: "CSV · 12 KB", cameFrom: "Dropped on the side", usedIn: "Doc · Pricing", moved: moved ? "In Files" : null },
	]);
	let selected = $state.raw<ReadonlySet<string>>(new Set(["u1"]));
	const toggle = (id: string) => {
		const next = new Set(selected);
		if (!next.delete(id)) next.add(id);
		selected = next;
	};

	// Overlays: opened from the controls' action, closed by their own dismiss
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
	let anchor = $state<HTMLElement | null>(null);

	let repoChoices = $state<RepoChoice[]>([]);
	$effect(() => {
		repoChoices = [
			{ id: "ai-workspace", name: "Northport-Studio/ai-workspace", branch: "main", on: repoOn, reason: "mentioned 3 times" },
			{ id: "design-system", name: "Northport-Studio/design-system", branch: "main", on: true, reason: "dragged on from Files" },
			{ id: "billing", name: "Northport-Studio/billing", branch: "release/2", on: false },
		];
	});
</script>

{#if kind === "Composer"}
	<div class="w-full max-w-[760px] rounded-panel shadow-overlay">
		<Composer
			variant="work"
			value={text}
			placeholder="What do you want to work on?"
			attachments={attachments ? ATTACHED : []}
			oninput={(v) => (text = v)}
			onsend={say(`started: ${pickedMode}`)}
			onattach={noop}
			onremoveattachment={(id) => (note = `removed ${id}`)}
			chips={chips ? CHIPS : []}
			onremovechip={(id) => (note = `left out ${id}`)}
			onaddchip={noop}
			addChipLabel="Drag in docs, files, prototypes, projects, research"
			modelLabel="Opus 5.5"
			onpickmodel={noop}
			dictation={{ listening: false, supported: true, ontoggle: noop }}
			commands={[{ name: "spec", summary: "Work, with a spec written first" }]}
			modes={pickedMode === "refine" ? ["ask", "work", "prototype", "investigate", "refine"] : pickedMode === "goal" ? ["ask", "work", "goal", "prototype", "investigate"] : undefined}
			roundChip={pickedMode === "refine" ? "Round 24 · 6 comments" : undefined}
			{offline}
			mode={pickedMode}
			onmode={(m) => (pickedMode = m)}
			specFirst={spec}
			onspecfirst={(on) => (spec = on)}
			target={{ value: "dev", options: TARGETS, onchange: (id) => (note = `target ${id}`) }}
			{alwaysAsk}
			onalwaysask={(items) => (alwaysAsk = items)}
			{autonomy}
			onautonomy={(value) => (autonomy = value)}
			specify={{ open: pickedMode === "prototype", prefs, summary: "Left as it is, it would make a web app, in the product's styles, two directions, with empty states, from Launch.", ontoggle: noop, onchange: (p) => (prefs = p) }}
		/>
	</div>
{:else if kind === "WorkDockHead"}
	<div class="w-full max-w-[760px] rounded-panel border border-line-strong bg-surface">
		<WorkDockHead onminimise={noop} onclose={noop} ongrip={noop} outside={outside ? { title: "Rethinking the board", onadd: say("add this doc"), ondismiss: say("dismiss") } : null} />
	</div>
{:else if kind === "StartWorkButton"}
	<StartWorkButton label={draft ? "Start work · draft" : label} {draft} onclick={say("open the composer")} />
{:else if kind === "DocEmbed"}
	<div class={chosen.size === "card" ? "w-[240px]" : "w-full max-w-[720px]"}>
		{#if chosen.data.kind === "canvas"}
			{#snippet quick()}
				<div class="canvas-dots relative h-full w-full bg-canvas">
					<div class="absolute left-[12%] top-[22%] w-[34%] rounded-panel border border-line bg-surface p-3 text-small">Where it slows</div>
					<div class="absolute left-[54%] top-[22%] w-[34%] rounded-panel border border-line bg-surface p-3 text-small">What to try</div>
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
		<p class="m-0 border-l-[3px] border-accent-text pl-3.5 text-body text-fg">Files move into the doc as linked blocks.<DocAnswered age={answerAge} onchange={canChange ? say("change the pick") : undefined} /></p>
	</div>
{:else if kind === "UploadsTable"}
	<div class="w-full max-w-[860px] bg-bg">
		<UploadsTable days={[{ day: "Today", rows: ROWS }]} {selected} ontoggle={toggle} onmove={(id, el) => ((anchor = el), (note = `move ${id}`), (shown = true))} ondelete={(id) => (note = `delete ${id}`)} />
	</div>
	{#if shown && anchor}
		<MoveToPopover {anchor} title="Move 1 file to" query="" onquery={noop} suggested={[{ id: "r", icon: "folder", label: "Research › interviews", note: "where the other 5 are" }]} folders={[{ id: "images", icon: "image", label: "Images", note: "14" }]} docs={[]} onpick={(id) => ((note = `moved to ${id}`), (shown = false))} naming={false} folderName="" onnaming={noop} onfoldername={noop} onmakefolder={noop} onclose={() => (shown = false)} />
	{/if}
{:else if kind === "MoveToPopover"}
	<button bind:this={anchor} type="button" class="h-9 rounded-control border border-line-strong bg-surface px-3 text-small text-fg" onclick={() => (shown = !shown)}>Move to…</button>
	{#if shown && anchor}
		<MoveToPopover {anchor} title="Move 2 files to" query="" onquery={noop} suggested={[{ id: "r", icon: "folder", label: "Research › interviews", note: "where the other 5 are" }, { id: "i", icon: "image", label: "Images", note: "for the picture" }]} folders={[{ id: "images", icon: "image", label: "Images", note: "14" }, { id: "research", icon: "folder", label: "Research", note: "3 folders" }]} docs={[]} onpick={(id) => ((note = `moved to ${id}`), (shown = false))} naming={false} folderName="" onnaming={noop} onfoldername={noop} onmakefolder={noop} onclose={() => (shown = false)} />
	{/if}
{:else if kind === "FiledCard"}
	<div class="w-[380px]">
		<FiledCard rules={["Research: one folder per topic, the write-up named after it", "Pictures for a write-up go in its folder, under screenshots/", "Lowercase names with dashes, nothing loose at the top"]} items={[{ id: "md", title: "editors-compared.md", folder: "Research/editors-compared" }, { id: "s1", title: "notion.png", folder: "Research/editors-compared/screenshots" }]} doc="Launch" onrules={say("edit rules")} onopen={(id) => (note = `open ${id}`)} onlink={(ids) => (note = `link ${ids.join(", ")}`)} />
	</div>
{:else if kind === "FilingRulesDialog"}
	<button type="button" class="h-9 rounded-control border border-line-strong bg-surface px-3 text-small text-fg" onclick={() => (shown = true)}>Edit rules</button>
	{#if shown}
		<FilingRulesDialog rules={"- Research: one folder per topic.\n- Lowercase names with dashes."} defaults={"- Research: one folder per topic."} board="Development" onsave={() => ((shown = false), (note = "rules saved"))} onclose={() => (shown = false)} />
	{/if}
{:else if kind === "RepoSelect"}
	<div class="flex h-[340px] w-[380px] items-start justify-end">
		{#key shown}
			<RepoSelect repos={repoChoices} open={shown} ontoggle={(id, on) => ((repoChoices = repoChoices.map((repo) => (repo.id === id ? { ...repo, on } : repo))), (note = `${id} ${on ? "on" : "off"}`))} onconnect={say("connect a repository")} />
		{/key}
	</div>
{:else}
	<div class="w-full max-w-[760px]">
		<LinkedWorkBand
			items={[
				{ id: "c1", title: "Docs gather: sidebar groups", state: "Working", tone: "info", progress: 0.5, step: "step 3 of 6", onopen: say("open c1") },
				{ id: "c2", title: "Files beside the sidebar", state: "Needs you", tone: tone === "info" ? "warn" : (tone as "warn"), progress: null, onopen: say("open c2") },
			]}
		/>
	</div>
{/if}
{#if note}<p class="m-0 mt-2 font-mono text-small text-fg-muted" data-catalog-event>last: {note}</p>{/if}
