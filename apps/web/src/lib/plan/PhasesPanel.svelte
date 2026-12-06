<script lang="ts">
	/*
	 * A cycle's phases (a date range) and dates (a day, with or without a time), in the side panel: add, rename,
	 * reorder (drag the grip, or Alt+↑/↓ on it) and remove. "Use these for every new cycle" also saves them as the
	 * schedule's template, by day of the cycle.
	 */
	import { untrack } from "svelte";
	import type { CycleDto, Phase } from "@yard/shared/contract";
	import { addDays, toTemplate } from "@yard/shared/plan";
	import { Button, Checkbox, Icon, IconButton, SidePanel, TextField, cx } from "@yard/shared/ui";

	interface Props {
		cycle: CycleDto;
		/** A schedule exists, so there is a template to save into. */
		hasSchedule: boolean;
		onsave: (phases: Phase[], saveAsTemplate: boolean) => Promise<boolean>;
		onclose: () => void;
	}
	let { cycle, hasSchedule, onsave, onclose }: Props = $props();

	type Row = Phase & { key: string };
	let seq = 0;
	const keyed = (p: Phase): Row => ({ ...p, key: `k${++seq}` });
	// The panel edits a copy of the phases it opened with.
	const start = untrack(() => cycle.phases);
	let phases = $state<Row[]>(start.filter((p) => p.kind === "phase").map(keyed));
	let points = $state<Row[]>(start.filter((p) => p.kind === "point").map(keyed));
	let template = $state(false);
	let saving = $state(false);
	let dragging = $state<{ kind: Phase["kind"]; index: number } | null>(null);

	const listOf = (kind: Phase["kind"]) => (kind === "phase" ? phases : points);
	function setList(kind: Phase["kind"], rows: Row[]) {
		if (kind === "phase") phases = rows;
		else points = rows;
	}
	function move(kind: Phase["kind"], from: number, to: number) {
		const rows = [...listOf(kind)];
		if (to < 0 || to >= rows.length || from === to) return;
		const [row] = rows.splice(from, 1);
		rows.splice(to, 0, row!);
		setList(kind, rows);
	}
	const remove = (kind: Phase["kind"], index: number) => setList(kind, listOf(kind).filter((_, i) => i !== index));
	function add(kind: Phase["kind"]) {
		const last = listOf(kind).at(-1);
		const from = kind === "phase" ? (last?.to && last.to < cycle.endsOn ? addDays(last.to, 1) : cycle.startsOn) : cycle.endsOn;
		setList(kind, [...listOf(kind), { key: `k${++seq}`, id: `n${Date.now().toString(36)}${seq}`, kind, name: "", from, ...(kind === "phase" ? { to: from } : {}) }]);
	}

	const rows = $derived([...phases, ...points]);
	const problem = $derived(rows.some((r) => !r.name.trim()) ? "Every phase and date needs a name." : phases.some((p) => p.to && p.to < p.from) ? "A phase can't end before it starts." : null);
	const clean = $derived(rows.map(({ key: _, ...p }): Phase => ({ ...p, name: p.name.trim(), ...(p.kind === "point" && !p.at ? { at: undefined } : {}) })));
	const summary = $derived(
		toTemplate(clean.filter((p) => p.name), { startsOn: cycle.startsOn, endsOn: cycle.endsOn })
			.map((t) => (t.kind === "phase" ? `${t.name} on days ${t.fromDay}–${t.toDay}` : `${t.name} on day ${t.fromDay}${t.at ? ` at ${t.at}` : ""}`))
			.join(", "),
	);
	async function save() {
		if (problem) return;
		saving = true;
		const ok = await onsave(
			clean.map((p) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== "")) as Phase),
			template,
		);
		saving = false;
		if (ok) onclose();
	}
	const DATE = "h-8 rounded-control border border-line bg-bg px-2 text-small text-fg";
</script>

