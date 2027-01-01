<script lang="ts">
	type PaperFileNode = { path: string; name: string; depth: number; dir: boolean; open?: boolean; badge?: "A" | "M" | "D" | "C" };
	import {
		CommitPicker,
		ProjectContextBar,
		DiffLines,
		DiffThread,
		TerminalFrame,
		ZoomButtons,
	} from "@yard/shared/ui";
	import { code, codeHtml, commits, diff, numbered } from "./ContainerGData.ts";

	type A = Record<string, any>;
	let p: A = $props();
	const kind = $derived<string>(p.kind ?? "CommitPicker");

	let note = $state("None");
	let collapsed = $state(false);
	let fileOpen = $state(true);
	let fullLoading = $state(false);
	let truncated = $state(true);
	let commitSel = $state("uncommitted");
	let commitMsg = $state("");
	let zoom = $state(1);
	let treeOpen = $state(true);
	let file = $state("atlas/apps/web/src/assets/AssetGrid.tsx");
	$effect(() => {
		collapsed = !!p.collapsed;
	});
	$effect(() => {
		fileOpen = p.open ?? true;
		truncated = !!p.truncated;
	});
	$effect(() => {
		zoom = Number(p.zoom ?? 1);
	});
	$effect(() => {
		commitMsg = p.message ?? "";
	});

	const tree = $derived<PaperFileNode[]>([
		{ path: "spec.md", name: "spec.md", depth: 0, dir: false },
		{ path: "atlas/", name: "atlas/", depth: 0, dir: true, open: treeOpen },
		...(treeOpen
			? ([
					{ path: "atlas/apps/web/src/assets/useAssetSelection.ts", name: "useAssetSelection.ts", depth: 1, dir: false, badge: "A" },
					{ path: "atlas/apps/web/src/assets/AssetGrid.tsx", name: "AssetGrid.tsx", depth: 1, dir: false, badge: "M" },
					{ path: "atlas/apps/web/src/assets/LegacyAssetToolbarWithAVeryLongName.tsx", name: "LegacyAssetToolbarWithAVeryLongName.tsx", depth: 1, dir: false, badge: "D" },
					{ path: "atlas/apps/web/src/users/BulkActionBar.tsx", name: "BulkActionBar.tsx", depth: 1, dir: false },
				] satisfies PaperFileNode[])
			: []),
		{ path: "design-system/", name: "design-system/", depth: 0, dir: true },
		{ path: "design-system/components/Checkbox.tsx", name: "Checkbox.tsx", depth: 1, dir: false },
	]);
	const noop = () => {};
	const noteAct = (s: string) => () => (note = s);
</script>

{#if kind === "ProjectContextBar"}
	<div class="w-full max-w-[1000px]">
		<ProjectContextBar
			chips={[
				{ id: "doc:1", ref: { kind: "doc", id: "1", label: "Main spec" }, label: "Main spec", kind: "doc", removable: true },
				{ id: "prototype:2", ref: { kind: "prototype", id: "2", label: "Bulk bar" }, label: "Bulk bar", kind: "prototype", removable: true },
				{ id: "repo:3", label: "atlas", kind: "main", icon: "book-marked" },
				{ id: "attachment:4", label: "upload-flow.png", kind: "upload", icon: "image", removable: true },
			]}
			dropping={!!p.dropping}
			open={!!p.open}
			onremove={(id) => (note = `remove ${id}`)}
			onadd={() => (note = "add")}
			ontoggle={noteAct("toggle")}
		/>
	</div>
	<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Last action: {note}</span>
{:else if kind === "DiffThread"}
	{@const said = [
		{ id: "c1", author: "Alex Kim", when: "9:52", text: "Shift-click should select a range from the last one, like Finder.", replies: [], attachments: [], state: "open" as const },
		...(p.state === "open" || p.state === "answering" ? [] : [{ id: "c2", author: "Sam Lee", when: "9:58", text: "Agreed, with Cmd-click to add one.", replies: [], attachments: [], state: "open" as const }]),
	]}
	<div class="w-full max-w-[720px] overflow-hidden rounded-(--r-3) border border-line">
		<DiffLines lines={numbered} numbers oncomment={(i) => (note = `comment on row ${i}`)} onrevert={(i) => (note = `revert the hunk at row ${i}`)}>
			{#snippet below(i)}
				{#if i === 2 && p.state !== "outdated"}
					<DiffThread
						title={p.state === "new" ? "Comment on line 13" : "Alex Kim on line 13"}
						comments={p.state === "new" ? [] : said}
						resolved={p.state === "resolved"}
						canWrite={!!p.canWrite}
						agent="Claude Code"
						onsend={() => (note = "sent to Claude Code")}
						onresolve={(r) => (note = r ? "resolved" : "reopened")}
						replying={p.state === "answering"}
						onreplying={(open) => (note = open ? "answer" : "cancel")}
						draft={commitMsg}
						ondraft={(text) => (commitMsg = text)}
						onreply={() => (note = "sent the comment")}
					/>
				{/if}
			{/snippet}
		</DiffLines>
		{#if p.state === "outdated"}
			<div class="flex flex-col border-t border-line pt-2">
				<span class="px-3 text-(length:--text-sm)/(--lh) text-(--text-2)">1 comment on lines no longer in this diff</span>
				<DiffThread title="Alex Kim on line 13" comments={said} outdated quote="  const selection = useAssetSelection(sorted)" canWrite={!!p.canWrite} agent="Claude Code" onsend={() => (note = "sent")} onresolve={() => (note = "resolved")} draft="" ondraft={() => {}} onreply={() => {}} />
			</div>
		{/if}
	</div>
	<p class="m-0 mt-2 text-(length:--text-sm)/(--lh) text-(--text-2)">Last: {note}</p>
{:else if kind === "DiffLines"}
	<div class="w-full max-w-[720px]">
		<DiffLines lines={p.numbers ? numbered : diff} numbers={!!p.numbers} maxHeight={p.maxHeight ? Number(p.maxHeight) : undefined} />
	</div>
{:else if kind === "CommitPicker"}
	<div class="w-[280px] rounded-(--r-3) bg-(--panel) p-[6px]">
		{#if p.empty}
			<CommitPicker commits={[]} selected="all" dirtyCount={0} onselect={noop} />
		{:else}
			<CommitPicker {commits} selected={commitSel} dirtyCount={Number(p.dirtyCount)} onselect={(v) => (commitSel = v)} />
		{/if}
	</div>
{:else if kind === "ZoomButtons"}
	<div class="flex items-center gap-3">
		<ZoomButtons {zoom} onzoomin={() => (zoom = Math.min(3, zoom + 0.25))} onzoomout={() => (zoom = Math.max(0.5, zoom - 0.25))} />
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{Math.round(zoom * 100)}%</span>
	</div>
{:else if kind === "TerminalFrame"}
	<div class="flex h-[160px] w-full max-w-[520px] overflow-hidden rounded-(--r-3) border border-line">
		<TerminalFrame message={p.message || undefined} notice={p.notice || undefined} direct={!!p.direct} onreconnect={p.message === "Computer offline" ? noteAct("reconnect") : undefined}>
			{#if !p.message}
				<div class="whitespace-pre-wrap text-(--text-2)">~/bulk-select $ git status</div>
				<div class="whitespace-pre-wrap">On branch ctr/bulk-select</div>
				<div class="whitespace-pre-wrap">nothing to commit, working tree clean</div>
				<div><span class="text-accent-text">~/bulk-select $</span></div>
			{/if}
		</TerminalFrame>
	</div>
{/if}
