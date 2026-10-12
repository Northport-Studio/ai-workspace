/**
 * What a public status page says, shared by the API's server-rendered HTML (apps/api/src/lib/status/page.ts) and the
 * web app's Svelte pages (apps/web/src/routes/(status)), so both say the same thing. Pure: no I/O, no clock unless
 * passed in. Status is always a word with its tone, never a colour alone (docs/design/README.md).
 */

export type ComponentState = "operational" | "degraded" | "down" | "maintenance" | "unknown";
/** A day on the uptime bar: a component state, or no runs that day (runs are kept per the workspace's retention). */
export type DayState = Exclude<ComponentState, "unknown"> | "nodata";
export type IncidentStatus = "investigating" | "identified" | "monitoring" | "resolved";
export type IncidentImpact = "none" | "minor" | "major" | "critical";
/** The tones of `Status.svelte`: green ok, yellow waiting, red failed, blue info, grey neutral. */
export type Tone = "ok" | "warn" | "danger" | "info" | "neutral";

export interface View {
	label: string;
	tone: Tone;
}

/** The icon (from `packages/shared/ui/icons.ts`) that goes with a tone, next to its word. */
export const TONE_ICON: Record<Tone, "check-circle" | "alert" | "x-circle" | "clock" | "circle"> = {
	ok: "check-circle",
	warn: "alert",
	danger: "x-circle",
	info: "clock",
	neutral: "circle",
};

export const COMPONENT_STATE: Record<ComponentState, View> = {
	operational: { label: "Operational", tone: "ok" },
	degraded: { label: "Degraded", tone: "warn" },
	down: { label: "Down", tone: "danger" },
	maintenance: { label: "Maintenance", tone: "info" },
	unknown: { label: "No data", tone: "neutral" },
};

export const DAY_STATE: Record<DayState, View> = {
	operational: { label: "No problems", tone: "ok" },
	degraded: { label: "Some checks failed", tone: "warn" },
	down: { label: "Down", tone: "danger" },
	maintenance: { label: "Maintenance", tone: "info" },
	nodata: { label: "No data", tone: "neutral" },
};

/** The sentence at the top of the page. */
export const OVERALL: Record<ComponentState, View> = {
	operational: { label: "All systems operational", tone: "ok" },
	degraded: { label: "Some systems degraded", tone: "warn" },
	down: { label: "Major outage", tone: "danger" },
	maintenance: { label: "Under maintenance", tone: "info" },
	unknown: { label: "Status unknown", tone: "neutral" },
};

export const INCIDENT_STATUS: Record<IncidentStatus, View> = {
	investigating: { label: "Investigating", tone: "danger" },
	identified: { label: "Identified", tone: "warn" },
	monitoring: { label: "Monitoring", tone: "info" },
	resolved: { label: "Resolved", tone: "ok" },
};

export const IMPACT: Record<IncidentImpact, View> = {
	none: { label: "No impact", tone: "neutral" },
	minor: { label: "Minor impact", tone: "warn" },
	major: { label: "Major impact", tone: "danger" },
	critical: { label: "Critical impact", tone: "danger" },
};

const SEVERITY: Record<ComponentState, number> = { down: 4, degraded: 3, maintenance: 2, unknown: 1, operational: 0 };

/** The worst of several states. */
export function worstState(states: ComponentState[]): ComponentState {
	let worst: ComponentState = "operational";
	for (const s of states) if (SEVERITY[s] > SEVERITY[worst]) worst = s;
	return worst;
}

/**
 * The page's overall state: the worst component, where a component without data does not drag a healthy page to
 * "unknown". Only a page whose components all lack data (or that has none) is unknown.
 */
export function overallState(components: { state: ComponentState }[]): ComponentState {
	const known = components.map((c) => c.state).filter((s) => s !== "unknown");
	if (!known.length) return "unknown";
	return worstState(known);
}

/** The banner: like `OVERALL`, but some components down (not all) is a partial outage, not a major one. */
export function overallView(components: { state: ComponentState }[]): View {
	const state = overallState(components);
	if (state === "down") {
		const known = components.filter((c) => c.state !== "unknown");
		if (known.some((c) => c.state !== "down")) return { label: "Partial outage", tone: "danger" };
	}
	return OVERALL[state];
}

