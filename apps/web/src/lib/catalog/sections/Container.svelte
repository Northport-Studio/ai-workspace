<script lang="ts">
	import {
		Button,
		CodeView,
		CommitBox,
		CommitList,
		ContainerToolbar,
		CriteriaProgress,
		DangerRow,
		DiffFileCard,
		DiffLines,
		FilePathBar,
		GitCard,
		ImageViewer,
		InstructionsField,
		PaperFileTree,
		PaperPane,
		PlanCard,
		SelectionChips,
		ShareAccessRow,
		SpecActionBar,
		SpecSkeleton,
		TerminalFrame,
		ToggleRow,
		WorktreeChecklist,
		ZoomButtons,
		type CommitListItem,
		type DiffLine,
		type InstructionsAttachment,
		type PaperFileNode,
		type PlanStep,
		type SpecDoneAction,
		type WorktreeMode,
		type WorktreeRepo,
	} from "@yard/shared/ui";
	import Demo from "../Demo.svelte";

	// Toolbar
	let tab = $state("spec");
	let lastAction = $state("—");
	const TABS = [
		["spec", "Canvas + spec"],
		["files", "Files"],
		["git", "Git"],
	] as const;

	// Plan and spec pane
	const PLAN_TEXT = ["Read linked blocks and BulkActionBar.tsx", "Plan the selection model", "Selection state + shift-range", "Bulk bar with Undo", "Wire the asset grid", "Run tests and verify criteria"];
	const KINDS = ["read", "plan", "edit", "edit", "edit", "verify"];
	const planAt = (current: number, running: boolean): PlanStep[] =>
		PLAN_TEXT.map((text, i) => ({ id: `s${i}`, text, kind: KINDS[i], state: i < current ? "done" : i === current && running ? "running" : "pending" }));
	const planWorking = planAt(2, true);
	const planDone = planAt(6, false);
	const planLong: PlanStep[] = [
		{ id: "l1", text: "Read the sketch, the asset grid and every consumer of BulkActionBar across apps/web and packages/ui before touching anything", state: "done", kind: "read" },
		{ id: "l2", text: "Selection state + shift-range", state: "pending", kind: "edit" },
	];
	// The done bar: the sentence and the buttons the app derives from a project's worktrees (`doneBar`).
	const CLOSE: SpecDoneAction = { id: "close", label: "Close project" };
	const TAKE: SpecDoneAction = { id: "take-files", label: "Take files into the workspace…" };
	const DONE_BARS: Record<string, { head: string; text: string; actions: SpecDoneAction[] }> = {
		"no-repo": { head: "Done", text: "No repository is attached, so there is nothing to push. What was made is in this project's files.", actions: [TAKE, { ...CLOSE, primary: true }] },
		push: {
			head: "Done",
			text: "atlas has commits that are not on GitHub yet. Push them, then open pull requests.",
			actions: [{ id: "push", label: "Push changes", primary: true }, { id: "prs", label: "Open PRs →", reason: "Open PRs: push first, a pull request is opened from the branch on GitHub." }, CLOSE],
		},
		"open-prs": {
			head: "Done",
			text: "The branches are on GitHub. Open pull requests to get them reviewed.",
			actions: [{ id: "push", label: "Push changes", reason: "Push changes: everything committed is already on GitHub." }, { id: "prs", label: "Open PRs →", primary: true }, CLOSE],
		},
		review: {
			head: "PRs open",
			text: "atlas #823 · waiting for review. Merge when it is approved.",
			actions: [{ id: "push", label: "Push changes", reason: "Push changes: everything committed is already on GitHub." }, { id: "merge", label: "Merge PRs", primary: true }, CLOSE],
		},
		merged: { head: "Merged", text: "The branches are merged. Close the project to archive it; it can be reopened later.", actions: [{ id: "view-prs", label: "View merged PRs" }, { ...CLOSE, primary: true }] },
	};
	const ROAD = ["push", "open-prs", "review", "merged"];
	let road = $state("push");

	// Files
	let treeOpen = $state(true);
	let file = $state("atlas/apps/web/src/assets/AssetGrid.tsx");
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

	// Git
	const diff: DiffLine[] = [
		{ type: "add", text: "export function useAssetSelection(ids) {" },
		{ type: "add", text: "  const range = useShiftRange(ids)" },
		{ type: "ctx", text: "  …" },
		{ type: "del", text: "    <Grid cols={cols}>" },
		{ type: "add", text: "    <Grid cols={cols} aria-multiselectable>" },
	];
	const numbered: DiffLine[] = [
		{ type: "hunk", text: "@@ -12,6 +12,7 @@ export function AssetGrid({ assets, cols }) {" },
		{ type: "ctx", text: "  const sorted = useSorted(assets)", oldNo: 12, newNo: 12 },
		{ type: "add", html: '  <span class="hljs-keyword">const</span> selection = <span class="hljs-title">useAssetSelection</span>(sorted.map(<span class="hljs-string">"id"</span>))', newNo: 13 },
		{ type: "ctx", text: "  return (", oldNo: 13, newNo: 14 },
		{ type: "del", text: "    <Grid cols={cols}>", oldNo: 14 },
		{ type: "add", text: "    <Grid cols={cols} aria-multiselectable>", newNo: 15 },
		{ type: "ctx", text: "      {sorted.map((asset) => <AssetCard key={asset.id} asset={asset} selected={selection.has(asset.id)} onToggle={selection.toggle} />)}", oldNo: 15, newNo: 16 },
		{ type: "hunk", text: "@@ -40,3 +41,9 @@" },
		{ type: "add", text: "      <BulkActionBar count={selection.size} onUndo={selection.undo} />", newNo: 44 },
	];
	const gitCommits = [
		{ sha: "a41f9c2d", short: "a41f9c", message: "Selection state + shift-range" },
		{ sha: "7be03d15", short: "7be03d", message: "Bulk bar with Undo" },
	];
	const commits: CommitListItem[] = [
		{ sha: "7be03d15", short: "7be03d", message: "Bulk bar with Undo", author: "Claude Opus", when: "4m ago" },
		{ sha: "a41f9c2d", short: "a41f9c", message: "Selection state + shift-range, including the keyboard path for range select", author: "Claude Opus", when: "12m ago" },
		{ sha: "19cc0e7a", short: "19cc0e", message: "Scaffold useAssetSelection", author: "Alex Kim", when: "2h ago" },
	];
	let commitSel = $state("uncommitted");
	let commitMsg = $state("");
	let committing = $state(false);
	let fileOpen = $state(true);
	let fullLoading = $state(false);
	let truncated = $state(true);

	// Code and image
	const code = ["export function BulkActionBar({ count, onUndo }) {", "  if (!count) return null", "  return (", '    <Bar role="toolbar">', "      <span>{count} selected</span>", "      <Button onClick={onUndo}>Undo</Button>", "    </Bar>", "  )", "}"].join("\n");
	const codeHtml =
		'<span class="hljs-keyword">export function</span> <span class="hljs-title">useAssetSelection</span>(ids) {\n  <span class="hljs-comment">// shift-click selects the range between the anchor and the target</span>\n  <span class="hljs-keyword">const</span> range = useShiftRange(ids)\n  <span class="hljs-keyword">return</span> { range, size: <span class="hljs-number">0</span>, label: <span class="hljs-string">"assets"</span> }\n}';
	let zoom = $state(1);

	// Create spec dialog
	let instr = $state("Add bulk select to the asset grid using the sketch and BulkActionBar. Keep Undo.");
	let attachments = $state<InstructionsAttachment[]>([
		{ id: "a1", name: "notes-1.pdf" },
		{ id: "a2", name: "bulk-select-sketch.png", progress: 0.42 },
	]);
	let chips = $state([
		{ id: "b1", label: "Bulk select sketch" },
		{ id: "b2", label: "northport/atlas" },
		{ id: "b3", label: "BulkActionBar.tsx" },
	]);
	let repos = $state<WorktreeRepo[]>([
		{ id: "r1", name: "northport/atlas", checked: true, mode: "worktree", locked: true, note: "from context" },
		{ id: "r2", name: "northport/design-system", checked: true, mode: "readonly" },
		{ id: "r3", name: "northport/billing-service", checked: false, mode: "worktree" },
		{ id: "r4", name: "northport/mobile", checked: false, mode: "worktree", disabled: true, note: "cloning…" },
	]);
	const toggleRepo = (id: string) => (repos = repos.map((r) => (r.id === id ? { ...r, checked: !r.checked } : r)));
	const setMode = (id: string, mode: WorktreeMode) => (repos = repos.map((r) => (r.id === id ? { ...r, mode } : r)));

	// Settings dialog
	let access = $state("view");
	let autoDelete = $state(true);
	let archiving = $state(false);
