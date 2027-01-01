<script lang="ts">
	import PlanSteps from "#lib/docs/demos/PlanSteps.svelte";
	import {
		CriteriaProgress,
		CriterionNote,
		PaperPane,
		PlanBar,
		NextStepBar,
		Status,
		type ViewTab,
	} from "@yard/shared/ui";
	import { BLOCKED, CONFLICT_FILES, DONE_BARS, planAt, planLong, planPhases } from "./ContainerGData.ts";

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
	let groupOpen = $state(true);

	const toolbarTitle = $derived(p.title || "Bulk select");
	const doneBar = $derived(DONE_BARS[p.doneKind as string] ?? DONE_BARS.push!);
	const plan = $derived(p.plan === "done" ? planAt(6, false) : p.plan === "background" ? planAt(5, false) : planAt(2, true));
	const files = $derived(Array.from({ length: Number(p.fileCount ?? 3) }, (_, i) => CONFLICT_FILES[i] ?? `src/file-${i + 1}.ts`));
	const blockedProp = $derived(p.blocked === "blocked" ? BLOCKED : p.blocked === "conflict" ? { ...BLOCKED, count: 1, failures: BLOCKED.failures.slice(1), conflict: true } : undefined);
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
			<CriteriaProgress done={p.pane === "done" ? 3 : p.pane === "conflict" ? 7 : p.pane === "criteria-open" ? 9 : 2} total={p.pane === "done" ? 3 : p.pane === "conflict" ? 13 : p.pane === "criteria-open" ? 10 : 3} />
			{#if p.pane === "working" || p.pane === "background" || p.pane === "done"}
				<PlanSteps meta="Claude Opus, high" steps={p.pane === "working" ? planAt(2, true) : p.pane === "background" ? planAt(5, false) : planAt(6, false)} />
			{/if}
			{@render specDoc()}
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
						<NextStepBar inline head={DONE_BARS["criteria-open"]!.head} text={DONE_BARS["criteria-open"]!.text} tone="ok" actions={DONE_BARS["criteria-open"]!.actions} />
					</div>
				{:else if p.pane === "conflict"}
					<div class="flex flex-col gap-[8px]">
						<NextStepBar inline head={DONE_BARS["criteria-open"]!.head} text={DONE_BARS["criteria-open"]!.text} tone="ok" actions={DONE_BARS["criteria-open"]!.actions} />
					</div>
				{/if}
			{/snippet}
		</PaperPane>
	</div>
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
{:else if kind === "CriterionNote"}
	<p class="m-0 text-(length:--text-sm)/(--lh) text-fg">
		<span aria-hidden="true">☐</span>
		{p.criterion}<CriterionNote reason={p.reason} blocked={blockedProp} expanded={!!expanded} ontoggle={() => (expanded = !expanded)} />
	</p>
{/if}