/**
 * One component from the states of its monitors: none known → unknown; all known ones down → down; some down →
 * degraded; otherwise operational.
 */
export function combineMemberStates(states: ("operational" | "down" | "unknown")[]): ComponentState {
	const known = states.filter((s) => s !== "unknown");
	if (!known.length) return "unknown";
	const down = known.filter((s) => s === "down").length;
	if (down === 0) return "operational";
	return down === known.length ? "down" : "degraded";
}

/** A day from counts of passed and failed checks. */
export function dayStateFromCounts(passed: number, failed: number): DayState {
	if (passed + failed === 0) return "nodata";
	if (failed === 0) return "operational";
	return passed === 0 ? "down" : "degraded";
}

/** `99.95%`, or "No data". Never rounds a failure up to 100. */
export function formatUptime(percent: number | null | undefined): string {
	if (percent === null || percent === undefined) return "No data";
	if (percent >= 100) return "100%";
	const floored = Math.floor(percent * 100) / 100;
	return `${floored.toFixed(2).replace(/\.?0+$/, "")}%`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** `9 Oct 2026, 14:05 UTC`: the same on the server and in every browser. */
export function formatDateTime(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return iso;
	return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

/** `9 Oct 2026` for a `YYYY-MM-DD` day or a timestamp. */
export function formatDay(day: string): string {
	const d = new Date(day.length === 10 ? `${day}T00:00:00Z` : day);
	if (Number.isNaN(d.getTime())) return day;
	return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** `1 h 30 min`, `12 min`, `2 d 3 h`; "Ongoing" without an end. */
export function formatDuration(startIso: string, endIso: string | null): string {
	if (!endIso) return "Ongoing";
	const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
	if (!Number.isFinite(ms) || ms < 0) return "Ongoing";
	const minutes = Math.round(ms / 60_000);
	if (minutes < 1) return "Under a minute";
	if (minutes < 60) return `${minutes} min`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
	const days = Math.floor(hours / 24);
	return hours % 24 ? `${days} d ${hours % 24} h` : `${days} d`;
}

/** The components an incident or maintenance names, or "All components" when it names none. */
export function affectedLabel(componentIds: string[], components: { id: string; name: string }[]): string {
	if (!componentIds.length) return "All components";
	const names = components.filter((c) => componentIds.includes(c.id)).map((c) => c.name);
	return names.length ? names.join(", ") : "All components";
}

export interface DayBar {
	date: string;
	state: DayState;
	label: string;
	tone: Tone;
	/** The tooltip and the accessible name: `9 Oct 2026: No problems`. */
	title: string;
}

export function dayBars(days: { date: string; state: DayState }[]): DayBar[] {
	return days.map((d) => ({ ...d, ...DAY_STATE[d.state], title: `${formatDay(d.date)}: ${DAY_STATE[d.state].label}` }));
}

/** How many of the last days had a problem, for the line under the bars. */
export function problemDays(days: { state: DayState }[]): number {
	return days.filter((d) => d.state === "down" || d.state === "degraded").length;
}

/** The canonical public address of a page, used in emails, the Atom feed and the badge link. */
export function statusPageUrl(apiUrl: string, slug: string): string {
	return `${apiUrl.replace(/\/+$/, "")}/status/${encodeURIComponent(slug)}`;
}

export function statusIncidentUrl(apiUrl: string, slug: string, incidentId: string): string {
	return `${statusPageUrl(apiUrl, slug)}/incidents/${encodeURIComponent(incidentId)}`;
}

/** A page's slug: lowercase letters, digits and dashes. `confirm` and `unsubscribe` are subscription links. */
export const STATUS_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;
export const RESERVED_STATUS_SLUGS = new Set(["confirm", "unsubscribe", "preferences", "assets", "feed", "api"]);

export function isValidStatusSlug(slug: string): boolean {
	return STATUS_SLUG_PATTERN.test(slug) && !RESERVED_STATUS_SLUGS.has(slug);
}
export * from "./redact.ts";
