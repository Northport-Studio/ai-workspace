<!--
	One automation run (A66): its status, trigger, when and how long; Stop for a live run and Approve for one that
	waits; then each step of the flow with its outcome, how long it took and its error, and the steps it has not
	reached. Stateless: the run page passes `RunDetailState`'s fields. It is one column, so it fits a phone.
-->
<script lang="ts">
	import type { AutomationRun } from "@yard/shared/contract";
	import { timeAgo } from "@yard/shared";
	import { Alert, Button, Icon, KeyValue, Skeleton } from "@yard/shared/ui";
	import type { RunStepRow } from "./run-detail.svelte.ts";

	interface Props {
		run: AutomationRun | null;
		/** The automation's title, when it could be read. */
		title?: string | null;
		steps: readonly RunStepRow[];
		elapsed: string;
		loading?: boolean;
		error?: string | null;
		busy?: "stop" | "resume" | null;
		live?: boolean;
		canResume?: boolean;
		runnerName?: string | null;
		now?: number;
		onstop: () => void;
		onresume: () => void;
	}

	let p: Props = $props();

	type IconName = "circle-check" | "circle-x" | "loader-circle" | "circle-pause" | "circle-dashed" | "octagon-alert" | "timer" | "skip-forward" | "circle";
	const LOOK: Record<RunStepRow["status"] | AutomationRun["status"], { icon: IconName; tone: string; label: string }> = {
		passed: { icon: "circle-check", tone: "p-t-success", label: "Passed" },
		failed: { icon: "circle-x", tone: "p-t-danger", label: "Failed" },
		error: { icon: "octagon-alert", tone: "p-t-danger", label: "Error" },
		timeout: { icon: "timer", tone: "p-t-warning", label: "Timed out" },
		skipped: { icon: "skip-forward", tone: "", label: "Skipped" },
		running: { icon: "loader-circle", tone: "p-t-info", label: "Running" },
		waiting: { icon: "circle-pause", tone: "p-t-warning", label: "Waiting" },
		stopped: { icon: "circle-dashed", tone: "", label: "Stopped" },
		pending: { icon: "circle", tone: "p-c3", label: "Not reached" },
	};
	const BADGE: Record<AutomationRun["status"], string> = { passed: "success", failed: "danger", error: "danger", running: "accent", waiting: "warning", stopped: "outline" };

	const r = $derived(p.run);
	const rows = $derived(
		r
			? [
					{ key: "Trigger", value: r.trigger },
					{ key: "Started", value: timeAgo(r.startedAt, { now: p.now }) },
					{ key: r.finishedAt ? "Took" : "Running for", value: p.elapsed || "—" },
					...(p.runnerName ? [{ key: "Runs on", value: p.runnerName }] : []),
					{ key: "Run", value: r.id, mono: true },
				]
			: [],
	);
</script>

<div class="run" data-run-detail>
	{#if p.loading && !r}
		<Skeleton width="100%" height="160px" />
	{:else if p.error && !r}
		<Alert tone="danger" title="The run could not be read">{p.error}</Alert>
	{:else if r}
		<section class="p-card head">
			<div class="p-hstack gap-2 top">
				<span class="{LOOK[r.status].tone}"><Icon name={LOOK[r.status].icon} /></span>
				<div class="grow">
					<div class="name">{p.title ?? "Automation run"}</div>
					<div class="p-c3">{LOOK[r.status].label}{r.test ? " · test run" : ""}</div>
				</div>
				<span class="p-badge {BADGE[r.status]}" data-run-status={r.status}>{LOOK[r.status].label}</span>
			</div>
			{#if r.status === "waiting" && r.waitingFor}
				<Alert tone="warning" title="Waiting">{r.waitingFor}</Alert>
			{/if}
			{#if r.error}
				<Alert tone="danger" title="What went wrong">{r.error}</Alert>
			{/if}
			<KeyValue {rows} />
			{#if p.live || p.canResume}
				<div class="p-hstack gap-2 acts">
					{#if p.canResume}<Button variant="primary" size="sm" icon="check" loading={p.busy === "resume"} disabled={!!p.busy} onclick={p.onresume} data-run-resume>Approve</Button>{/if}
					{#if p.live}<Button size="sm" icon="square" loading={p.busy === "stop"} disabled={!!p.busy} onclick={p.onstop} data-run-stop>Stop</Button>{/if}
				</div>
			{/if}
		</section>

		<section>
			<h2 class="p-field-label">Steps</h2>
			{#if !p.steps.length}
				<p class="p-c3">No step has run yet.</p>
			{:else}
				<ol class="p-steps" data-run-steps>
					{#each p.steps as s (s.id)}
						{@const look = LOOK[s.status]}
						<li class="p-step" data-run-step={s.status}>
							<span class="p-step-ic {look.tone}"><Icon name={look.icon} size="sm" /></span>
							<span class="p-step-text">
								{s.name}<span class="p-c3"> · {s.type}</span>
								<span class="p-c {s.degraded ? 'p-t-warning' : 'p-c3'}">{s.degraded ? "Passed, degraded" : look.label}{s.note ? ` · ${s.note}` : ""}</span>
								{#if s.error}<span class="p-c p-t-danger err">{s.error}</span>{/if}
							</span>
							{#if s.took}<span class="p-step-time">{s.took}</span>{/if}
						</li>
					{/each}
				</ol>
			{/if}
		</section>
	{/if}
</div>

<style>
	.run {
		display: flex;
		flex-direction: column;
		gap: 14px;
		max-width: 720px;
	}
	.head {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 14px;
	}
	.top {
		align-items: center;
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.name {
		font-weight: 600;
	}
	.acts {
		flex-wrap: wrap;
	}
	.err {
		white-space: pre-wrap;
		word-break: break-word;
	}
	h2 {
		margin: 0 0 6px;
	}
</style>
