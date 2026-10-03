<script lang="ts">
	import { ConflictContext, ConflictFilePick, ConflictHunk, ConflictList, FileTree, type ConflictListItem, type DiffLine, type FileTreeNode, type HunkPick } from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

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
</script>

<Demo name="ConflictList" note="the conflicts of a workspace; the one open on the right is highlighted. The Files tree marks a conflicting file C" surface="deep">
	<div class="w-[300px] rounded-[8px] bg-bg p-[8px]">
		<ConflictList {items} activeId={active} onselect={(id) => (active = id)} />
	</div>
	<div class="w-[300px] rounded-[8px] bg-bg p-[8px]">
		<ConflictList items={[]} onselect={() => {}} />
	</div>
	<div class="w-[230px] rounded-[8px] bg-bg-deep p-[8px]">
		<FileTree tone="dark" nodes={tree} onselect={() => {}} ontoggle={() => {}} />
	</div>
</Demo>

<Demo name="ConflictHunk" note="one clash: what each side removed and added against where both started; keep one, both, or write the result · pick: {pick ?? 'none'}" column>
	<ConflictHunk
		number={1}
		total={2}
		ours={{ label: "The workspace", lines: ours }}
		theirs={{ label: 'Project "Grid dates"', lines: theirs }}
		{pick}
		{text}
		{editing}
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
	<ConflictHunk number={2} total={2} ours={{ label: "Alex Kim", lines: [{ type: "del", text: "two" }, { type: "add", text: "two (Alex)" }] }} theirs={{ label: "Agent", lines: [{ type: "del", text: "two" }] }} pick="theirs" disabled onpick={() => {}} onedit={() => {}} ontext={() => {}} />
</Demo>

<Demo name="ConflictContext" note="between clashes: unchanged lines, and a change one side made that merged by itself" column>
	<ConflictContext kind="same" lines={["# Launch plan\n", "\n", "Goal: ship the grid.\n", "\n"]} />
	<ConflictContext kind="merged" lines={["Owner: Alex and Sam\n"]} from="The workspace" added={1} removed={1} />
</Demo>

<Demo name="ConflictFilePick" note="a picture both sides changed: Before, current and incoming side by side; other files are downloads · picked: {picked}" column>
	<ConflictFilePick kind="image" name="hero.png" base={{ label: "Where both started", url: "/icon-192.png" }} ours={{ label: "The workspace", url: "/icon-512.png", size: "24 KB" }} theirs={{ label: 'Project "Hero art"', url: "/og.png", size: "61 KB" }} onpick={(value) => (picked = value)} />
	<ConflictFilePick kind="binary" name="export.zip" base={null} ours={{ label: "Agent", url: "#", size: "1.2 MB" }} theirs={{ label: "Alex Kim", url: "#", size: "1.1 MB" }} canResolve={false} onpick={() => {}} />
</Demo>
