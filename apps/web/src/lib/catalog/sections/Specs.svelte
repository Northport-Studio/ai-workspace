<script lang="ts">
	import { AddMenu, Button, EdgeLayer, SpecBlock, SpecPanel, linkEdgePath, type AddTile, type CanvasEdge, type SpecLink } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	let note = $state("nothing yet");

	/** A stand-in for a sketch pasted into a spec: a grid of tiles, two of them selected. */
	const SKETCH = `data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 110"><rect width="320" height="110" fill="gray" fill-opacity="0.08"/>${[0, 1, 2, 3]
			.flatMap((col) => [0, 1].map((row) => `<rect x="${16 + col * 74}" y="${12 + row * 46}" width="62" height="36" rx="3" fill="gray" fill-opacity="${(col + row) % 3 === 1 ? 0.45 : 0.18}" stroke="${(col + row) % 3 === 1 ? "black" : "none"}" stroke-opacity="0.7" stroke-width="2"/>`))
			.join("")}</svg>`,
	)}`;

	const LINKS: SpecLink[] = [
		{ id: "a", kind: "Note", title: "Bulk select in the asset library" },
		{ id: "b", kind: "Link", title: "Support thread #4471" },
		{ id: "c", kind: "Prototype", title: "Bulk select, round 2, 4 screens" },
		{ id: "d", title: "BulkBar.svelte:1-6", mono: true },
	];
	let links = $state(LINKS);
	let picking = $state(false);

	const TILES: AddTile[] = [
		{ id: "note", name: "Note, upload or link", icon: "note", detail: "Anything you want to keep. Pasting onto the board does the same.", more: [{ id: "upload", label: "Upload files" }, { id: "link", label: "Link" }] },
		{ id: "repo", name: "Repository", icon: "repo", detail: "A repository of this workspace, to read or to give projects as a worktree." },
		{ id: "prototype", name: "Prototype", icon: "layers", detail: "The agent mocks a change on your own pages. You review the screens, then make a spec from them." },
		{ id: "spec", name: "Spec", icon: "file-text", detail: "A document for one piece of work. Link blocks to it, then make a project from it." },
		{ id: "stat", name: "Stat", icon: "table", detail: "Ask a question of a database. It stays on the board as a number, graph or table." },
		{ id: "monitor", name: "Monitor", icon: "activity", detail: "Draft flows, cron monitors and environments from a repository, or show one that is running.", more: [{ id: "flow", label: "Flow" }, { id: "cron", label: "Cron monitor" }, { id: "environment", label: "Environment" }] },
	];

	// A spec and the two blocks it is about: thin lines with a dot at each end, no arrow and no label. A connector being dragged is dashed.
	const SPEC = { x: 300, y: 20, w: 200, h: 96 };
	const edges: CanvasEdge[] = [
		{ id: "t1", kind: "link", thin: true, ...linkEdgePath(SPEC, { x: 20, y: 10, w: 180, h: 50 }) },
		{ id: "t2", kind: "link", thin: true, ...linkEdgePath(SPEC, { x: 20, y: 90, w: 180, h: 50 }) },
		{ id: "t3", kind: "link", thin: true, pending: true, ...linkEdgePath(SPEC, { x: 600, y: 120, w: 0, h: 0 }) },
		{ id: "l1", kind: "link", label: "depends on", ...linkEdgePath({ x: 20, y: 170, w: 180, h: 40 }, { x: 300, y: 170, w: 200, h: 40 }) },
	];
</script>

<Demo name="SpecBlock" note="a spec on a board: a draft with text, a picture and its counts, and Write spec; nothing written yet; once it has a project (its status word and Open project): writing, waiting for review, working, done; while the project's spec is read; when it cannot be read; for someone who may only read" surface="canvas" column>
	<div class="grid w-full gap-4 sm:grid-cols-2 xl:grid-cols-3">
		<div class="w-[340px] max-w-full">
			<SpecBlock
				title="Add bulk select to the asset library"
				paragraph="People select a batch of assets, then delete them or move them to a folder."
				image={{ src: SKETCH, alt: "A grid of assets with two selected" }}
				counts="3 linked blocks, 4 criteria, 1 image"
				canEdit
				onopen={() => (note = "open the spec")}
				onwrite={() => (note = "write spec")}
			/>
		</div>
		<div class="w-[340px] max-w-full"><SpecBlock title="" canEdit onopen={() => (note = "open the empty spec")} onwrite={() => (note = "write spec")} /></div>
		<div class="w-[340px] max-w-full">
			<SpecBlock title="Folder permissions" paragraph="Teams share one folder with a client, read-only." counts="2 linked blocks, 6 criteria" project={{ label: "Writing spec", tone: "info" }} onopen={() => {}} onproject={() => (note = "open project")} />
		</div>
		<div class="w-[340px] max-w-full">
			<SpecBlock title="Monitors for atlas" paragraph="Flows for the public API and a cron monitor for the nightly export." counts="1 linked block, 5 criteria" project={{ label: "Needs input", tone: "warn" }} onopen={() => {}} onproject={() => (note = "open project")} />
		</div>
		<div class="w-[340px] max-w-full">
			<SpecBlock title="Export as CSV" paragraph="People export what they selected." counts="3 criteria" project={{ label: "Done", tone: "ok" }} onopen={() => {}} onproject={() => (note = "open project")} />
		</div>
		<div class="w-[340px] max-w-full"><SpecBlock title="" project={{ label: "Draft", tone: "neutral" }} loading onopen={() => {}} onproject={() => {}} /></div>
		<div class="w-[340px] max-w-full"><SpecBlock title="" project={{ label: "Failed", tone: "danger" }} error="The project's spec cannot be opened right now." onopen={() => {}} onproject={() => {}} /></div>
		<div class="w-[340px] max-w-full"><SpecBlock title="Read-only spec" paragraph="A viewer sees the state, without the button." counts="2 criteria" /></div>
	</div>
	<span class="text-small text-fg-muted">Last action: {note}</span>
</Demo>

<Demo name="EdgeLayer" note="connectors that start at a spec are thinner, with a dot at each end and no label; one being dragged out of a spec block is dashed; an ordinary connector keeps its arrow and label" surface="canvas">
	<div class="relative h-[230px] w-full overflow-hidden" data-spec-edges>
		<EdgeLayer {edges} />
		{#each [{ x: 20, y: 10, w: 180, h: 50, t: "Note" }, { x: 20, y: 90, w: 180, h: 50, t: "Link" }, { ...SPEC, t: "Spec" }, { x: 20, y: 170, w: 180, h: 40, t: "Note" }, { x: 300, y: 170, w: 200, h: 40, t: "Note" }] as box, i (i)}
			<span class="absolute z-[3] flex items-center rounded-panel border border-line bg-surface px-3 text-small text-fg-muted" style="left:{box.x}px;top:{box.y}px;width:{box.w}px;height:{box.h}px">{box.t}</span>
		{/each}
	</div>
</Demo>

<Demo name="SpecPanel" note="the opened spec: its state and where it is, the text, the blocks it is about as chips (press one to show it, x to unlink), Link a block, and the footer with the one next step; while it loads; when it cannot be read; a project's spec, with what the project adds under the text and no chips" column>
	<div class="grid w-full gap-4 xl:grid-cols-2">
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
		<div class="flex flex-col gap-4">
			<div class="h-[160px] w-full max-w-[560px] overflow-hidden rounded-panel border border-line">
				<SpecPanel project={{ label: "Writing spec", tone: "info" }} where="Project: Folder permissions" loading links={[]} onclose={() => {}}><span></span></SpecPanel>
			</div>
			<div class="h-[160px] w-full max-w-[560px] overflow-hidden rounded-panel border border-line">
				<SpecPanel project={{ label: "Failed", tone: "danger" }} where="Project: Monitors for atlas" error="The project's spec cannot be opened right now: the runner is offline." onclose={() => {}}><span></span></SpecPanel>
			</div>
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
		</div>
	</div>
</Demo>

<Demo name="AddMenu" note="everything a board can hold, a tile each with one sentence; the smaller ways in under a tile; Frame and Tree under the tiles; disabled for a viewer" column>
	<div class="flex flex-wrap items-start gap-4">
		<div class="w-[400px] max-w-full rounded-panel border border-line bg-surface shadow-overlay">
			<AddMenu tiles={TILES} extras={[{ id: "group", label: "Frame" }, { id: "tree", label: "Tree" }]} onadd={(id) => (note = `add ${id}`)} />
		</div>
		<div class="w-[400px] max-w-full rounded-panel border border-line bg-surface">
			<AddMenu tiles={TILES.slice(0, 2)} disabled onadd={() => {}} />
		</div>
	</div>
</Demo>
