<script lang="ts">
	/*
	 * Cycle settings, for every cycle in the workspace: how often cycles start (with the next ones previewed), how a
	 * new cycle is named, what happens to unfinished tasks when a cycle ends, and the phases and dates a new cycle
	 * starts with. A change to the schedule applies from the next cycle on; the running one stays as it is.
	 */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import type { CycleNameStyle, CyclePreview, PhaseTemplate, UnfinishedPolicy } from "@yard/shared/contract";
	import { Button, Icon, IconButton, PageHeader, RadioCard, Select, SettingsSection, TextField } from "@yard/shared/ui";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { PlanState, draftOf, ruleOf, today, type ScheduleDraft } from "#lib/plan/plan.svelte.ts";
	import ScheduleForm from "#lib/plan/ScheduleForm.svelte";

	const session = useSession();
	$effect(() => untrack(() => session.setView("plan")));
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspaceId = $derived(session.workspace?.id ?? "");
	const plan = $derived(workspaceId ? new PlanState(workspaceId) : null);
	$effect(() => {
		const state = plan;
		if (state) untrack(() => void state.load());
	});
	const now = today();
	const canEdit = $derived(session.canEdit);

	let draft = $state<ScheduleDraft>(draftOf(null, now));
	let nameStyle = $state<CycleNameStyle>("number");
	let nextNumber = $state(1);
	let unfinished = $state<UnfinishedPolicy>("roll");
	type Row = PhaseTemplate & { key: number };
	let template = $state<Row[]>([]);
	let seq = 0;
	let filled = $state(false);
	let saving = $state(false);
	let saved = $state(false);

	// Fill the form once, from the saved schedule.
	$effect(() => {
		if (!plan?.loaded || filled) return;
		untrack(() => {
			const view = plan.schedule;
			const s = view?.schedule;
			draft = draftOf(view, now);
			nameStyle = s?.nameStyle ?? "number";
			nextNumber = s?.nextNumber ?? Math.max(1, ...plan.cycles.map((c) => (c.number ?? 0) + 1));
			unfinished = s?.unfinished ?? "roll";
			template = (s?.phaseTemplate ?? []).map((t) => ({ ...t, key: ++seq }));
			filled = true;
		});
	});

	/** The running scheduled cycle stays: the preview starts after it. */
	const running = $derived(plan?.cycles.find((c) => c.scheduled && c.startsOn <= now && now <= c.endsOn) ?? null);
	const lead = $derived<CyclePreview[]>(plan?.schedule?.schedule && running ? [{ name: running.name, startsOn: running.startsOn, endsOn: running.endsOn }] : []);
	const NAME_STYLES = [
		{ value: "number", label: "Cycle and a number" },
		{ value: "dates", label: "The dates" },
	];
	const UNFINISHED: { value: UnfinishedPolicy; label: string; description: string }[] = [
		{ value: "roll", label: "Roll over to the next cycle", description: "Unfinished tasks move on and say where they came from." },
		{ value: "backlog", label: "Move to the backlog", description: "The next cycle starts empty; you plan it again." },
		{ value: "keep", label: "Leave them in the ended cycle", description: "Nothing moves; you move tasks by hand." },
	];

	const add = (kind: PhaseTemplate["kind"]) => (template = [...template, { key: ++seq, kind, name: "", fromDay: 1, ...(kind === "phase" ? { toDay: 1 } : {}) }]);
	const problem = $derived(template.some((t) => !t.name.trim()) ? "Every phase and date needs a name." : template.some((t) => t.kind === "phase" && (t.toDay ?? t.fromDay) < t.fromDay) ? "A phase can't end before it starts." : null);
	async function save() {
		if (!plan || problem) return;
		saving = true;
		const phaseTemplate = template.map(({ key: _, ...t }) => Object.fromEntries(Object.entries({ ...t, name: t.name.trim() }).filter(([, v]) => v !== undefined && v !== "")) as PhaseTemplate);
		saved = await plan.saveSchedule({ rule: ruleOf(draft), nameStyle, unfinished, phaseTemplate, nextNumber });
		saving = false;
	}
	const day = (value: string) => Math.min(400, Math.max(1, Math.round(Number(value)) || 1));
	const NUMBER = "h-8 w-16 rounded-control border border-line bg-bg px-2 text-small text-fg";
</script>

