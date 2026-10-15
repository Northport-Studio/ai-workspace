<script lang="ts">
	import { AddMenu, Button, EdgeLayer, SpecBlock, SpecPanel, linkEdgePath, type AddTile, type CanvasEdge, type SpecLink } from "@yard/shared/ui";
	import { SKETCH } from "./ContainerGData.ts";

	type A = Record<string, any>;
	let p: A = $props();
	const kind = $derived<string>(p.kind ?? "SpecBlock");

	let note = $state("nothing yet");
	const LINKS: SpecLink[] = [
		{ id: "a", kind: "Note", title: "Bulk select in the asset library" },
		{ id: "b", kind: "Link", title: "Support thread #4471" },
		{ id: "c", kind: "Prototype", title: "Bulk select, round 2, 4 screens" },
		{ id: "d", title: "BulkBar.svelte:1-6", mono: true },
	];
	let links = $state<SpecLink[]>([]);
	let picking = $state(false);
	$effect(() => {
		links = p.panel === "default" ? LINKS : [];
		picking = !!p.picking;
	});

	const ALL_TILES: AddTile[] = [
		{ id: "note", name: "Note, upload or link", icon: "note", detail: "Anything you want to keep. Pasting onto the board does the same.", more: [{ id: "upload", label: "Upload files" }, { id: "link", label: "Link" }] },
		{ id: "repo", name: "Repository", icon: "repo", detail: "A repository of this workspace, to read or to give projects as a worktree." },
		{ id: "prototype", name: "Prototype", icon: "layers", detail: "The agent mocks a change on your own pages. You review the screens, then make a spec from them." },
		{ id: "spec", name: "Spec", icon: "file-text", detail: "A document for one piece of work. Link blocks to it, then make a project from it." },
		{ id: "stat", name: "Stat", icon: "table", detail: "Ask a question of a database. It stays on the board as a number, graph or table." },
		{ id: "monitor", name: "Monitor", icon: "activity", detail: "Draft flows, cron monitors and environments from a repository, or show one that is running.", more: [{ id: "flow", label: "Flow" }, { id: "cron", label: "Cron monitor" }, { id: "environment", label: "Environment" }] },
	];
	const tiles = $derived(ALL_TILES.slice(0, Math.max(1, Number(p.tileCount ?? 6))));

	const SPEC = { x: 300, y: 20, w: 200, h: 96 };
	const edges = $derived<CanvasEdge[]>([
		{ id: "t1", kind: "link", thin: true, ...linkEdgePath(SPEC, { x: 20, y: 10, w: 180, h: 50 }) },
		{ id: "t2", kind: "link", thin: true, ...linkEdgePath(SPEC, { x: 20, y: 90, w: 180, h: 50 }) },
		...(p.pending ? [{ id: "t3", kind: "link", thin: true, pending: true, ...linkEdgePath(SPEC, { x: 600, y: 120, w: 0, h: 0 }) } as CanvasEdge] : []),
		...(p.ordinary ? [{ id: "l1", kind: "link", label: "depends on", ...linkEdgePath({ x: 20, y: 170, w: 180, h: 40 }, { x: 300, y: 170, w: 200, h: 40 }) } as CanvasEdge] : []),
	]);
	const boxes = $derived([
		{ x: 20, y: 10, w: 180, h: 50, t: "Note" },
		{ x: 20, y: 90, w: 180, h: 50, t: "Link" },
		{ ...SPEC, t: "Spec" },
		...(p.ordinary ? [{ x: 20, y: 170, w: 180, h: 40, t: "Note" }, { x: 300, y: 170, w: 200, h: 40, t: "Note" }] : []),
	]);
</script>

