<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { CronBlock } from "@yard/shared/ui";
	import { barTone, cronLine, cronStatus, durationText } from "#lib/monitors/format.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"cron">;
	}

	let { canvas, block }: Props = $props();

	const store = $derived(canvas.monitors.store);
	$effect(() => store.use(["cron"]));
	const monitor = $derived(store.cron.find((c) => c.id === block.monitorId));
	const loaded = $derived(store.loaded.has("cron") && !store.errors.cron);
	const done = $derived([...(monitor?.recent ?? [])].reverse());
	const last = $derived(monitor?.recent.find((e) => e.finishedAt));
	const summary = $derived.by(() => {
		if (!done.length) return undefined;
		const late = done.filter((e) => e.slow).length;
		const failed = done.filter((e) => e.status === "failed" || e.status === "stuck").length;
		return `${done.length} runs: ${done.length - late - failed} on time${late ? `, ${late} slow` : ""}${failed ? `, ${failed} failed` : ""}`;
	});
</script>

<CronBlock
	name={monitor?.name ?? (block.title || "Cron monitor")}
	status={monitor ? cronStatus(monitor.active ? monitor.status : "paused") : null}
	schedule={monitor ? cronLine(monitor) : undefined}
	lastPing={monitor?.lastPingAt ? `Last ping ${relativeTime(monitor.lastPingAt)}${last?.durationMs != null ? `, took ${durationText(last.durationMs)}` : ""}` : undefined}
	history={done.map((e) => ({ tone: e.slow && e.status === "succeeded" ? "warn" : barTone(e.status), label: `${e.status}${e.slow ? ", slow" : ""}, ${durationText(e.durationMs)}` }))}
	{summary}
	loading={!store.loaded.has("cron")}
	missing={loaded && !monitor}
/>