{#snippet list(kind: Phase["kind"])}
	{@const items = listOf(kind)}
	<div class="flex flex-col gap-2" role="list">
		{#each items as row, i (row.key)}
			<div
				class={cx("flex items-center gap-2", dragging?.kind === kind && dragging.index === i && "opacity-50")}
				role="listitem"
				ondragover={(event) => dragging?.kind === kind && event.preventDefault()}
				ondrop={(event) => {
					event.preventDefault();
					if (dragging?.kind === kind) move(kind, dragging.index, i);
					dragging = null;
				}}
				data-plan-phase-row={kind}
			>
				<button
					type="button"
					class="flex h-8 w-4 flex-none cursor-grab items-center justify-center text-fg-muted hover:text-fg"
					aria-label={`Move ${row.name || "this row"} (Alt+↑ or Alt+↓)`}
					draggable="true"
					ondragstart={(event) => {
						dragging = { kind, index: i };
						event.dataTransfer?.setData("text/plain", row.name);
					}}
					ondragend={() => (dragging = null)}
					onkeydown={(event) => {
						if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
						event.preventDefault();
						move(kind, i, i + (event.key === "ArrowUp" ? -1 : 1));
					}}><Icon name="grip" size={14} /></button
				>
				<TextField size="sm" ariaLabel={kind === "phase" ? "Phase name" : "Date name"} placeholder={kind === "phase" ? "Build" : "Demo"} class="min-w-0 flex-1" value={row.name} oninput={(value) => (items[i]!.name = value)} />
				<input type="date" aria-label={kind === "phase" ? "From" : "Day"} class={DATE} min={cycle.startsOn} max={cycle.endsOn} bind:value={items[i]!.from} />
				{#if kind === "phase"}
					<span class="text-small text-fg-muted">–</span>
					<input type="date" aria-label="To" class={DATE} min={row.from} max={cycle.endsOn} bind:value={items[i]!.to} />
				{:else}
					<input type="time" aria-label="Time" class={cx(DATE, "w-24")} bind:value={items[i]!.at} />
				{/if}
				<IconButton label={`Remove ${row.name || "this row"}`} size={28} onclick={() => remove(kind, i)}><Icon name="trash" size={14} /></IconButton>
			</div>
		{/each}
		<button type="button" class="flex items-center gap-1.5 self-start px-1 py-1 text-small text-fg-muted hover:text-fg" onclick={() => add(kind)} data-plan-add-phase={kind}><Icon name="plus" size={14} />{kind === "phase" ? "Phase" : "Date"}</button>
	</div>
{/snippet}

<SidePanel title={`Phases · ${cycle.name}`} description="Name the parts of this cycle and the moments that matter. They show on the cycle's bar; none are built in." {onclose} data={{ "data-plan-phases": "" }}>
	<section class="flex flex-col gap-2">
		<h3 class="m-0 text-body font-semibold">Phases <span class="text-small font-normal text-fg-muted">a date range</span></h3>
		{@render list("phase")}
	</section>
	<section class="flex flex-col gap-2">
		<h3 class="m-0 text-body font-semibold">Dates <span class="text-small font-normal text-fg-muted">a moment, with or without a time</span></h3>
		{@render list("point")}
	</section>
	{#if hasSchedule && cycle.kind === "cycle"}
		<div class="flex flex-col gap-1 border-t border-line pt-3">
			<label class="flex items-center gap-2 text-body">
				<Checkbox checked={template} label="Use these for every new cycle" onchange={(next) => (template = next)} />
				Use these for every new cycle
			</label>
			<p class="m-0 pl-6 text-small text-fg-muted">{summary ? `Saved by day of the cycle: ${summary}.` : "New cycles start with no phases."} Change them in Cycle settings.</p>
		</div>
	{/if}
	{#if problem && rows.length}<p class="m-0 text-small text-danger-text" role="alert">{problem}</p>{/if}

	{#snippet foot()}
		<Button size="sm" variant="primary" disabled={!!problem} loading={saving} onclick={save} data-plan-phases-save>Save</Button>
		<Button size="sm" variant="ghost" onclick={onclose}>Cancel</Button>
	{/snippet}
</SidePanel>
