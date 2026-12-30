<script lang="ts">
	import { IncidentCard, type IncidentCardData, MaintenanceCard, StatusComponentRow } from "@yard/shared/ui";
	import type { DayState } from "@yard/shared/status";

	let {
		kind = "StatusComponentRow",
		state = "operational",
		incidentStatus = "identified",
		impact = "major",
		allUpdates = false,
		maintenance = "in progress",
	}: { kind?: string; state?: string; incidentStatus?: string; impact?: string; allUpdates?: boolean; maintenance?: string } = $props();

	const today = Date.parse("2026-10-09T00:00:00Z");
	const day = (i: number) => new Date(today - (89 - i) * 86_400_000).toISOString().slice(0, 10);
	const days = (bad: Record<number, DayState>): { date: string; state: DayState }[] => Array.from({ length: 90 }, (_, i) => ({ date: day(i), state: bad[i] ?? (i < 60 ? "nodata" : "operational") }));
	const components = [
		{ id: "stc_api", name: "API" },
		{ id: "stc_web", name: "Website" },
	];
	const incident = $derived<IncidentCardData>({
		id: "inc_1",
		title: "Checkout requests failing",
		status: incidentStatus as IncidentCardData["status"],
		impact: impact as IncidentCardData["impact"],
		componentIds: ["stc_api"],
		startedAt: "2026-10-09T09:12:00Z",
		resolvedAt: incidentStatus === "resolved" ? "2026-10-09T11:05:00Z" : null,
		updates: [
			{ id: "u2", status: incidentStatus as IncidentCardData["status"], body: "A configuration change on the payments gateway caused the errors. We are rolling it back.", createdAt: "2026-10-09T09:40:00Z" },
			{ id: "u1", status: "investigating", body: "Checkout requests are failing for some customers.", createdAt: "2026-10-09T09:12:00Z" },
		],
	});
	const windows: Record<string, { startsAt: string; endsAt: string; active: boolean }> = {
		"in progress": { startsAt: "2026-10-09T08:00:00Z", endsAt: "2026-10-09T10:00:00Z", active: true },
		scheduled: { startsAt: "2030-01-12T02:00:00Z", endsAt: "2030-01-12T03:00:00Z", active: false },
		completed: { startsAt: "2026-10-01T02:00:00Z", endsAt: "2026-10-01T02:30:00Z", active: false },
	};
</script>

{#if kind === "StatusComponentRow"}
	<!-- As wide as a status page's list, so the 90 days read as bars rather than a grey smear. -->
	<div class="w-full max-w-[720px] rounded-(--r-3) border border-line bg-(--panel) px-5 py-4">
		<StatusComponentRow name="API" description="Public REST API" state={state as "operational"} days={days(state === "operational" ? {} : { 70: "degraded", 84: "down", 89: state as DayState })} uptime30d={state === "unknown" ? null : 99.62} uptime90d={state === "unknown" ? null : 99.62} />
	</div>
{:else if kind === "IncidentCard"}
	<div class="rounded-(--r-3) border border-line bg-(--panel)">
		<IncidentCard {incident} {components} {allUpdates} href={allUpdates ? undefined : "#IncidentCard"} />
	</div>
{:else}
	<div class="rounded-(--r-3) border border-line bg-(--panel)">
		<MaintenanceCard maintenance={{ title: "Database upgrade", body: "Writes may be slow for a few minutes.", componentIds: ["stc_api"], ...windows[maintenance]! }} {components} />
	</div>
{/if}
