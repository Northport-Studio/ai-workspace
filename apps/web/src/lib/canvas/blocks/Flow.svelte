<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { FlowBlock } from "@yard/shared/ui";
	import { barTone, durationText, flowStatus, runStatus, scheduleLabel, stepStatus, stepTarget } from "#lib/monitors/format.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"flow">;
	}

	let { canvas, block }: Props = $props();

	const monitors = $derived(canvas.monitors);
	const store = $derived(monitors.store);
	$effect(() => store.useFlow(block.monitorId));
	// The environments for its switcher, and the list for its run history.
	$effect(() => store.use(["environments", "flows"]));

	const flow = $derived(store.details.get(block.monitorId));
	const live = $derived(store.live.get(block.monitorId));
	/** While a run is under way its steps come in one by one; otherwise the last run's. */
	const results = $derived(live ? live.steps : (store.lastSteps.get(block.monitorId) ?? []));
	const steps = $derived(
		(flow?.steps ?? []).map((step, i) => {
			const r = results.find((s) => s.stepId === step.id) ?? results.find((s) => !s.stepId && s.index === i);
			return { method: step.method, target: stepTarget(step.url), status: r ? stepStatus(r.status) : live && i === results.length ? { label: "Running", tone: "info" as const } : null, time: r?.responseTimeMs != null ? durationText(r.responseTimeMs) : undefined };
		}),
	);
	const failure = $derived.by(() => {
		if (live) return null;
		const failed = results.find((s) => s.status === "failed" || s.status === "error" || s.status === "timeout");
		if (!failed) return flow?.lastRun?.reason === "runner_offline" ? "The runner was offline: the last run could not tell." : null;
		const check = failed.assertionResults.find((a) => !a.passed);
		if (check?.type === "status_code") return `Step ${failed.index + 1}: expected status ${String(check.expected)}, got ${String(check.actual)}`;
		if (check) return `Step ${failed.index + 1}: ${check.target ?? check.type.replaceAll("_", " ")} did not pass`;
		return `Step ${failed.index + 1}: ${failed.error ?? runStatus(failed.status === "failed" ? "failed" : failed.status === "timeout" ? "timeout" : "error").label}`;
	});
	const listed = $derived(store.flow(block.monitorId));
	const history = $derived((listed?.recent ?? []).map((r) => ({ tone: barTone(r.status), label: `${runStatus(r.status).label}, ${durationText(r.responseTimeMs)}, ${relativeTime(r.at)}` })));
</script>

<FlowBlock
	name={flow?.name ?? (block.title || "Flow")}
	schedule={flow ? scheduleLabel(flow.schedule) : undefined}
	status={flow ? flowStatus(flow, !!live) : null}
	{steps}
	{failure}
	lastRun={flow?.lastRun && !live ? `Last run ${relativeTime(flow.lastRun.startedAt)}, ${durationText(flow.lastRun.durationMs)}` : undefined}
	{history}
	environments={store.environments.map((e) => ({ value: e.id, label: e.name }))}
	environmentId={flow?.environmentId ?? null}
	loading={flow === undefined}
	missing={flow === null}
	running={!!live}
	canEdit={monitors.canEdit}
	onrun={() => monitors.run(block)}
	onenvironment={(id) => monitors.setEnvironment(block, id)}
	onopen={() => monitors.open(block)}
/>