<div class="flex h-full min-h-0 flex-col overflow-auto bg-bg" data-plan-settings-page>
	<PageHeader variant="bar" bold title="Cycle settings" description="For every cycle in this workspace">
		{#snippet action()}
			<Button size="sm" variant="ghost" href={`${base}/plan`} data-plan-settings-back><Icon name="arrow-left" size={14} />Plan</Button>
		{/snippet}
	</PageHeader>

	{#if plan?.error}<p class="mx-6 mt-3 text-small text-danger-text max-sm:mx-4" role="alert">{plan.error}</p>{/if}

	{#if filled}
		<form class="flex max-w-5xl flex-col gap-5 px-6 py-5 max-sm:px-4" onsubmit={(event) => (event.preventDefault(), save())}>
			<SettingsSection layout="field" title="Schedule" description="Cycles start on their own. Change the schedule and it applies from the next cycle on." data-plan-settings-schedule="">
				<ScheduleForm {draft} {nameStyle} firstNumber={lead.length && running?.number ? running.number + 1 : nextNumber} {now} {lead} disabled={!canEdit} onchange={(next) => ((draft = next), (saved = false))} />
			</SettingsSection>

			<SettingsSection layout="field" title="Names" description="How a new cycle is called. You can rename any one of them." data-plan-settings-names="">
				<div class="flex flex-wrap items-center gap-2">
					<Select size="md" label="Name style" hideLabel disabled={!canEdit} value={nameStyle} options={NAME_STYLES} onchange={(value) => ((nameStyle = value as CycleNameStyle), (saved = false))} />
					{#if nameStyle === "number"}
						<span class="text-small text-fg-muted">next is Cycle</span>
						<input type="number" min="1" aria-label="Next cycle number" disabled={!canEdit} class={NUMBER} value={nextNumber} onchange={(event) => ((nextNumber = Math.max(1, Math.round(Number(event.currentTarget.value)) || 1)), (saved = false))} />
					{/if}
				</div>
			</SettingsSection>

			<SettingsSection layout="field" title="Unfinished tasks" description="When a cycle ends with tasks not done." data-plan-settings-unfinished="">
				<div class="flex flex-col gap-1" role="radiogroup" aria-label="Unfinished tasks">
					{#each UNFINISHED as option (option.value)}
						<RadioCard name="plan-unfinished" value={option.value} label={option.label} description={option.description} checked={unfinished === option.value} disabled={!canEdit} onselect={() => ((unfinished = option.value), (saved = false))} />
					{/each}
				</div>
			</SettingsSection>

			<SettingsSection layout="field" title="Phases for new cycles" description="Copied into each new cycle by day of the cycle. A cycle's own phases are edited on the cycle." data-plan-settings-phases="">
				<div class="flex flex-col gap-2">
					{#each template as row, i (row.key)}
						<div class="flex flex-wrap items-center gap-2" data-plan-template-row={row.kind}>
							<TextField size="sm" ariaLabel={row.kind === "phase" ? "Phase name" : "Date name"} placeholder={row.kind === "phase" ? "Build" : "Demo"} class="w-40" disabled={!canEdit} value={row.name} oninput={(value) => ((template[i]!.name = value), (saved = false))} />
							<span class="text-small text-fg-muted">{row.kind === "phase" ? "days" : "day"}</span>
							<input type="number" min="1" max="400" aria-label="From day" disabled={!canEdit} class={NUMBER} value={row.fromDay} onchange={(event) => ((template[i]!.fromDay = day(event.currentTarget.value)), (saved = false))} />
							{#if row.kind === "phase"}
								<span class="text-small text-fg-muted">to</span>
								<input type="number" min="1" max="400" aria-label="To day" disabled={!canEdit} class={NUMBER} value={row.toDay ?? row.fromDay} onchange={(event) => ((template[i]!.toDay = day(event.currentTarget.value)), (saved = false))} />
							{:else}
								<span class="text-small text-fg-muted">at</span>
								<input type="time" aria-label="Time" disabled={!canEdit} class="h-8 w-24 rounded-control border border-line bg-bg px-2 text-small text-fg" value={row.at ?? ""} onchange={(event) => ((template[i]!.at = event.currentTarget.value || undefined), (saved = false))} />
							{/if}
							{#if canEdit}<IconButton label={`Remove ${row.name || "this row"}`} size={28} onclick={() => ((template = template.filter((_, j) => j !== i)), (saved = false))}><Icon name="trash" size={14} /></IconButton>{/if}
						</div>
					{:else}
						<p class="m-0 text-small text-fg-muted">None: new cycles start with no phases or dates.</p>
					{/each}
					{#if canEdit}
						<div class="flex gap-2">
							<Button size="sm" variant="ghost" onclick={() => add("phase")} data-plan-template-add="phase"><Icon name="plus" size={14} />Phase</Button>
							<Button size="sm" variant="ghost" onclick={() => add("point")} data-plan-template-add="point"><Icon name="plus" size={14} />Date</Button>
						</div>
					{/if}
				</div>
			</SettingsSection>

			{#if canEdit}
				<div class="flex items-center gap-3">
					<Button variant="primary" type="submit" loading={saving} disabled={!!problem} data-plan-settings-save>{plan?.schedule?.schedule ? "Save" : "Start cycles"}</Button>
					<Button variant="ghost" href={`${base}/plan`}>Back to Plan</Button>
					{#if problem}<span class="text-small text-danger-text" role="alert">{problem}</span>{:else if saved}<span class="text-small text-fg-muted" role="status">Saved</span>{/if}
				</div>
			{/if}
		</form>
	{/if}
</div>
