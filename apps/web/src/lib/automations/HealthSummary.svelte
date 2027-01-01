<script lang="ts">
	import type { HealthStatus } from "@yard/shared/contract";
	import { HEALTH_LOOK } from "./health.ts";

	/** What a status page made of the project's checks shows: the worst status, and a message when one is not up. */
	let { overall, message, checks, heartbeats }: { overall: HealthStatus; message: string | null; checks: number; heartbeats: number } = $props();

	const tone = $derived(overall === "up" ? "success" : overall === "degraded" ? "warning" : overall === "down" ? "danger" : "info");
	const title = $derived(overall === "up" ? "All checks are up" : overall === "unknown" ? "No results yet" : overall === "down" ? "Something is down" : "Something is slow");
</script>

<div class="p-alert {tone}" role="status">
	<span class="p-dot-c" style:--c={HEALTH_LOOK[overall].color} aria-hidden="true"></span>
	<div class="p-alert-body">
		<div class="p-alert-title">{title}</div>
		<div class="p-alert-text">{message ?? `${checks} ${checks === 1 ? "check" : "checks"} and ${heartbeats} ${heartbeats === 1 ? "heartbeat" : "heartbeats"}.`}</div>
	</div>
</div>
