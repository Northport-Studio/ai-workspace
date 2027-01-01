import type { HealthStatus } from "@yard/shared/contract";

/** The dot colour, badge tone and word for a health status, shared by the Checks and Heartbeats views. */
export const HEALTH_LOOK: Record<HealthStatus, { color: string; tone: string; label: string }> = {
	up: { color: "var(--success)", tone: "success", label: "Up" },
	degraded: { color: "var(--warning)", tone: "warning", label: "Degraded" },
	down: { color: "var(--danger)", tone: "danger", label: "Down" },
	unknown: { color: "var(--text-3)", tone: "", label: "No data" },
};

/** How soon a time comes: `now`, `in 4m`, `in 2h`, `in 3d`; `overdue` once past. Empty for no time. */
export function timeUntil(at: string | null, now: number): string {
	const t = Date.parse(at ?? "");
	if (Number.isNaN(t)) return "";
	const s = Math.floor((t - now) / 1000);
	if (s < 0) return "overdue";
	if (s < 60) return "now";
	if (s < 3600) return `in ${Math.floor(s / 60)}m`;
	if (s < 86_400) return `in ${Math.floor(s / 3600)}h`;
	return `in ${Math.floor(s / 86_400)}d`;
}

/** `due in 4m`, `next now`, or `overdue` on its own once the time has passed. */
export function whenText(word: string, at: string | null, now: number): string {
	const until = timeUntil(at, now);
	return until === "overdue" || until === "" ? until : `${word} ${until}`;
}

export const SOURCE_LABEL: Record<"automation" | "flow" | "cron", string> = {
	automation: "Automation",
	flow: "Old flow",
	cron: "Old cron monitor",
};
