<script lang="ts">
	import { ConflictContext, ConflictFilePick, ConflictHunk, ConflictList, FileTree, type ConflictListItem, type DiffLine, type FileTreeNode, type HunkPick } from "@yard/shared/ui";

	type A = Record<string, any>;
	let p: A = $props();
	const kind = $derived<string>(p.kind ?? "ConflictList");

	const items: ConflictListItem[] = [
		{ id: "cfl_1", name: "launch-plan.md", path: "canvas/launch-plan.md", kind: "text", sides: 'Project "Grid dates" and The workspace', when: "2m ago" },
		{ id: "cfl_2", name: "hero.png", path: "uploads/hero.png", kind: "image", sides: 'Project "Hero art" and The workspace', when: "1h ago" },
		{ id: "cfl_3", name: "export.zip", path: "uploads/export.zip", kind: "binary", sides: "Agent and Alex Kim", when: "yesterday" },
	];
	let active = $state<string | null>("cfl_1");
	const tree: FileTreeNode[] = [
		{ path: "canvas", name: "canvas/", depth: 0, dir: true, open: true },
		{ path: "canvas/launch-plan.md", name: "launch-plan.md", depth: 1, dir: false, badge: "C" },
		{ path: "canvas/notes.md", name: "notes.md", depth: 1, dir: false, badge: "M" },
	];
	const ours: DiffLine[] = [
		{ type: "del", text: "Date: May" },
		{ type: "add", text: "Date: June 3" },
	];
	const theirs: DiffLine[] = [
		{ type: "del", text: "Date: May" },
		{ type: "add", text: "Date: July 1, after the beta" },
		{ type: "add", text: "Owner: Sam" },
	];
	let pick = $state<HunkPick>(null);
	let text = $state("Date: June 3 (July 1 at the latest)\n");
	let editing = $state(false);
	let picked = $state("nothing yet");
	$effect(() => {
		pick = (p.pick === "none" ? null : p.pick) as HunkPick;
		editing = p.pick === "custom";
	});
</script>

{#if kind === "ConflictList"}
	{#if p.withTree}
		<div class="w-[230px] rounded-(--r-3) bg-bg p-[8px]">
			<FileTree tone="dark" nodes={tree} onselect={() => {}} ontoggle={() => {}} />
		</div>
	{:else}
		<div class="w-[300px] rounded-(--r-3) bg-bg p-[8px]">
			<ConflictList items={p.empty ? [] : items} activeId={active} onselect={(id) => (active = id)} />
		</div>
	{/if}
{:else if kind === "ConflictHunk"}
	<!-- p-px: the hunk's outline is an outer 1px shadow, which the frame's edge would cut. -->
	<div class="w-full max-w-[720px] p-px">
		{#if p.second}
			<ConflictHunk number={2} total={2} ours={{ label: "Alex Kim", lines: [{ type: "del", text: "two" }, { type: "add", text: "two (Alex)" }] }} theirs={{ label: "Agent", lines: [{ type: "del", text: "two" }] }} pick="theirs" disabled onpick={() => {}} onedit={() => {}} ontext={() => {}} />
		{:else}
			<ConflictHunk
				number={1}
				total={2}
				ours={{ label: "The workspace", lines: ours }}
				theirs={{ label: 'Project "Grid dates"', lines: theirs }}
				{pick}
				{text}
				{editing}
				disabled={!!p.disabled}
				onpick={(value) => {
					pick = value;
					editing = false;
				}}
				onedit={() => {
					pick = "custom";
					editing = true;
				}}
				ontext={(value) => (text = value)}
			/>
		{/if}
	</div>
{:else if kind === "ConflictContext"}
	<div class="w-full max-w-[720px]">
		{#if p.context === "same"}
			<ConflictContext kind="same" lines={["# Launch plan\n", "\n", "Goal: ship the grid.\n", "\n"]} />
		{:else}
			<ConflictContext kind="merged" lines={["Owner: Alex and Sam\n"]} from={p.from} added={Number(p.added)} removed={Number(p.removed)} />
		{/if}
	</div>
{:else if kind === "ConflictFilePick"}
	<div class="w-full max-w-[720px]">
		{#if p.file === "image"}
			<ConflictFilePick kind="image" name="hero.png" base={p.withBase ? { label: "Where both started", url: "/icon-192.png" } : null} ours={{ label: "The workspace", url: "/icon-512.png", size: "24 KB" }} theirs={{ label: 'Project "Hero art"', url: "/og.png", size: "61 KB" }} onpick={(v) => (picked = v)} />
		{:else}
			<ConflictFilePick kind="binary" name="export.zip" base={null} ours={{ label: "Agent", url: "#", size: "1.2 MB" }} theirs={{ label: "Alex Kim", url: "#", size: "1.1 MB" }} canResolve={!!p.canResolve} onpick={(v) => (picked = v)} />
		{/if}
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Picked: {picked}</span>
	</div>
{/if}
