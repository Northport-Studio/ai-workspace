<script lang="ts">
	import { plural } from "@yard/shared";
	import type { BlockOf } from "@yard/shared/canvas";
	import { CronBlock } from "@yard/shared/ui";
	import { draftSummary, lastRanLine } from "#lib/monitors/draft-text.ts";
	import { barTone, cronLine, cronStatus, durationText } from "#lib/monitors/format.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"cron">;
	}

	let { canvas, block }: Props = $props();

	const monitors = $derived(canvas.monitors);
	const store = $derived(monitors.store);
	$effect(() => store.use(["cron"]));
	const monitor = $derived(store.cron.find((c) => c.id === block.monitorId));
	const loaded = $derived(store.loaded.has("cron") && !store.errors.cron);
	const done = $derived([...(monitor?.recent ?? [])].reverse());
	const draft = $derived(monitor && !monitor.liveAt ? { summary: draftSummary(cronLine(monitor), monitor.sources, monitors.projectOf(monitor.containerId)), missing: monitor.missing.length, busy: store.turningOn.has(monitor.id) } : null);
	$effect(() => {
		if (monitor?.sources.length) store.checkLinkedFiles();
	});
	const summary = $derived.by(() => {
		if (!done.length) return undefined;
		const late = done.filter((e) => e.slow).length;
		const failed = done.filter((e) => e.status === "failed" || e.status === "stuck").length;
		return `${plural(done.length, "run")}: ${done.length - late - failed} on time${late ? `, ${late} slow` : ""}${failed ? `, ${failed} failed` : ""}`;
	});
</script>

<CronBlock
	name={monitor?.name ?? (block.title || "Cron monitor")}
	status={monitor ? cronStatus(monitor.active ? monitor.status : "paused") : null}
	schedule={monitor ? cronLine(monitor) : undefined}
	lastRun={monitor?.lastPingAt ? lastRanLine(monitor.lastPingAt, monitor.lastDurationMs) : undefined}
	{draft}
	changed={monitor?.liveAt ? monitor.changedCount : 0}
	canEdit={monitors.canEdit}
	onturnon={() => monitors.turnOn(block)}
	ondraft={() => monitors.openDraft(block)}
	onreview={() => monitors.open(block)}
	history={done.map((e) => ({ tone: e.slow && e.status === "succeeded" ? "warn" : barTone(e.status), label: `${e.status}${e.slow ? ", slow" : ""}, ${durationText(e.durationMs)}` }))}
	{summary}
	loading={!store.loaded.has("cron")}
	missing={loaded && !monitor}
/>
