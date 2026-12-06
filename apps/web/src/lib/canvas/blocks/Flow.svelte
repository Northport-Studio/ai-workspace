<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { FlowBlock } from "@yard/shared/ui";
	import { barTone, durationText, flowStatus, runStatus, scheduleLabel, stepStatus, stepTarget } from "#lib/monitors/format.ts";
	import { draftSummary } from "#lib/monitors/draft-text.ts";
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
		if (!failed) return flow?.lastRun?.reason === "runner_offline" ? "The computer was offline: the last run could not tell." : null;
		const check = failed.assertionResults.find((a) => !a.passed);
		if (check?.type === "status_code") return `Step ${failed.index + 1}: expected status ${String(check.expected)}, got ${String(check.actual)}`;
		if (check) return `Step ${failed.index + 1}: ${check.target ?? check.type.replaceAll("_", " ")} did not pass`;
		return `Step ${failed.index + 1}: ${failed.error ?? runStatus(failed.status === "failed" ? "failed" : failed.status === "timeout" ? "timeout" : "error").label}`;
	});
	const listed = $derived(store.flow(block.monitorId));
	// A draft says what it is and where it came from instead of its pipeline.
	const draft = $derived(
		flow && !flow.liveAt
			? { summary: draftSummary(`${flow.steps.length} ${flow.steps.length === 1 ? "step" : "steps"}, ${scheduleLabel(flow.schedule).toLowerCase()}`, flow.sources, monitors.projectOf(flow.containerId)), missing: flow.missing.length, busy: store.turningOn.has(flow.id) }
			: null,
	);
	// A tab with monitor blocks asks for the repositories its linked files are in to be fetched (throttled).
	$effect(() => {
		if (flow?.sources.length) store.checkLinkedFiles();
	});
	const history = $derived((listed?.recent ?? []).map((r) => ({ tone: barTone(r.status), label: `${runStatus(r.status).label}, ${durationText(r.responseTimeMs)}, ${relativeTime(r.at)}` })));
</script>

<FlowBlock
	name={flow?.name ?? (block.title || "Flow")}
	{draft}
	changed={flow?.liveAt ? flow.changedCount : 0}
	onturnon={() => monitors.turnOn(block)}
	ondraft={() => monitors.openDraft(block)}
	onreview={() => monitors.open(block)}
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
