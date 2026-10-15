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




