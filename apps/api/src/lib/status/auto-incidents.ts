import type { AlertInput } from "../monitors/alerts.ts";

/**
 * Auto-incidents (ported from Internalize's auto-incidents.ts): when a monitor that belongs to a component of a page
 * starts alerting, the page gets one incident, or the alert folds into the page's open auto-incident started within
 * the merge window, so several monitors failing together make one incident, not several. When every monitor of the
 * incident recovered, resolving it is proposed; a person confirms (it is never resolved automatically).
 *
 * The decisions here are pure; `Status.onAlert` reads and writes the rows.
 */

export const MERGE_WINDOW_MS = 30 * 60_000;

/** failing / failed / late / stuck mean down; recovered is a recovery; slow and the runner's own events are ignored. */
export function alertKind(event: AlertInput["event"]): "down" | "recovery" | null {
	if (event === "failing" || event === "failed" || event === "late" || event === "stuck") return "down";
	if (event === "recovered") return "recovery";
	return null;
}

export const monitorKey = (kind: "flow" | "cron", id: string) => `${kind}:${id}`;

/** For the team only (the incident's internal note): which monitor fired. Never in public copy. */
export const monitorNote = (kind: "flow" | "cron", id: string, name: string) => `${kind}:${id} (${name})`;

export interface OpenAutoIncident {
	id: string;
	startedAt: Date;
	autoMonitorKeys: string[];
}

/**
 * A down alert: nothing to do when an open auto-incident already holds this monitor; fold into the newest open
 * auto-incident started within the merge window; otherwise open a new one.
 */
export function planFailure(open: OpenAutoIncident[], key: string, now: Date): { action: "skip"; incidentId: string } | { action: "merge"; incidentId: string } | { action: "open" } {
	const holding = open.find((i) => i.autoMonitorKeys.includes(key));
	if (holding) return { action: "skip", incidentId: holding.id };
	const recent = open.filter((i) => now.getTime() - i.startedAt.getTime() < MERGE_WINDOW_MS).sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
	return recent[0] ? { action: "merge", incidentId: recent[0].id } : { action: "open" };
}

/** A recovery: the open auto-incident holding this monitor loses it; with none left, resolving is proposed. */
export function planRecovery(open: OpenAutoIncident[], key: string): { incidentId: string; remaining: string[]; allRecovered: boolean } | null {
	const holding = open.find((i) => i.autoMonitorKeys.includes(key));
	if (!holding) return null;
	const remaining = holding.autoMonitorKeys.filter((k) => k !== key);
	return { incidentId: holding.id, remaining, allRecovered: remaining.length === 0 };
}

// Public copy: component names only. It becomes the incident's title and updates, which a published incident shows
// on the page and emails to subscribers, so a monitor's own name never goes in.

const componentLabel = (names: string[]) => (names.length === 0 ? "A monitored component" : names.join(", "));

export function autoTitle(componentNames: string[]): string {
	if (componentNames.length === 0) return "Service disruption";
	if (componentNames.length === 1) return `${componentNames[0]} is having problems`;
	return `Problems with ${componentNames.join(", ")}`;
}

export function autoBody(componentNames: string[]): string {
	if (componentNames.length === 0) return "A monitored component started failing its checks. We are looking into it.";
	return componentNames.length === 1 ? `${componentNames[0]} started failing its checks. We are looking into it.` : `${componentNames.join(", ")} started failing their checks. We are looking into it.`;
}

export function mergeUpdateBody(componentNames: string[]): string {
	return `${componentLabel(componentNames)} ${componentNames.length === 1 ? "is" : "are"} also affected.`;
}

export function recoveryUpdateBody(componentNames: string[], allRecovered: boolean): string {
	const subject = componentLabel(componentNames);
	const verb = componentNames.length === 1 ? "has" : "have";
	return allRecovered ? `${subject} ${verb} recovered. Every check is passing again; we are confirming before we resolve this incident.` : `${subject} ${verb} recovered.`;
}
