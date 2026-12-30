<script lang="ts">
	import PlanSteps from "#lib/docs/demos/PlanSteps.svelte";
	import ConflictNotice from "#lib/project/ConflictNotice.svelte";
	import OpenCriteria from "#lib/project/OpenCriteria.svelte";
	import {
		Button,
		CriteriaProgress,
		CriterionNote,
		ListSection,
		PaperPane,
		PlanBar,
		ResourceRow,
		ProjectSpecSummary,
		NextStepBar,
		SpecSkeleton,
		Status,
		type ViewTab,
	} from "@yard/shared/ui";
	import { BLOCKED, CONFLICT_FILES, DONE_BARS, OPEN_ITEMS, OPEN_MANY, planAt, planLong, planPhases } from "./ContainerGData.ts";

	type A = Record<string, any>;
	let p: A = $props();
	const kind = $derived<string>(p.kind ?? "ContainerToolbar");

	let tab = $state("canvas");
	const TABS: ViewTab[] = [
		{ id: "canvas", label: "Canvas", key: "1" },
		{ id: "spec", label: "Spec", key: "2" },
		{ id: "files", label: "Files", key: "3" },
		{ id: "git", label: "Git", key: "4" },
	];
	let note = $state("None");
	let expanded = $state<boolean | null>(null);
	$effect(() => {
		expanded = p.expanded ?? false;
	});
	let sectionsOpen = $state({ spec: true, worktrees: true });
	let groupOpen = $state(true);

	const toolbarTitle = $derived(p.title || "Bulk select");
	const doneBar = $derived(DONE_BARS[p.doneKind as string] ?? DONE_BARS.push!);
	const plan = $derived(p.plan === "done" ? planAt(6, false) : p.plan === "background" ? planAt(5, false) : planAt(2, true));
	const specSteps = $derived(String(p.steps ?? "").split(",").map((s: string) => s.trim()).filter(Boolean));
	const files = $derived(Array.from({ length: Number(p.fileCount ?? 3) }, (_, i) => CONFLICT_FILES[i] ?? `src/file-${i + 1}.ts`));
	const blockedProp = $derived(p.blocked === "blocked" ? BLOCKED : p.blocked === "conflict" ? { ...BLOCKED, count: 1, failures: BLOCKED.failures.slice(1), conflict: true } : undefined);
	const criteria = $derived(
		p.summary === "progress"
			? [{ text: "Shift-click selects a range of assets", done: true }, { text: "Delete asks once and offers Undo for 10 seconds", done: true }, { text: "Moving keeps the selection", done: false }]
			: [{ text: "Shift-click selects a range of assets", done: false }, { text: "Delete asks once and offers Undo for 10 seconds", done: false }],
	);
	const baselines = $derived(p.baseline ? [{ repo: "atlas", branch: "main", sha: "a1b2c3d4e5", count: 14 }] : undefined);
	const ticks = $derived(p.ticks ? [{ text: "Bulk select works with shift", commits: { atlas: "3f2a1c9e0b7d" } }, { text: "Unit tests cover the range", commits: { atlas: "3f2a1c9e0b7d" } }] : undefined);
	const lastCheck = $derived(
		p.check === "passed"
			? { command: "bun run check", ok: true, exitCode: 0, commits: { atlas: "3f2a1c9e0b7d" } }
			: p.check === "failed"
				? { command: "bun test e2e/assets.test.ts", ok: false, exitCode: 1, commits: { atlas: "8c1d07a44f21" } }
				: undefined,
	);
</script>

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

