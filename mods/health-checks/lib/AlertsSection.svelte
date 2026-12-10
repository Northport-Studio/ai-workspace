<script lang="ts">
	import { Button, EmptyState, Select, Status, Toggle } from "@yard/shared/ui";
	import { relativeTime } from "@yard/web/lib/workspace/time.ts";
	import type { MonitorsViewState } from "@yard/web/lib/monitors/view.svelte.ts";

	interface Props {
		view: MonitorsViewState;
		canEdit: boolean;
	}

	let { view, canEdit }: Props = $props();
	const store = $derived(view.store);
	const KIND = { email: "Email", webhook: "Webhook", slack: "Slack", discord: "Discord" } as const;
	const EVENT: Record<string, { label: string; tone: "ok" | "warn" | "danger" | "info" | "neutral" }> = {
		failing: { label: "Failing", tone: "danger" },
		recovered: { label: "Recovered", tone: "ok" },
		late: { label: "Late", tone: "warn" },
		failed: { label: "Failed", tone: "danger" },
		stuck: { label: "Stuck", tone: "danger" },
		slow: { label: "Slow", tone: "warn" },
		runner_offline: { label: "Computer offline", tone: "warn" },
		runner_online: { label: "Computer back", tone: "ok" },
	};
</script>

<div class="flex flex-col gap-8" data-monitors-alerts>
	<section class="flex flex-col gap-3">
		<div class="flex flex-col gap-1">
			<h2 class="m-0 text-h3 font-semibold">Channels</h2>
			<p class="m-0 text-small text-fg-muted">Everyone with access gets alerts in the app, and by email when they chose to. Channels send them on as well: a webhook, Slack, Discord or one more email address.</p>
		</div>
		{#if !store.loaded.has("channels")}
			<p class="m-0 text-body text-fg-muted">Loading…</p>
		{:else if store.channels.length === 0}
			<p class="m-0 text-body text-fg-muted">No channels yet.</p>
		{:else}
			<ul class="m-0 flex list-none flex-col p-0">
				{#each store.channels as channel (channel.id)}
					<li class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-3" data-channel={channel.name}>
						<span class="flex min-w-[200px] flex-1 flex-col">
							<span class="text-body font-medium text-fg">{channel.name}</span>
							<span class="truncate text-small text-fg-muted">{KIND[channel.kind]}{channel.target ? `, ${channel.target}` : ""}</span>
						</span>
						{#if canEdit}
							<span class="flex items-center gap-2 text-small text-fg"><Toggle checked={channel.enabled} label="Send to {channel.name}" onchange={(on) => view.setChannelEnabled(channel, on)} />{channel.enabled ? "On" : "Off"}</span>
							<Button variant="secondary" size="sm" loading={view.testing === channel.id} onclick={() => view.testChannel(channel)}>Send test</Button>
							<Button variant="ghost" size="sm" onclick={() => view.deleteChannel(channel)}>Remove</Button>
						{:else}
							<Status label={channel.enabled ? "On" : "Off"} tone={channel.enabled ? "ok" : "neutral"} />
						{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="flex flex-col gap-3">
		<h2 class="m-0 text-h3 font-semibold">Recent alerts</h2>
		{#if view.alerts.length === 0}
			<EmptyState>No alerts yet. A flow alerts after the failed runs its settings say, and once more when it recovers.</EmptyState>
		{:else}
			<ul class="m-0 flex list-none flex-col p-0">
				{#each view.alerts.slice(0, 50) as alert (alert.id)}
					{@const word = EVENT[alert.event] ?? { label: alert.event, tone: "neutral" as const }}
					<li class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line py-2.5 text-small">
						<Status label={word.label} tone={word.tone} />
						<span class="font-medium text-fg">{alert.monitorName}</span>
						<span class="min-w-0 flex-1 text-fg-muted">{alert.message}</span>
						<span class="text-fg-muted">{relativeTime(alert.createdAt)}</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	{#if view.settings}
		<section class="flex max-w-[480px] flex-col gap-2">
			<h2 class="m-0 text-h3 font-semibold">Run history</h2>
			<Select
				label="Keep runs for"
				value={String(view.settings.runRetentionDays)}
				options={[7, 14, 30, 90, 365].map((d) => ({ value: String(d), label: `${d} days` }))}
				disabled={!canEdit}
				onchange={(v) => view.setRetention(Number(v))}
			/>
		</section>
	{/if}
</div>
