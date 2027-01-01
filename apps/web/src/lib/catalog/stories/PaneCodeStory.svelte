<script lang="ts">
	// F27: Pane's code components with demo data; what the host would keep (mode, the merge, the index) is kept here.
	import {
		BranchPicker,
		ChangeList,
		CommitRow,
		ConflictEditor,
		DiffView,
		GraphLane,
		acceptConflict,
		conflictModel,
		diffHunks,
		type Branch,
		type Change,
		type DiffComment,
		type DiffMode,
		type Lane,
	} from "@yard/shared/ui";

	type A = Record<string, any>;
	let p: A = $props();
	const kind = $derived<string>(p.kind ?? "DiffView");

	const BEFORE = [
		"import { tokens } from \"./tokens\";",
		"",
		"export function surface(depth: number) {",
		"\tconst base = tokens.surface;",
		"\tif (depth === 0) return base;",
		"\treturn mix(base, tokens.shade, depth * 0.04);",
		"}",
		"",
		"export function border(strong = false) {",
		"\treturn strong ? tokens.lineStrong : tokens.line;",
		"}",
		"",
		"export function text(level: 1 | 2 | 3) {",
		"\treturn [tokens.text, tokens.text2, tokens.text3][level - 1];",
		"}",
		"",
		"export const radius = { sm: 4, md: 6, lg: 8 };",
		"",
	].join("\n");
	const AFTER = BEFORE.replace("const base = tokens.surface;", "const base = tokens.panel;")
		.replace("return mix(base, tokens.shade, depth * 0.04);", "return blend(base, tokens.shade, depth * 0.04);")
		.replace("export const radius = { sm: 4, md: 6, lg: 8 };", "export const radius = { sm: 4, md: 6, lg: 10 };\nexport const ring = tokens.focus;");
	const hunks = diffHunks(BEFORE, AFTER, 2);

	let mode = $state<DiffMode>("unified"); // ui-state: catalog demo
	let comments = $state<DiffComment[]>([{ line: 6, side: "new", threadId: "t1" }]); // ui-state: catalog demo
	$effect(() => {
		mode = p.split ? "split" : "unified";
	});

	const CONFLICTED = [
		"export const theme = {",
		"<<<<<<< HEAD",
		"\taccent: palette.blue[6],",
		"=======",
		"\taccent: palette.indigo[6],",
		"\taccentText: palette.indigo[9],",
		">>>>>>> main",
		"\tradius: 6,",
		"<<<<<<< HEAD",
		"\tfont: \"Inter\",",
		"=======",
		"\tfont: \"Inter Variable\",",
		">>>>>>> main",
		"};",
		"",
	].join("\n");
	let merge = $state(conflictModel("web/theme.ts", CONFLICTED)); // ui-state: catalog demo
	let done = $state(false); // ui-state: catalog demo
	$effect(() => {
		let m = conflictModel("web/theme.ts", CONFLICTED);
		if (p.resolved) for (const c of m.conflicts) m = acceptConflict(m, c.id, "theirs");
		merge = m;
		done = false;
	});

	const branches: Branch[] = [
		{ name: "pane-bridge", current: true, ahead: 2, behind: 1, updated: "2026-12-29" },
		{ name: "main", updated: "2026-12-28" },
		{ name: "theme-tokens", ahead: 4, updated: "2026-12-20" },
		{ name: "origin/main", remote: true },
		{ name: "origin/pane-bridge", remote: true },
	];
	let branch = $state("pane-bridge"); // ui-state: catalog demo

	let staged = $state<Change[]>([]); // ui-state: catalog demo
	let unstaged = $state<Change[]>([]); // ui-state: catalog demo
	let opened = $state(""); // ui-state: catalog demo
	$effect(() => {
		staged = p.empty ? [] : [{ path: "web/css/patterns/code.css", status: "A", add: 80 }, { path: "web/pane.css", status: "M", add: 3, del: 1 }];
		unstaged = p.empty ? [] : [{ path: "web/css/old.css", status: "D", del: 42 }, { path: "tokens/tokens.json", status: "U" }, { path: "docs/round-4.md", status: "R" }];
	});
	const move = (paths: string[], from: Change[], to: Change[]): [Change[], Change[]] => [from.filter((c) => !paths.includes(c.path)), [...to, ...from.filter((c) => paths.includes(c.path))]];

	const LANES: Record<string, Lane[]> = {
		commit: [{ col: 0, color: 1, kind: "commit", head: true }],
		merge: [{ col: 0, color: 1, kind: "merge" }],
		branches: [{ col: 0, color: 1, kind: "pass" }, { col: 1, color: 2, kind: "commit" }, { col: 2, color: 3, kind: "pass" }],
		start: [{ col: 0, color: 1, kind: "pass" }, { col: 1, color: 4, kind: "start" }],
		end: [{ col: 0, color: 5, kind: "end" }],
	};
	let copied = $state(""); // ui-state: catalog demo
