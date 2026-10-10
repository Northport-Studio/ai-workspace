<script lang="ts">
	import { IncidentCard, type IncidentCardData, MaintenanceCard, StatusBanner, StatusComponentRow } from "@yard/shared/ui";
	import type { DayState } from "@yard/shared/status";
	import Demo from "../Demo.svelte";

	const today = Date.parse("2026-10-09T00:00:00Z");
	const day = (i: number) => new Date(today - (89 - i) * 86_400_000).toISOString().slice(0, 10);
	/** Runs are kept 30 days by default: older days have no data. */
	const days = (bad: Record<number, DayState>): { date: string; state: DayState }[] => Array.from({ length: 90 }, (_, i) => ({ date: day(i), state: bad[i] ?? (i < 60 ? "nodata" : "operational") }));
	const components = [
		{ id: "stc_api", name: "API" },
		{ id: "stc_web", name: "Website" },
	];
	const incident: IncidentCardData = {
		id: "inc_1",
		title: "Checkout requests failing",
		status: "identified",
		impact: "major",
		componentIds: ["stc_api"],
		startedAt: "2026-10-09T09:12:00Z",
		resolvedAt: null,
		updates: [
			{ id: "u2", status: "identified", body: "A configuration change on the payments gateway caused the errors. We are rolling it back.", createdAt: "2026-10-09T09:40:00Z" },
			{ id: "u1", status: "investigating", body: "Checkout requests are failing for some customers.", createdAt: "2026-10-09T09:12:00Z" },
		],
	};
	const resolved: IncidentCardData = { ...incident, id: "inc_2", title: "Slow search", status: "resolved", impact: "minor", componentIds: [], resolvedAt: "2026-10-08T11:05:00Z", startedAt: "2026-10-08T10:20:00Z", updates: [{ id: "u3", status: "resolved", body: "Search is fast again.", createdAt: "2026-10-08T11:05:00Z" }] };
</script>

<Demo name="StatusBanner" note="the sentence at the top of a public status page: the worst component, as a word with its tone" column>
	<StatusBanner state="operational" />
	<StatusBanner state="degraded" />
	<StatusBanner state="down" />
	<StatusBanner state="maintenance" />
	<StatusBanner state="unknown" />
</Demo>

<Demo name="StatusComponentRow" note="a component with its state and 90 days of checks (the last 30 on a phone); days before the run retention have no data" column>
	<div class="rounded-panel border border-line bg-surface px-5 py-4">
		<StatusComponentRow name="API" description="Public REST API" state="operational" days={days({ 70: "degraded", 84: "down" })} uptime30d={99.62} uptime90d={99.62} />
	</div>
	<div class="rounded-panel border border-line bg-surface px-5 py-4">
		<StatusComponentRow name="Website" state="degraded" days={days({ 89: "degraded" })} uptime30d={99.98} uptime90d={99.98} />
	</div>
	<div class="rounded-panel border border-line bg-surface px-5 py-4">
		<StatusComponentRow name="Nightly export" state="unknown" days={days({})} uptime30d={null} uptime90d={null} />
	</div>
</Demo>

<Demo name="IncidentCard" note="an open incident with its latest update and a link to its page; on the incident's page every update shows" column>
	<div class="divide-y divide-line rounded-panel border border-line bg-surface">
		<IncidentCard {incident} {components} href="#IncidentCard" />
		<IncidentCard incident={resolved} {components} href="#IncidentCard" />
	</div>
	<div class="rounded-panel border border-line bg-surface">
		<IncidentCard {incident} {components} allUpdates />
	</div>
</Demo>

<Demo name="MaintenanceCard" note="a maintenance window in progress, scheduled, or completed" column>
	<div class="divide-y divide-line rounded-panel border border-line bg-surface">
		<MaintenanceCard maintenance={{ title: "Database upgrade", body: "Writes may be slow for a few minutes.", componentIds: ["stc_api"], startsAt: "2026-10-09T08:00:00Z", endsAt: "2026-10-09T10:00:00Z", active: true }} {components} />
		<MaintenanceCard maintenance={{ title: "Network maintenance", body: null, componentIds: [], startsAt: "2030-01-12T02:00:00Z", endsAt: "2030-01-12T03:00:00Z", active: false }} {components} />
		<MaintenanceCard maintenance={{ title: "Certificate rotation", body: null, componentIds: ["stc_web"], startsAt: "2026-10-01T02:00:00Z", endsAt: "2026-10-01T02:30:00Z", active: false }} {components} />
	</div>
</Demo>