{#snippet actionBar()}
	{@const state = p.state ?? "done"}
	<NextStepBar inline
		where="project/bulk-select into main"
		head={state === "draft" ? undefined : state === "working" ? "Agent working" : state === "needs-input" ? "Needs your input" : doneBar.head}
		text={state === "draft" ? "Nothing is built until you start." : state === "working" ? p.stepText : state === "needs-input" ? "Answer the agent's questions in the chat." : doneBar.text}
		working={state === "working"}
		failing={!!p.failing}
		tone={state === "done" ? "ok" : state === "needs-input" ? "warn" : "default"}
		busy={!!p.busy}
		actions={state === "draft" ? [{ id: "discard", label: "Discard" }, { id: "start", label: "Start work", primary: true }] : state === "working" ? [{ id: "stop", label: "Stop", danger: true }] : state === "needs-input" ? [{ id: "stop", label: "Stop", danger: true }, { id: "answer", label: "Answer the agent", primary: true }] : doneBar.actions}
		onaction={(id) => (note = id)}
	/>
{/snippet}

{#if kind === "PaperPane"}
	<div class="h-[520px] w-[420px] max-w-full">
		<PaperPane path="~/bulk-select/spec.md" class="h-[520px] rounded-(--r-3)">
			{#if p.pane === "creating"}
				<SpecSkeleton />
			{:else}
				<CriteriaProgress done={p.pane === "done" ? 3 : p.pane === "conflict" ? 7 : p.pane === "criteria-open" ? 9 : 2} total={p.pane === "done" ? 3 : p.pane === "conflict" ? 13 : p.pane === "criteria-open" ? 10 : 3} />
				{#if p.pane === "working" || p.pane === "background" || p.pane === "done"}
					<PlanSteps meta="Claude Opus, high" steps={p.pane === "working" ? planAt(2, true) : p.pane === "background" ? planAt(5, false) : planAt(6, false)} />
				{/if}
				{@render specDoc()}
			{/if}
			{#snippet footer()}
				{#if p.pane === "draft"}
					<NextStepBar inline text="Nothing is built until you start." actions={[{ id: "discard", label: "Discard" }, { id: "start", label: "Start work", primary: true }]} />
				{:else if p.pane === "working"}
					<NextStepBar inline head="Agent working" text="Step 3 of 6: selection state and shift-range" working actions={[{ id: "stop", label: "Stop", danger: true }]} />
				{:else if p.pane === "background"}
					<NextStepBar inline head="Agent working" text="e2e: 42 of 118, 6 min" working actions={[{ id: "stop", label: "Stop", danger: true }]} />
				{:else if p.pane === "done"}
					<NextStepBar inline head={DONE_BARS.push!.head} text={DONE_BARS.push!.text} tone="ok" actions={DONE_BARS.push!.actions} />
				{:else if p.pane === "criteria-open"}
					<div class="flex flex-col gap-[8px]">
						<OpenCriteria open={1} total={10} items={OPEN_ITEMS.slice(0, 1)} drafts={1} onreview={() => {}} oncontinue={() => {}} onaccept={() => {}} />
						<NextStepBar inline head={DONE_BARS["criteria-open"]!.head} text={DONE_BARS["criteria-open"]!.text} tone="ok" actions={DONE_BARS["criteria-open"]!.actions} />
					</div>
				{:else if p.pane === "conflict"}
					<div class="flex flex-col gap-[8px]">
						<ConflictNotice title="atlas #823 conflicts with main" files={CONFLICT_FILES} expanded={!!expanded} ontoggle={(v) => (expanded = v)} onresolve={() => {}} />
						<OpenCriteria open={6} total={13} items={OPEN_MANY} onreview={() => {}} oncontinue={() => {}} onaccept={() => {}} />
						<NextStepBar inline head={DONE_BARS["criteria-open"]!.head} text={DONE_BARS["criteria-open"]!.text} tone="ok" actions={DONE_BARS["criteria-open"]!.actions} />
					</div>
				{/if}
			{/snippet}
		</PaperPane>
	</div>
{:else if kind === "SpecSkeleton"}
	<div class="w-[420px] max-w-full"><SpecSkeleton title={p.title || undefined} line={p.line || undefined} steps={specSteps} /></div>
{:else if kind === "CriteriaProgress"}
	<!-- The bar is flex-1: it needs a width to draw in. -->
	<div class="w-[420px] max-w-full"><CriteriaProgress done={Number(p.done)} total={Number(p.total)} {baselines} {ticks} {lastCheck} /></div>
{:else if kind === "PlanBar"}
	<div class="flex w-[420px] max-w-full flex-col gap-2">
		<PlanBar done={Number(p.done)} active={Number(p.active)} total={Number(p.total)} unit={p.unit || undefined} warn={!!p.warn} legend={!!p.legend} size={p.size} />
	</div>
{:else if kind === "NextStepBar"}
	<div class="w-full">{@render actionBar()}</div>
	<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Last action: {note}</span>
{:else if kind === "ProjectSpecSummary"}
	<div class="w-[460px] max-w-full overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
		{#if p.summary === "loading"}
			<ProjectSpecSummary title="" loading />
		{:else if p.summary === "error"}
			<ProjectSpecSummary title={p.title} error="spec.md cannot be opened right now: the computer is offline." />
		{:else if p.summary === "empty"}
			<ProjectSpecSummary title={p.title} empty="The spec is empty. Open it and write what should be built." onopen={() => (note = "open spec")} />
		{:else}
			<ProjectSpecSummary title={p.title} goal={p.goal} {criteria} more="3 more criteria and a plan in 4 steps." onopen={() => (note = "open spec")}>
				{#if p.summary === "progress"}<div class="pt-2"><CriteriaProgress done={3} total={5} /></div>{/if}
			</ProjectSpecSummary>
		{/if}
	</div>
{:else if kind === "ProjectSections"}
	<div class="flex w-full max-w-[860px] flex-col gap-4" data-project-sections>
		<ListSection label="Spec" count={p.state === "done" ? "5 of 5 criteria" : p.state === "draft" ? "0 of 5 criteria" : "3 of 5 criteria"} open={sectionsOpen.spec} ontoggle={() => (sectionsOpen = { ...sectionsOpen, spec: !sectionsOpen.spec })}>
			{#if p.state === "draft"}
				<ProjectSpecSummary title="Add bulk select to the asset library" goal="People select a batch of assets, then delete them or move them to a folder. Reuse the bulk action bar from the users table, and offer Undo after a delete." criteria={[{ text: "Shift-click selects a range of assets", done: false }, { text: "Delete asks once and offers Undo for 10 seconds", done: false }]} more="3 more criteria and a plan in 4 steps." onopen={() => (note = "open spec")} />
				<NextStepBar inline text="Nothing is built until you start." actions={[{ id: "discard", label: "Discard" }, { id: "start", label: "Start work", primary: true }]} onaction={(id) => (note = id)} />
			{:else if p.state === "working"}
				<ProjectSpecSummary title="Add bulk select to the asset library" criteria={[{ text: "Shift-click selects a range of assets", done: true }, { text: "Delete asks once and offers Undo for 10 seconds", done: true }]} more="3 more criteria and a plan in 4 steps." onopen={() => (note = "open spec")}>
					<div class="pt-2"><CriteriaProgress done={3} total={5} /></div>
				</ProjectSpecSummary>
				<NextStepBar inline head="Agent working" text="Step 3 of 4: bulk bar with Undo" working actions={[{ id: "stop", label: "Stop", danger: true }]} onaction={(id) => (note = id)} />
			{:else if p.state === "needs-input"}
				<ProjectSpecSummary title="Add bulk select to the asset library" onopen={() => (note = "open spec")} />
				<NextStepBar inline head="Needs your input" tone="warn" text="Answer the agent's questions in the chat." actions={[{ id: "stop", label: "Stop", danger: true }]} onaction={(id) => (note = id)} />
			{:else}
				<ProjectSpecSummary title="Add bulk select to the asset library" onopen={() => (note = "open spec")}>
					<div class="pt-2"><CriteriaProgress done={5} total={5} /></div>
				</ProjectSpecSummary>
				<NextStepBar inline head={DONE_BARS.review!.head} text={DONE_BARS.review!.text} tone="ok" actions={DONE_BARS.review!.actions} onaction={(id) => (note = id)} />
			{/if}
		</ListSection>
		<ListSection label="Worktrees" count="1 of 2 writable" open={sectionsOpen.worktrees} ontoggle={() => (sectionsOpen = { ...sectionsOpen, worktrees: !sectionsOpen.worktrees })}>
			<ResourceRow variant="section" icon="git-branch" label="northport/atlas" mono meta="ctr/bulk-select-for-assets" metaMono aside={["No changes yet", "No pull request"]}>{#snippet trailing()}<a href="#ProjectSections" class="text-accent-text underline underline-offset-2">Git</a>{/snippet}</ResourceRow>
			<ResourceRow variant="section" icon="lock" label="northport/design-tokens" mono meta="Read-only, on main">{#snippet trailing()}<Button variant="secondary" size="sm">Make writable</Button>{/snippet}</ResourceRow>
		</ListSection>
		<ListSection label="Context" count="2 linked" open ontoggle={() => {}}>
			<ResourceRow variant="section" tag="Note" label="Bulk select in the asset library" aside={["On Dev, tab Context", "Alex, 20 minutes ago"]} onopen={() => {}} />
			<ResourceRow variant="section" tag="Link" label="Support thread #4471" aside={["On Dev, tab Context", "support.northport.dev"]} onopen={() => {}} />
		</ListSection>
		{#if p.noRepo}
			<ListSection label="Worktrees" count="No repository" open ontoggle={() => {}}>
				<p class="m-0 px-4 py-3 text-(length:--text-md)/(--lh) text-(--text-2)">No repository is attached: the agent works in this project's own files.</p>
			</ListSection>
		{/if}
	</div>
{:else if kind === "CriterionNote"}
	<p class="m-0 text-(length:--text-sm)/(--lh) text-fg">
		<span aria-hidden="true">☐</span>
		{p.criterion}<CriterionNote reason={p.reason} blocked={blockedProp} expanded={!!expanded} ontoggle={() => (expanded = !expanded)} />
	</p>
{/if}