{#if kind === "SpecBlock"}
	<div class="w-[340px] max-w-full">
		{#if p.block === "draft"}
			<SpecBlock title={p.title} paragraph={p.paragraph} image={p.image ? { src: SKETCH, alt: "A grid of assets with two selected" } : undefined} counts={p.counts} canEdit={!!p.canEdit} onopen={() => (note = "open the spec")} onwrite={() => (note = "write spec")} />
		{:else if p.block === "loading"}
			<SpecBlock title="" project={{ label: "Draft", tone: "neutral" }} loading onopen={() => {}} onproject={() => {}} />
		{:else if p.block === "error"}
			<SpecBlock title="" project={{ label: "Failed", tone: "danger" }} error="The project's spec cannot be opened right now." onopen={() => {}} onproject={() => {}} />
		{:else if p.block === "project"}
			<SpecBlock title={p.title} paragraph={p.paragraph} counts={p.counts} project={{ label: p.projectLabel, tone: p.tone }} onopen={() => (note = "open the spec")} onproject={() => (note = "open project")} />
		{:else}
			<SpecBlock title={p.title} paragraph={p.paragraph} counts={p.counts} />
		{/if}
	</div>
	<span class="text-small text-fg-muted">Last action: {note}</span>
{:else if kind === "EdgeLayer"}
	<div class="relative h-[230px] w-full overflow-hidden" data-spec-edges>
		<EdgeLayer {edges} />
		{#each boxes as box, i (i)}
			<span class="absolute z-[3] flex items-center rounded-panel border border-line bg-surface px-3 text-small text-fg-muted" style="left:{box.x}px;top:{box.y}px;width:{box.w}px;height:{box.h}px">{box.t}</span>
		{/each}
	</div>
{:else if kind === "SpecPanel"}
	{#if p.panel === "loading"}
		<div class="h-[160px] w-full max-w-[560px] overflow-hidden rounded-panel border border-line">
			<SpecPanel project={{ label: "Writing spec", tone: "info" }} where="Project: Folder permissions" loading links={[]} onclose={() => {}}><span></span></SpecPanel>
		</div>
	{:else if p.panel === "error"}
		<div class="h-[160px] w-full max-w-[560px] overflow-hidden rounded-panel border border-line">
			<SpecPanel project={{ label: "Failed", tone: "danger" }} where="Project: Monitors for atlas" error="The project's spec cannot be opened right now: the runner is offline." onclose={() => {}}><span></span></SpecPanel>
		</div>
	{:else if p.panel === "project"}
		<div class="h-[300px] w-full max-w-[560px] overflow-hidden rounded-panel border border-line">
			<SpecPanel project={{ label: "Working", tone: "info" }} where="Project: Export as CSV" onclose={() => {}}>
				<div class="paper-doc">
					<h1>Export as CSV</h1>
					<p>People export what they selected.</p>
				</div>
				{#snippet extra()}
					<section class="flex flex-col gap-1 rounded-panel border border-line p-3">
						<span class="text-small font-medium text-fg-muted">Plan and progress</span>
						<span class="text-small text-fg">Step 2 of 5: add the export endpoint</span>
					</section>
				{/snippet}
				{#snippet footer()}
					<div class="flex items-center justify-end gap-3">
						<p class="m-0 flex-1 text-small text-fg-muted">The agent is working.</p>
						<Button variant="secondary" onclick={() => (note = "stop")}>Stop</Button>
					</div>
				{/snippet}
			</SpecPanel>
		</div>
	{:else}
		<div class="h-[520px] w-full max-w-[560px] overflow-hidden rounded-panel border border-line">
			<SpecPanel where="On tab Context" {links} {picking} onlink={(id) => (note = `show ${id}`)} onunlink={(id) => (links = links.filter((link) => link.id !== id))} onpick={() => (picking = !picking)} onclose={() => (note = "close")}>
				<div class="paper-doc">
					<h1>Add bulk select to the asset library</h1>
					<h2>Goal</h2>
					<p>People select a batch of assets, then delete them or move them to a folder. Reuse the bulk action bar from the users table, and offer Undo after a delete.</p>
					<p><img src={SKETCH} alt="A grid of assets with two selected" class="w-full rounded-control border border-line" /></p>
					<h2>Acceptance criteria</h2>
					<ul data-type="taskList">
						<li data-checked="false"><label><input type="checkbox" disabled aria-label="Not done" /></label><div><p>Shift-click selects a range of assets</p></div></li>
						<li data-checked="true"><label><input type="checkbox" checked disabled aria-label="Done" /></label><div><p>Delete asks once and offers Undo for 10 seconds</p></div></li>
					</ul>
				</div>
				{#snippet footer()}
					<div class="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
						<p class="m-0 min-w-[200px] flex-1 text-small text-fg-muted">Makes a project with atlas as a worktree. Its agent completes this spec, then waits for you.</p>
						<Button variant="secondary" onclick={() => (note = "start work")}>Start work</Button>
						<Button variant="primary" onclick={() => (note = "write spec")}>Write spec</Button>
					</div>
				{/snippet}
			</SpecPanel>
		</div>
	{/if}
	<span class="text-small text-fg-muted">Last action: {note}</span>
{:else if kind === "AddMenu"}
	<div class="w-[400px] max-w-full rounded-panel border border-line bg-surface {p.disabled ? '' : 'shadow-overlay'}">
		<AddMenu {tiles} extras={p.extras ? [{ id: "group", label: "Frame" }, { id: "tree", label: "Tree" }] : undefined} disabled={!!p.disabled} onadd={(id) => (note = `add ${id}`)} />
	</div>
	<span class="text-small text-fg-muted">Last action: {note}</span>
{/if}
