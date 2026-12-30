<script lang="ts">
	import { timeAgo } from "@yard/shared";
	import type { HealthCheckView } from "@yard/shared/contract";
	import { HEALTH_LOOK, SOURCE_LABEL, whenText } from "./health.ts";

	/**
	 * The health checks (decision 3: a flow with a health block yields a status). Stateless: the list comes in, Run
	 * and the switch go out. Old flows and cron monitors show until cut-over, marked with where they come from.
	 */
	let {
		checks,
		now = Date.now(),
		busy = null,
		onrun,
		ontoggle,
	}: {
		checks: HealthCheckView[];
		now?: number;
		busy?: string | null;
		onrun?: (check: HealthCheckView) => void;
		ontoggle?: (check: HealthCheckView, enabled: boolean) => void;
	} = $props();
</script>

<section class="p-list lined" aria-label="Health checks">
	<div class="p-list-head">
		<span class="p-row-title">Health checks</span>
		<span class="p-c3">{checks.length}</span>
	</div>
	{#each checks as check (check.id)}
		{@const look = HEALTH_LOOK[check.enabled ? check.health : "unknown"]}
		<div class="p-row tall" class:is-disabled={busy === check.id}>
			<span class="p-dot-c" style:--c={look.color} aria-label={look.label}></span>
			<div class="p-row-main">
				<span>{check.title}</span>
				<span class="p-row-sub">
					{check.schedule ?? "Manual"} · {check.steps} {check.steps === 1 ? "step" : "steps"}{check.lastRunAt ? ` · ran ${timeAgo(check.lastRunAt, { now })}` : " · not run yet"}
				</span>
			</div>
			{#if check.source !== "automation"}<span class="p-badge outline">{SOURCE_LABEL[check.source]}</span>{/if}
			{#if !check.enabled}
				<span class="p-badge">Paused</span>
			{:else}
				<span class="p-badge {look.tone}">{look.label}</span>
			{/if}
			{#if check.alerting}<span class="p-badge danger">Alerting</span>{/if}
			<span class="p-row-meta">{check.enabled ? whenText("next", check.nextRunAt, now) : ""}</span>
			{#if check.source === "automation"}
				<span class="p-row-actions">
					<button type="button" class="p-btn sm ghost" disabled={busy === check.id} onclick={() => onrun?.(check)}>Run</button>
					<button type="button" class="p-btn sm ghost" disabled={busy === check.id} onclick={() => ontoggle?.(check, !check.enabled)}>{check.enabled ? "Pause" : "Resume"}</button>
				</span>
			{/if}
		</div>
	{:else}
		<div class="p-empty">
			<div class="p-empty-title">No health checks</div>
			<div class="p-empty-text">Add a Health block to a flow, or import a curl command or an OpenAPI file, and it shows here.</div>
		</div>
	{/each}
</section>
