<script lang="ts">
	import type { HealthCheckView, HealthStatus, HeartbeatView } from "@yard/shared/contract";
	import ChecksView from "#lib/automations/ChecksView.svelte";
	import HealthSummary from "#lib/automations/HealthSummary.svelte";
	import HeartbeatsView from "#lib/automations/HeartbeatsView.svelte";

	let { kind = "ChecksView", state = "mixed", empty = false }: { kind?: string; state?: string; empty?: boolean } = $props();

	const now = Date.parse("2026-10-09T12:00:00Z");
	const at = (min: number) => new Date(now + min * 60_000).toISOString();
	const health = (h: HealthStatus): HealthStatus => (state === "all up" ? "up" : h);

	const checks = $derived<HealthCheckView[]>([
		{ id: "aut_api", source: "automation", title: "API answers", health: health("up"), enabled: true, schedule: "every 5m", lastRunAt: at(-3), nextRunAt: at(2), steps: 1, alerting: false },
		{ id: "aut_checkout", source: "automation", title: "Checkout flow", health: health("down"), enabled: true, schedule: "every 15m", lastRunAt: at(-9), nextRunAt: at(6), steps: 4, alerting: state !== "all up" },
		{ id: "flw_search", source: "flow", title: "Search is fast", health: health("degraded"), enabled: true, schedule: "every 1h", lastRunAt: at(-40), nextRunAt: at(20), steps: 2, alerting: false },
		{ id: "aut_docs", source: "automation", title: "Docs site", health: "unknown", enabled: false, schedule: null, lastRunAt: null, nextRunAt: null, steps: 1, alerting: false },
	]);
	const heartbeats = $derived<HeartbeatView[]>([
		{ id: "mon_backup", source: "cron", title: "Nightly backup", health: health("degraded"), state: state === "all up" ? "healthy" : "late", enabled: true, schedule: "0 2 * * *", lastPingAt: at(-26 * 60), dueAt: at(-90), pingUrl: "https://yard.example/ping/png_example" },
		{ id: "aut_import", source: "automation", title: "Orders import", health: "up", state: "healthy", enabled: true, schedule: "every 1h", lastPingAt: at(-12), dueAt: at(48), pingUrl: "https://yard.example/ping/png_example2" },
		{ id: "aut_report", source: "automation", title: "Weekly report", health: "unknown", state: "new", enabled: true, schedule: "0 9 * * 1", lastPingAt: null, dueAt: null, pingUrl: "https://yard.example/ping/png_example3" },
	]);
	const overall = $derived<HealthStatus>(state === "all up" ? "up" : "down");
	const message = $derived(state === "all up" ? null : "Checkout flow is down.");
</script>

<div style="width: 100%; min-width: 0; display: flex; flex-direction: column; gap: 12px">
	{#if kind === "HealthSummary"}
		<HealthSummary {overall} {message} checks={checks.length} heartbeats={heartbeats.length} />
	{:else if kind === "HeartbeatsView"}
		<HeartbeatsView heartbeats={empty ? [] : heartbeats} {now} />
	{:else}
		<ChecksView checks={empty ? [] : checks} {now} />
	{/if}
</div>
