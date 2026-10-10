/**
 * An incident's timeline for the team (ported from Internalize's timeline.ts): failures, alerts, updates and the
 * recovery, in cause-before-effect order with duplicates removed. Internal only; never on a public page.
 */

export type TimelineSource = "flow_failure" | "cron_failure" | "cron_stuck" | "alert" | "incident_update" | "recovery";

export interface TimelineEvent {
	at: string;
	source: TimelineSource;
	title: string;
	detail: string | null;
	monitorKey: string | null;
}

/** Events on the same instant: the failure first, then the alert it caused, then what people wrote, then recovery. */
const SOURCE_ORDER: Record<TimelineSource, number> = { flow_failure: 0, cron_failure: 0, cron_stuck: 0, alert: 1, incident_update: 3, recovery: 4 };

const dedupeKey = (e: TimelineEvent) => `${e.at}|${e.source}|${e.monitorKey ?? ""}|${e.title}`;

export function buildTimeline(events: TimelineEvent[]): TimelineEvent[] {
	const sorted = [...events].sort((a, b) => {
		const time = new Date(a.at).getTime() - new Date(b.at).getTime();
		if (time !== 0) return time;
		const source = SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source];
		if (source !== 0) return source;
		return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
	});
	const seen = new Set<string>();
	return sorted.filter((e) => {
		const key = dedupeKey(e);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/**
 * Every monitor that ever joined an auto-incident. `autoMonitorKeys` holds the ones still failing (a recovery takes
 * its key out); the internal note is append-only (`flow:<id> (name)` per line), so both together are complete.
 */
export function contributingMonitorKeys(incident: { autoMonitorKeys: string[]; internalNote: string | null }): string[] {
	const keys = new Set(incident.autoMonitorKeys);
	for (const line of (incident.internalNote ?? "").split("\n")) {
		const match = line.match(/^((?:flow|cron):[^\s(]+)/);
		if (match) keys.add(match[1]!);
	}
	return [...keys];
}
