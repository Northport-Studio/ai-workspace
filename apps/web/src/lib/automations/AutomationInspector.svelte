<!--
	The selected automation (A57): Pane's `.p-deploy` beside the list with its flow chip, what it does, Run now, a
	test run, Pause, Move, Show in Files; its triggers, owner, where it runs and its button (A61); the step strip;
	and its last 14 runs as a chart with the newest runs listed. Stateless: the page passes `AutomationsState`'s
	selected automation and runs.
-->
<script lang="ts">
	import type { Snippet } from "svelte";
	import type { AutomationRun, AutomationSummary } from "@yard/shared/contract";
	import { automationToolName } from "@yard/shared/contract";
	import { timeAgo } from "@yard/shared";
	import { Alert, Button, Chart, Icon, KeyValue, Skeleton } from "@yard/shared/ui";
	import { HEALTH_LOOK, timeUntil } from "./health.ts";
	import { KIND_ICON, KIND_WORDS, triggerIcon, triggerText } from "./automations.svelte.ts";

	interface Props {
		automation: AutomationSummary;
		runs: readonly AutomationRun[];
		runsLoading?: boolean;
		chart: { x: string[]; seconds: (number | null)[]; failed: number[] };
		busy?: boolean;
		ownerName?: string | null;
		runnerName: string;
		filesHref?: string | null;
		/** The flow editor (A58), for an indexed automation. */
		editHref?: string | null;
		now?: number;
		onrun: () => void;
		ontest: () => void;
		ontoggle: (enabled: boolean) => void;
		onmove: () => void;
		onclose: () => void;
		/** An agent's edits to it, as diff chips (A60). */
		changes?: Snippet;
		/** A run's own page (A66), so each run row opens its steps. */
		runHref?: (run: string) => string;
	}

	let p: Props = $props();

	const RUN_LOOK: Record<AutomationRun["status"], { icon: "circle-check" | "circle-x" | "loader-circle" | "circle-pause" | "circle-dashed" | "octagon-alert"; tone: string; label: string }> = {
		passed: { icon: "circle-check", tone: "p-t-success", label: "Passed" },
		failed: { icon: "circle-x", tone: "p-t-danger", label: "Failed" },
		error: { icon: "octagon-alert", tone: "p-t-danger", label: "Error" },
		running: { icon: "loader-circle", tone: "p-t-info", label: "Running" },
		waiting: { icon: "circle-pause", tone: "p-t-warning", label: "Waiting" },
		stopped: { icon: "circle-dashed", tone: "", label: "Stopped" },
	};
	const STEP_ICON: Record<string, "terminal" | "bot" | "user-lock" | "hourglass" | "git-branch" | "bell" | "zap"> = { script: "terminal", agent: "bot", approval: "user-lock", wait: "hourglass", if: "git-branch", notify: "bell", action: "zap" };
	const STEP_KIND: Record<string, string> = { script: "k-script", agent: "k-agent", notify: "k-notify", action: "k-http", approval: "k-people", wait: "k-trigger", if: "k-format" };

	const a = $derived(p.automation);
	const rows = $derived([
		{ key: "Kind", value: KIND_WORDS[a.kind] },
		{ key: "Triggers", value: a.triggers.length ? a.triggers.map((t) => triggerText({ triggers: [t] })).join(" · ") : "Manual only" },
		{ key: "Next run", value: a.enabled ? timeUntil(a.nextRunAt, p.now ?? Date.now()) || "—" : "Paused" },
		{ key: "Owner", value: p.ownerName ?? "—" },
		{ key: "Runs on", value: p.runnerName },
		...(a.button ? [{ key: "Button", value: `${a.button.label}${a.button.palette ? " · in ⌘K" : ""}` }] : []),
		...(a.button?.agentTool ? [{ key: "Agent tool", value: automationToolName(a), mono: true }] : []),
	]);
	const hasChart = $derived(p.chart.seconds.some((s) => s !== null));
	const dur = (r: AutomationRun) => (r.finishedAt ? `${Math.max(0, Math.round((Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 1000))} s` : "");
</script>

