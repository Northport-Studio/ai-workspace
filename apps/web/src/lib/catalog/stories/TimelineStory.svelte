<script lang="ts">
	// F26: deploys and incidents over a day. The window and the selection are kept here, as the host would keep them.
	import { Timeline, type TimelineEvent, type TimelineLane, type TimelineRange } from "@yard/shared/ui";

	interface Props {
		live?: boolean;
	}

	let { live = true }: Props = $props();

	const H = 3_600_000;
	const t0 = Date.UTC(2026, 11, 29, 6);

	const lanes: TimelineLane[] = [
		{ id: "deploy", label: "Deploys" },
		{ id: "checks", label: "Checks" },
		{ id: "incidents", label: "Incidents" },
	];
	const ranges: TimelineRange[] = [
		{ id: "d1", lane: "deploy", start: t0 + 1 * H, end: t0 + 1.5 * H, tone: "success", label: "web 4.12" },
		{ id: "d2", lane: "deploy", start: t0 + 5 * H, end: t0 + 6 * H, tone: "danger", label: "api 2.3 (rolled back)" },
		{ id: "i1", lane: "incidents", start: t0 + 5.2 * H, end: t0 + 7 * H, tone: "warning", label: "Elevated 5xx" },
	];
	const events: TimelineEvent[] = [
		{ id: "e1", lane: "checks", at: t0 + 2 * H, tone: "success", label: "Smoke passed" },
		{ id: "e2", lane: "checks", at: t0 + 5.4 * H, tone: "danger", label: "Checkout failed" },
		{ id: "e3", lane: "checks", at: t0 + 8 * H, tone: "success", label: "Recovered" },
		{ id: "e4", lane: "deploy", at: t0 + 9 * H, label: "Config change" },
	];

	let win = $state({ start: t0, end: t0 + 10 * H }); // ui-state: catalog demo
	let selected = $state(""); // ui-state: catalog demo
	const label = $derived([...events, ...ranges].find((i) => i.id === selected)?.label);
</script>

<div class="flex w-[760px] flex-col gap-2">
	<Timeline
		{lanes}
		{events}
		{ranges}
		start={win.start}
		end={win.end}
		now={live ? t0 + 8.5 * H : undefined}
		{selected}
		label="Release day"
		onZoom={(start, end) => (win = { start, end })}
		onSelect={(id) => (selected = id)}
	/>
	<span class="text-(length:--text-sm)/(--lh) text-(--text-3)">{label ? `Selected: ${label}.` : "Arrows move between items, Enter selects, + and - zoom, 0 fits all."}</span>
</div>
