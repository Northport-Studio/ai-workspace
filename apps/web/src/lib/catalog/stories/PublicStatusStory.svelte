<script lang="ts">
	import type { PublicComponent, PublicIncident, PublicStatusPage } from "@yard/shared/contract";
	import PublicStatusView from "#lib/status/PublicStatusView.svelte";

	let { state: mode = "degraded", width = 760 }: { state?: string; width?: number } = $props();

	const now = Date.parse("2026-12-30T12:00:00Z");
	const at = (min: number) => new Date(now + min * 60_000).toISOString();
	const day = (n: number) => new Date(now - n * 86_400_000).toISOString().slice(0, 10);

	/** 90 days, oldest first; `bad` maps days back to a state. */
	const days = (bad: Record<number, "degraded" | "down">, since = 90): PublicComponent["days"] =>
		Array.from({ length: 90 }, (_, i) => {
			const back = 89 - i;
			return { date: day(back), state: back >= since ? "nodata" : (bad[back] ?? "operational") };
		});

	const down = $derived(mode !== "operational");
	const components = $derived<PublicComponent[]>([
		{ id: "c_api", name: "API", description: "The public REST API", state: down ? "degraded" : "operational", uptime30d: 99.82, uptime90d: 99.91, days: days({ 0: "degraded", 12: "down", 40: "degraded" }) },
		{ id: "c_web", name: "Dashboard", description: null, state: "operational", uptime30d: 100, uptime90d: 99.98, days: days({ 33: "degraded" }) },
		{ id: "c_hooks", name: "Webhooks", description: "Deliveries to your endpoints", state: "operational", uptime30d: 100, uptime90d: 100, days: days({}, 60) },
	]);
	const open = $derived<PublicIncident[]>(
		down
			? [{ id: "inc_1", title: "Slow API responses", status: "monitoring", impact: "minor", componentIds: ["c_api"], startedAt: at(-95), resolvedAt: null, updates: [{ id: "u2", status: "monitoring", body: "We rolled back the change that slowed the API. Response times are back to normal; we are watching them.", createdAt: at(-20) }, { id: "u1", status: "investigating", body: "Some API requests take longer than usual.", createdAt: at(-95) }], postmortem: null }]
			: [],
	);
	const recent: PublicIncident[] = [{ id: "inc_0", title: "Webhook deliveries delayed", status: "resolved", impact: "minor", componentIds: ["c_hooks"], startedAt: at(-3 * 1440), resolvedAt: at(-3 * 1440 + 42), updates: [{ id: "u0", status: "resolved", body: "Deliveries caught up. Nothing was lost.", createdAt: at(-3 * 1440 + 42) }], postmortem: null }];
	const data = $derived<PublicStatusPage>({
		page: { slug: "northport", title: "Northport", description: "Live status of Northport's services", url: "https://northport.dev/status", subscriptionsEnabled: true },
		state: down ? "degraded" : "operational",
		message: down ? "API is degraded." : null,
		updatedAt: at(-1),
		components,
		incidents: open,
		recent: mode === "quiet" ? [] : recent,
		maintenance: down ? [{ id: "m1", title: "Database upgrade", body: "A few seconds of read-only time.", componentIds: ["c_api"], startsAt: at(2 * 1440), endsAt: at(2 * 1440 + 30), active: false }] : [],
	});
	let email = $state(""); // ui-state: the story's own subscribe field
</script>

<div class="p-site frame" style:width="{width}px">
	<PublicStatusView {data} historyHref="#" feedHref="#" incidentHref={() => "#"} {email} onemail={(v) => (email = v)} onsubscribe={() => {}} />
</div>

<style>
	.frame {
		box-sizing: border-box;
		max-width: 100%;
		padding: 32px 16px 48px;
		background: var(--panel);
	}
</style>
