<script lang="ts">
	import { timeAgo } from "@yard/shared";
	import type { HeartbeatView } from "@yard/shared/contract";
	import { HEALTH_LOOK, SOURCE_LABEL, whenText } from "./health.ts";

	/**
	 * Heartbeats: a job pings its URL, and a ping that does not come in time turns it late (degraded), then failed
	 * (down). Stateless: the list comes in, Copy URL and the switch go out.
	 */
	let {
		heartbeats,
		now = Date.now(),
		busy = null,
		oncopy,
		ontoggle,
	}: {
		heartbeats: HeartbeatView[];
		now?: number;
		busy?: string | null;
		oncopy?: (heartbeat: HeartbeatView) => void;
		ontoggle?: (heartbeat: HeartbeatView, enabled: boolean) => void;
	} = $props();

	const STATE_LABEL: Record<HeartbeatView["state"], string> = { new: "Waiting for a ping", healthy: "On time", late: "Late", stuck: "Running long", failed: "Missed", paused: "Paused" };
</script>

<section class="p-list lined" aria-label="Heartbeats">
	<div class="p-list-head">
		<span class="p-row-title">Heartbeats</span>
		<span class="p-c3">{heartbeats.length}</span>
	</div>
	{#each heartbeats as beat (beat.id)}
		{@const look = HEALTH_LOOK[beat.enabled ? beat.health : "unknown"]}
		<div class="p-row tall" class:is-disabled={busy === beat.id}>
			<span class="p-dot-c" style:--c={look.color} aria-label={look.label}></span>
			<div class="p-row-main">
				<span>{beat.title}</span>
				<span class="p-row-sub">
					{beat.schedule ?? "No schedule"} · {beat.lastPingAt ? `last ping ${timeAgo(beat.lastPingAt, { now })}` : "no ping yet"}
				</span>
			</div>
			{#if beat.source !== "automation"}<span class="p-badge outline">{SOURCE_LABEL[beat.source]}</span>{/if}
			<span class="p-badge {beat.enabled ? look.tone : ''}">{beat.enabled ? STATE_LABEL[beat.state] : "Paused"}</span>
			<span class="p-row-meta">{beat.enabled ? whenText("due", beat.dueAt, now) : ""}</span>
			<span class="p-row-actions">
				{#if beat.pingUrl}<button type="button" class="p-btn sm ghost" onclick={() => oncopy?.(beat)}>Copy ping URL</button>{/if}
				{#if beat.source === "automation"}
					<button type="button" class="p-btn sm ghost" disabled={busy === beat.id} onclick={() => ontoggle?.(beat, !beat.enabled)}>{beat.enabled ? "Pause" : "Resume"}</button>
				{/if}
			</span>
		</div>
	{:else}
		<div class="p-empty">
			<div class="p-empty-title">No heartbeats</div>
			<div class="p-empty-text">Give an automation a heartbeat trigger and have your job call its ping URL when it finishes.</div>
		</div>
	{/each}
</section>