<aside class="p-deploy" aria-label={a.title} data-automation-inspector={a.id}>
	<div class="p-thread-head">
		<Icon name={KIND_ICON[a.kind]} size="md" />{a.title}
		{#if a.health}<span class="p-c3 sub"><span class="p-dot-c" style:--c={HEALTH_LOOK[a.health].color} aria-hidden="true"></span>{HEALTH_LOOK[a.health].label}</span>{/if}
		<span class="close"><button type="button" class="p-ib" aria-label="Close" onclick={p.onclose}><Icon name="x" size="sm" /></button></span>
	</div>
	<div class="p-deploy-body body">
		<div class="p-chips">
			<a class="p-chip" data-type="automation" href={p.filesHref ?? undefined} title={a.path}><Icon name="workflow" size="sm" /><span class="p-chip-id">{a.slug}.flow</span></a>
			{#if a.draft}<span class="p-badge outline">Draft · off</span>{:else}<span class="p-badge {a.enabled ? 'success' : ''}">{a.enabled ? "On" : "Paused"}</span>{/if}
		</div>
		{#if a.description}<p class="p-c2 desc">{a.description}</p>{/if}
		{#if p.changes}{@render p.changes()}{/if}
		{#if !a.indexed}
			<Alert tone="info" title="Not moved to the new engine yet">It runs from its old page until the migration indexes it; Run now and Pause come then.</Alert>
		{/if}

		<div class="p-hstack gap-2 wrap" data-automation-actions>
			<Button variant="primary" size="sm" icon="play" disabled={p.busy || !a.indexed} onclick={p.onrun} data-automation-run-now>{a.inputs.length ? "Run now…" : "Run now"}</Button>
			<Button variant="ghost" size="sm" icon="flask-conical" disabled={p.busy || !a.indexed} onclick={p.ontest} title="Notify steps post only to you">Test run</Button>
			<Button variant="ghost" size="sm" icon={a.enabled ? "circle-pause" : "circle-play"} disabled={p.busy || !a.indexed} onclick={() => p.ontoggle(!a.enabled)}>{a.enabled ? "Pause" : "Resume"}</Button>
			<Button variant="ghost" size="sm" icon="arrow-right-left" disabled={p.busy || !a.indexed} onclick={p.onmove} data-automation-move>Move…</Button>
			{#if p.editHref && a.indexed}<Button variant="ghost" size="sm" icon="pencil" href={p.editHref} data-automation-edit>Edit</Button>{/if}
			{#if p.filesHref}<Button variant="ghost" size="sm" icon="folder-open" href={p.filesHref}>Show in Files</Button>{/if}
		</div>

		<KeyValue {rows} keyWidth={96} />

		<section class="p-vstack gap-2">
			<h3 class="p-field-label">Steps</h3>
			<div class="p-pipe strip" data-automation-steps>
				<div class="p-pstep">
					<span class="p-kind k-trigger"><Icon name={triggerIcon(a)} size="sm" /></span>
					<span class="p-pstep-title">Trigger</span>
					<span class="p-pstep-sub">{triggerText(a)}</span>
				</div>
				{#each a.steps as step (step.id)}
					<div class="p-pstep">
						<span class="p-kind {STEP_KIND[step.type] ?? ''}"><Icon name={STEP_ICON[step.type] ?? "zap"} size="sm" /></span>
						<span class="p-pstep-title">{step.name}</span>
						<span class="p-pstep-sub p-mono">{step.type}</span>
					</div>
				{/each}
			</div>
		</section>

		<section class="p-vstack gap-2">
			<h3 class="p-field-label">Last {Math.max(p.chart.x.length, 1)} runs</h3>
			{#if p.runsLoading && !p.runs.length}
				<Skeleton width="100%" height="96px" />
			{:else if !p.runs.length}
				<p class="p-c3">{a.indexed ? "It has not run yet." : "Its runs are on its old page."}</p>
			{:else}
				{#if hasChart}
					<Chart kind="bar" series={[{ id: "seconds", label: "Seconds", values: p.chart.seconds }]} x={p.chart.x} xFormat={(x) => new Date(x).toLocaleDateString(undefined, { month: "short", day: "numeric" })} yFormat={(v) => `${Math.round(v)} s`} marked={p.chart.failed} markedLabel="failed" height={96} label="How long each of the last runs took" />
				{/if}
				<ul class="p-steps" data-automation-runs>
					{#each p.runs.slice(0, 5) as r (r.id)}
						{@const look = RUN_LOOK[r.status]}
						<li class="p-step">
							<span class="p-step-ic {look.tone}"><Icon name={look.icon} size="sm" /></span>
							<span class="p-step-text">{#if p.runHref}<a class="run-link" href={p.runHref(r.id)} data-automation-run={r.id}>{look.label}{r.test ? " · test" : ""}</a>{:else}{look.label}{r.test ? " · test" : ""}{/if}<span class="p-c3"> · {r.trigger}</span>{#if r.error}<span class="p-c p-t-danger">{r.error}</span>{/if}</span>
							<span class="p-step-time">{timeAgo(r.startedAt, { now: p.now })}{dur(r) ? ` · ${dur(r)}` : ""}</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>
</aside>

<style>
	.run-link {
		color: inherit;
		text-decoration: none;
	}
	.run-link:hover {
		text-decoration: underline;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.sub {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.wrap {
		flex-wrap: wrap;
	}
	.desc {
		margin: 0;
	}
	.strip {
		gap: 4px;
	}
	h3 {
		margin: 0;
	}
</style>