</script>

{#if kind === "DiffView"}
	<div class="p-diff max-w-[760px]">
		<DiffView
			{hunks}
			path="web/theme/surface.ts"
			{mode}
			collapseUnchanged={p.fold === false ? false : 2}
			{comments}
			onMode={(m) => (mode = m)}
			onComment={(line, side) => (comments = [...comments, { line, side, threadId: `t${comments.length + 1}` }])}
		>
			{#snippet thread(id)}
				<div class="p-c3 px-3 py-2 text-(length:--text-sm)/(--lh)">Thread {id}: "Use the panel token here?"</div>
			{/snippet}
		</DiffView>
	</div>
{:else if kind === "ConflictEditor"}
	<div class="flex h-[460px] max-w-[900px] flex-col gap-2">
		<ConflictEditor
			class="min-h-0 flex-1"
			path={merge.path}
			ours={merge.ours}
			theirs={merge.theirs}
			result={merge.result}
			conflicts={merge.conflicts}
			oursLabel={merge.oursLabel}
			theirsLabel={merge.theirsLabel}
			onAccept={(id, side) => (merge = acceptConflict(merge, id, side))}
			onChange={p.editable ? (text) => (merge = { ...merge, result: text }) : undefined}
			onDone={() => (done = true)}
		/>
		{#if done}<p class="p-c3 m-0 text-(length:--text-sm)/(--lh)">Done: the result would be saved.</p>{/if}
	</div>
{:else if kind === "BranchPicker"}
	<BranchPicker {branches} value={branch} canCreate={p.canCreate ?? true} open={p.open} onSelect={(name) => (branch = name)} onCreate={(name) => (branch = name)} />
{:else if kind === "CommitRow"}
	<div class="p-list max-w-[620px]" role="list">
		<CommitRow sha="a1b2c3d4e5f6" message="Bridge tokens onto Pane" author="Alex Kim" at="2h" refs={[{ name: "HEAD", kind: "head" }, { name: "pane-bridge" }]} lane={p.graph ? LANES.commit : undefined} stat={p.stat ? { add: 120, del: 34 } : undefined} signed={p.signed} selected onOpen={() => {}} onCopySha={(sha) => (copied = sha)} />
		<CommitRow sha="9f8e7d6c5b4a" message="Release 0.2.0" author="Sam Lee" at="1d" refs={[{ name: "v0.2.0", kind: "tag" }]} lane={p.graph ? LANES.merge : undefined} onOpen={() => {}} onCopySha={(sha) => (copied = sha)} />
		<CommitRow sha="5c4b3a291807" message="Theme generation" author="Alex Kim" at="2d" refs={[{ name: "origin/main", kind: "remote" }]} lane={p.graph ? LANES.branches : undefined} onOpen={() => {}} onCopySha={(sha) => (copied = sha)} />
	</div>
	{#if copied}<p class="p-c3 m-0 mt-2 text-(length:--text-sm)/(--lh)">Copied {copied}</p>{/if}
{:else if kind === "ChangeList"}
	<div class="w-[320px]">
		<ChangeList
			{staged}
			{unstaged}
			selected={opened}
			onStage={(paths) => ([unstaged, staged] = move(paths, unstaged, staged))}
			onUnstage={(paths) => ([staged, unstaged] = move(paths, staged, unstaged))}
			onDiscard={(paths) => (unstaged = unstaged.filter((c) => !paths.includes(c.path)))}
			onOpen={(path) => (opened = path)}
		/>
	</div>
{:else if kind === "GraphLane"}
	<div class="flex flex-col">
		{#each Object.entries(LANES) as [name, lanes] (name)}
			<div class="flex items-center gap-3"><GraphLane {lanes} /><span class="p-c3 text-(length:--text-sm)/(--lh)">{name}</span></div>
		{/each}
	</div>
{/if}