</script>

{#snippet tabSwitch()}
	<div class="flex gap-[2px] rounded-[9px] bg-input p-[3px]" role="tablist">
		{#each TABS as [id, label] (id)}
			<button type="button" role="tab" aria-selected={tab === id} class="rounded-[7px] border-none px-[11px] py-[5px] text-[12px] {tab === id ? 'bg-hover-3 text-fg' : 'bg-transparent text-fg-4'}" onclick={() => (tab = id)}>{label}</button>
		{/each}
	</div>
{/snippet}

{#snippet specDoc()}
	<div class="paper-doc">
		<h1>Bulk select in the asset grid</h1>
		<p>Let people select several assets at once and act on them with the existing BulkActionBar. Shift-click selects a range; Undo restores the previous selection.</p>
		<h2>Acceptance criteria</h2>
		<ul>
			<li>Clicking a card checkbox toggles that asset.</li>
			<li>Shift-click selects every asset between the anchor and the target.</li>
			<li>The bulk bar shows the count and keeps Undo.</li>
		</ul>
		<h2>Out of scope</h2>
		<p>Drag-to-select and keyboard-only range selection come later.</p>
	</div>
{/snippet}

<Demo name="ContainerToolbar" note="creating · draft · working · needs input · stopped with an error · stopped short · setup failed · done with the project menu; last action: {lastAction}" surface="deep" column>
	<ContainerToolbar title="Bulk select" status="creating" agentState="running" agentText="agent writing spec.md" additions={0} deletions={0} worktrees={["atlas @ ctr/bulk-select"]} onback={() => (lastAction = "back")} onterminal={() => (lastAction = "terminal")} tabs={tabSwitch} />
	<ContainerToolbar title="Fix the header typo" status="creating" direct agentState="running" agentText="setting up" additions={0} deletions={0} worktrees={["atlas @ ctr/fix-the-header-typo"]} onback={() => (lastAction = "back")} onterminal={() => (lastAction = "terminal")} tabs={tabSwitch} />
	<ContainerToolbar title="Bulk select" status="draft" agentState="idle" additions={0} deletions={0} worktrees={["atlas @ ctr/bulk-select", "design-system @ ctr/bulk-select"]} onback={() => (lastAction = "back")} onterminal={() => (lastAction = "terminal")} ontitle={(title) => (lastAction = `rename to ${title}`)} tabs={tabSwitch} />
	<ContainerToolbar title="Bulk select" status="ready" agentState="running" agentText="agent running · step 3/6" additions={84} deletions={12} worktrees={["atlas @ ctr/bulk-select"]} onback={() => (lastAction = "back")} onterminal={() => (lastAction = "terminal")} tabs={tabSwitch} />
	<ContainerToolbar title="Billing banner copy for the annual plan upgrade flow" status="ready" agentState="awaiting_input" additions={6} deletions={2} worktrees={["atlas @ ctr/billing-banner-copy"]} onback={() => (lastAction = "back")} onterminal={() => (lastAction = "terminal")} tabs={tabSwitch}>
		{#snippet actions()}
			<Button size="xs" variant="outline" onclick={() => (lastAction = "share")}>Share</Button>
		{/snippet}
	</ContainerToolbar>
	<ContainerToolbar title="Search index rebuild" status="ready" agentState="error" statusTitle="The runner went offline while the agent was working." additions={31} deletions={4} worktrees={["atlas @ ctr/search-index-rebuild"]} onback={() => (lastAction = "back")} onterminal={() => (lastAction = "terminal")} tabs={tabSwitch} />
	<ContainerToolbar title="Thumbnail cache" status="ready" agentState="idle" additions={12} deletions={3} worktrees={["atlas @ ctr/thumbnail-cache"]} onback={() => (lastAction = "back")} onterminal={() => (lastAction = "terminal")} tabs={tabSwitch} />
	<ContainerToolbar title="Fix the footer links" status="creating" direct agentState="error" statusTitle="The repository could not be checked out." additions={0} deletions={0} worktrees={["atlas @ ctr/fix-the-footer-links"]} onback={() => (lastAction = "back")} onterminal={() => (lastAction = "terminal")} tabs={tabSwitch} />
	<ContainerToolbar title="Bulk select" status="done" agentState="idle" additions={212} deletions={38} worktrees={["atlas @ ctr/bulk-select"]} onback={() => (lastAction = "back")} onterminal={() => (lastAction = "terminal")} onmenu={() => (lastAction = "menu")} />
</Demo>

<Demo name="PaperPane" note="spec pane composed in the draft, working and done states; plus creating" surface="canvas">
	<div class="grid w-full grid-cols-[repeat(auto-fit,minmax(340px,1fr))] gap-[14px]">
		<PaperPane path="~/bulk-select/spec.md" class="h-[520px] rounded-[10px]">
			{@render specDoc()}
			{#snippet footer()}
				<SpecActionBar state="draft" worktreeCount={2} onstart={() => (lastAction = "start")} ondiscard={() => (lastAction = "discard")} />
			{/snippet}
		</PaperPane>
		<PaperPane path="~/bulk-select/spec.md" class="h-[520px] rounded-[10px]">
			<CriteriaProgress done={2} total={3} />
			<PlanCard meta="CLAUDE OPUS · HIGH" steps={planWorking} />
			{@render specDoc()}
			{#snippet footer()}
				<SpecActionBar state="working" stepText="step 3/6 · Selection state + shift-range" onstop={() => (lastAction = "stop")} />
			{/snippet}
		</PaperPane>
		<PaperPane path="~/bulk-select/spec.md" class="h-[520px] rounded-[10px]">
			<CriteriaProgress done={3} total={3} />
			<PlanCard meta="CLAUDE OPUS · HIGH" steps={planDone} />
			{@render specDoc()}
			{#snippet footer()}
				<SpecActionBar
					state="done"
					doneHead={DONE_BARS[road]!.head}
					doneText={DONE_BARS[road]!.text}
					actions={DONE_BARS[road]!.actions}
					onaction={(id) => {
						lastAction = id;
						// The primary button walks the road; Close starts it again.
						if (DONE_BARS[road]!.actions.find((action) => action.id === id)?.primary) road = ROAD[(ROAD.indexOf(road) + 1) % ROAD.length]!;
					}}
					onmore={() => (lastAction = "more")}
				/>
			{/snippet}
		</PaperPane>
		<PaperPane path="~/billing-banner-copy/spec.md" class="h-[520px] rounded-[10px]">
			<SpecSkeleton />
		</PaperPane>
	</div>
</Demo>

<Demo name="SpecSkeleton" note="creating: the agent is writing spec.md" surface="paper" column>
	<SpecSkeleton />
</Demo>

<Demo name="CriteriaProgress" note="none, some, all" surface="paper" column>
	<CriteriaProgress done={0} total={3} />
	<CriteriaProgress done={2} total={3} />
	<CriteriaProgress done={3} total={3} />
</Demo>

<Demo name="PlanCard" note="running, finished, long text" surface="paper" column>
	<PlanCard meta="CLAUDE OPUS · HIGH" steps={planWorking} />
	<PlanCard meta="CLAUDE OPUS · HIGH" steps={planDone} />
	<PlanCard meta="CLAUDE SONNET · MEDIUM" steps={planLong} />
</Demo>

<Demo name="SpecActionBar" note="draft · working · needs input · done (no repository / push / open PRs / review / merged) · busy; last action: {lastAction}" surface="paper" column>
	<SpecActionBar state="draft" worktreeCount={2} onstart={() => (lastAction = "start")} ondiscard={() => (lastAction = "discard")} />
	<SpecActionBar state="draft" worktreeCount={1} busy />
	<SpecActionBar state="draft" worktreeCount={0} onstart={() => (lastAction = "start")} ondiscard={() => (lastAction = "discard")} />
	<SpecActionBar state="working" stepText="step 3/6 · Selection state" onstop={() => (lastAction = "stop")} />
	<SpecActionBar state="needs-input" onstop={() => (lastAction = "stop")} />
	{#each Object.entries(DONE_BARS) as [kind, bar] (kind)}
		<SpecActionBar state="done" doneHead={bar.head} doneText={bar.text} actions={bar.actions} onaction={(id) => (lastAction = id)} onmore={() => (lastAction = "more")} />
	{/each}
	<SpecActionBar state="done" doneHead={DONE_BARS.push!.head} doneText={DONE_BARS.push!.text} actions={DONE_BARS.push!.actions} busy />
</Demo>

<Demo name="PaperFileTree" note="A / M / D badges, collapsible worktree, selected file" surface="paper">
	<div class="flex h-[240px] w-full overflow-hidden rounded-[8px] border border-paper-line bg-paper-white">
		<PaperFileTree nodes={tree} selected={file} onselect={(p) => (file = p)} ontoggle={(p) => p === "atlas/" && (treeOpen = !treeOpen)} />
		<div class="flex min-w-0 flex-1 flex-col">
			<FilePathBar path="~/bulk-select/{file}" note={file === "spec.md" ? "edits sync to spec view" : "worktree file · saved on edit"} />
		</div>
	</div>
</Demo>

<Demo name="FilePathBar" note="note, dirty dot, actions, long path" surface="paper" column>
	<FilePathBar path="~/bulk-select/spec.md" note="edits sync to spec view" />
	<FilePathBar path="~/bulk-select/atlas/apps/web/src/assets/AssetGrid.tsx" note="worktree file · saved on edit" />
	<FilePathBar path="~/bulk-select/atlas/apps/web/src/assets/useAssetSelection.ts" note="unsaved" dirty>
		{#snippet actions()}
			<button type="button" class="rounded-[6px] border-none bg-accent-strong px-[10px] py-[3px] font-sans text-[11px] font-semibold text-white" onclick={() => (lastAction = "save")}>Save</button>
		{/snippet}
	</FilePathBar>
</Demo>

<Demo name="GitCard" note="with commits and PR chip · read-only · empty · without its own commit list" surface="paper" column>
	<GitCard repo="northport/atlas" branch="ctr/bulk-select" additions={84} deletions={12} actionLabel="Push branch" secondaryLabel="Pull" commits={gitCommits} onaction={() => (lastAction = "push branch")} onsecondary={() => (lastAction = "pull")} oncommit={(sha) => (lastAction = `commit ${sha}`)}>
		<DiffLines lines={diff} />
	</GitCard>
	<GitCard repo="northport/atlas" branch="ctr/bulk-select" additions={212} deletions={38} actionLabel="Open PR" actionDisabled commits={gitCommits} pr={{ number: 823, state: "open", url: "https://github.com/northport/atlas/pull/823" }} onaction={() => {}} />
	<GitCard repo="northport/design-system" branch="main · read-only" additions={0} deletions={0} readonly actionLabel="Read-only" commits={[]} onaction={() => {}} />
	<GitCard repo="northport/atlas" branch="ctr/bulk-select" additions={84} deletions={12} actionLabel="Commit" onaction={() => (lastAction = "commit")}>
		<DiffLines lines={diff} />
	</GitCard>
</Demo>

<Demo name="DiffLines" note="plain; with line numbers, hunks, highlighted html and a max height" column>
	<DiffLines lines={diff} />
	<DiffLines lines={numbered} numbers maxHeight={150} />
</Demo>

<Demo name="DiffFileCard" note="open with truncated diff · collapsed · loading · each status" column>
	<DiffFileCard path="apps/web/src/assets/AssetGrid.tsx" status="M" additions={18} deletions={4} open={fileOpen} {truncated} loading={fullLoading} ontoggle={() => (fileOpen = !fileOpen)} ondiscard={() => (lastAction = "discard file")} onloadfull={() => { fullLoading = true; setTimeout(() => { fullLoading = false; truncated = false; }, 900); }}>
		<DiffLines lines={numbered} numbers />
	</DiffFileCard>
	<DiffFileCard path="apps/web/src/assets/useAssetSelection.ts" status="A" additions={66} deletions={0} open={false} ontoggle={() => {}} />
	<DiffFileCard path="apps/web/src/assets/LegacyAssetToolbar.tsx" status="D" additions={0} deletions={41} open loading ontoggle={() => {}} />
	<DiffFileCard path="apps/web/src/users/BulkActionBar.tsx → apps/web/src/shared/BulkActionBar.tsx" status="R" additions={2} deletions={2} open={false} ontoggle={() => {}} />
</Demo>

<Demo name="CommitList" note="uncommitted row, all changes, commits; empty">
	<div class="w-[280px] rounded-[10px] bg-surface p-[6px]">
		<CommitList {commits} selected={commitSel} dirtyCount={3} onselect={(v) => (commitSel = v)} />
	</div>
	<div class="w-[280px] self-start rounded-[10px] bg-surface p-[6px]">
		<CommitList commits={[]} selected="all" dirtyCount={0} onselect={() => {}} />
	</div>
</Demo>

<Demo name="CommitBox" note="empty disables Commit; Ctrl/⌘ + Enter commits; busy; nothing to commit">
	<div class="w-[280px]">
		<CommitBox message={commitMsg} busy={committing} oninput={(v) => (commitMsg = v)} oncommit={() => { committing = true; setTimeout(() => { committing = false; commitMsg = ""; }, 900); }} />
	</div>
	<div class="w-[280px]">
		<CommitBox message="Bulk bar with Undo" busy oninput={() => {}} oncommit={() => {}} />
	</div>
	<div class="w-[280px]">
		<CommitBox message="" placeholder="No changes to commit" disabled oninput={() => {}} oncommit={() => {}} />
	</div>
</Demo>

<Demo name="CodeView" note="plain text; highlighted html with line numbers" column>
	<div class="flex max-h-[220px] rounded-[10px] border border-line bg-surface-2"><CodeView text={code} /></div>
	<div class="flex max-h-[220px] rounded-[10px] border border-line bg-surface-2"><CodeView html={codeHtml} numbers /></div>
</Demo>

<Demo name="ImageViewer" note="placeholder when there is no src; scaled by zoom">
	<div class="flex h-[300px] w-full overflow-hidden rounded-[10px] border border-line">
		<ImageViewer name="bulk-select-sketch.png" {zoom} />
	</div>
</Demo>

<Demo name="ZoomButtons" note="drives the ImageViewer above (50%–300%)">
	<ZoomButtons {zoom} onzoomin={() => (zoom = Math.min(3, zoom + 0.25))} onzoomout={() => (zoom = Math.max(0.5, zoom - 0.25))} />
</Demo>

<Demo name="InstructionsField" note="toolbar formats the selection; paste or drop files; attachment chips; / for commands, @ for files, the mic dictates" column>
	<div class="max-w-[560px]">
		<InstructionsField
			value={instr}
			placeholder="What should this project do? e.g. Add bulk select to the asset grid using the sketch and BulkActionBar. Keep Undo."
			{attachments}
			oninput={(v) => (instr = v)}
			onattach={() => (attachments = [...attachments, { id: `a${Date.now()}`, name: `notes-${attachments.length + 1}.pdf` }])}
			onfiles={(files) => (attachments = [...attachments, ...files.map((f, i) => ({ id: `f${Date.now()}-${i}`, name: f.name }))])}
			onremoveattachment={(id) => (attachments = attachments.filter((a) => a.id !== id))}
			commands={[{ name: "attach", summary: "Attach files from this device" }, { name: "model", summary: "Choose the agent and model" }]}
			files={["apps/web/src/users/BulkActionBar.tsx", "apps/web/src/assets/AssetGrid.tsx", "docs/bulk-select.md"]}
			onmention={(path) => (attachments = [...attachments, { id: `m${Date.now()}`, name: path.split("/").pop()! }])}
			dictation={{ listening: false, supported: true, ontoggle: () => {} }}
		/>
	</div>
	<div class="max-w-[560px]">
		<InstructionsField value="" attachments={[]} oninput={() => {}} onattach={() => {}} onfiles={() => {}} onremoveattachment={() => {}} />
	</div>
</Demo>

<Demo name="SelectionChips" note="removable chips; empty sentence" column>
	<SelectionChips {chips} onremove={(id) => (chips = chips.filter((c) => c.id !== id))} />
	<SelectionChips chips={[]} onremove={() => {}} />
</Demo>

<Demo name="WorktreeChecklist" note="checked rows get the new worktree / read-only switch; a repo from the context is locked on; a repo still cloning is disabled with a note; empty" column>
	<div class="max-w-[560px]"><WorktreeChecklist {repos} ontoggle={toggleRepo} onmode={setMode} /></div>
	<div class="max-w-[560px]"><WorktreeChecklist repos={[]} emptyText="Add a repo block to the workspace to give the project a worktree." ontoggle={() => {}} onmode={() => {}} /></div>
</Demo>

<Demo name="ShareAccessRow" column>
	<div class="max-w-[480px]">
		<ShareAccessRow label="Anyone in Northport">
			<select value={access} onchange={(e) => (access = e.currentTarget.value)} aria-label="Access for anyone in Northport" class="rounded-[6px] border border-line-2 bg-surface-2 px-[8px] py-[5px] text-[12px] text-fg-2">
				<option value="view">Can view</option>
				<option value="edit">Can edit</option>
				<option value="none">No access</option>
			</select>
		</ShareAccessRow>
	</div>
</Demo>

<Demo name="ToggleRow" note="on, off without description" column>
	<div class="flex max-w-[480px] flex-col gap-[12px]">
		<ToggleRow title="Delete project worktrees when done" description="When its pull request is merged, or when you mark the project done. Checkouts with unpushed work are kept; branches stay on the remote." checked={autoDelete} onchange={(v) => (autoDelete = v)} />
		<ToggleRow title="Require review before merge" checked={false} onchange={() => {}} />
	</div>
</Demo>

<Demo name="DangerRow" note="idle and busy" column>
	<div class="flex max-w-[480px] flex-col gap-[12px]">
		<DangerRow title="Archive workspace" description="Stops the runtime; files are kept for the retention period" actionLabel="Archive" busy={archiving} onaction={() => { archiving = true; setTimeout(() => (archiving = false), 900); }} />
		<DangerRow title="Delete project" description="Its worktrees and project shell are removed. Linked blocks stay on the workspace canvas." actionLabel="Deleting" busy onaction={() => {}} />
	</div>
</Demo>

<Demo name="TerminalFrame" note="body; starting; offline with Reconnect; a short notice after copying; attached straight to the runner (direct)" surface="deep">
	<div class="grid w-full grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-[12px]">
		<div class="flex h-[130px] overflow-hidden rounded-[8px] border border-line-dim">
			<TerminalFrame>
				<div class="whitespace-pre-wrap text-fg-4">~/bulk-select $ git status</div>
				<div class="whitespace-pre-wrap">On branch ctr/bulk-select</div>
				<div class="whitespace-pre-wrap">nothing to commit, working tree clean</div>
				<div><span class="text-accent">~/bulk-select $</span></div>
			</TerminalFrame>
		</div>
		<div class="flex h-[130px] overflow-hidden rounded-[8px] border border-line-dim"><TerminalFrame message="Starting shell…" /></div>
		<div class="flex h-[130px] overflow-hidden rounded-[8px] border border-line-dim"><TerminalFrame notice="Copied"><span class="text-fg-4">$ bun test</span></TerminalFrame></div>
		<div class="flex h-[130px] overflow-hidden rounded-[8px] border border-line-dim"><TerminalFrame message="Runner offline" onreconnect={() => (lastAction = "reconnect")} /></div>
		<div class="flex h-[130px] overflow-hidden rounded-[8px] border border-line-dim"><TerminalFrame direct><span class="text-fg-4">~ $ tail -f build.log</span></TerminalFrame></div>
	</div>
</Demo>
