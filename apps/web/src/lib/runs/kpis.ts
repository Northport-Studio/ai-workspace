/**
 * Runs overview (W41) helpers, pure: the range, the KPI tiles and their deltas against the period before, the daily
 * rows of "Agent runs per day", the saved-view query, the failure diagnoses still to show. `kpis.svelte.ts` and
 * `runs.svelte.ts` read the API; these turn its answers into what the page draws.
 */
import { formatDuration } from "@yard/shared";
import type { Run, RunKind, RunKpis, RunTotals } from "@yard/shared/contract";

export const RANGES = [7, 30, 90] as const;
export type RangeDays = (typeof RANGES)[number];
export const DEFAULT_RANGE: RangeDays = 30;
const DAY = 86_400_000;

/** `?range=7d|30d|90d`; anything else is the default. */
export function rangeOf(param: string | null | undefined): RangeDays {
	const n = Number(/^(\d+)d$/.exec(param ?? "")?.[1]);
	return (RANGES as readonly number[]).includes(n) ? (n as RangeDays) : DEFAULT_RANGE;
}

/** The period the range covers, ending now: `[since, until)` as ISO times. */
export function periodOf(days: number, now: Date): { since: string; until: string } {
	return { since: new Date(now.getTime() - days * DAY).toISOString(), until: now.toISOString() };
}

export const KIND_LABEL: Record<RunKind, string> = {
	agent: "Agent runs",
	test: "Tests",
	deploy: "Deploys",
	automation: "Automations",
	check: "Checks",
	remote: "Remote",
	merge: "Merges",
};
export const KINDS = Object.keys(KIND_LABEL) as RunKind[];

export type DeltaTone = "good" | "bad" | null;
export interface Delta {
	/** "+12%", "−3.1 pts", "No change". */
	text: string;
	dir: "up" | "down" | "flat";
	/** Red when worse, green when better; null with nothing to compare. */
	tone: DeltaTone;
}

/**
 * How `current` moved from `previous`. `better` says which way is good: more deploys is good, a longer median run is
 * bad. `points` compares rates (0..1) in percentage points instead of a relative change.
 */
export function delta(current: number | null, previous: number | null, better: "up" | "down", points = false): Delta | null {
	if (current === null || previous === null) return null;
	const diff = points ? (current - previous) * 100 : previous === 0 ? (current === 0 ? 0 : null) : ((current - previous) / previous) * 100;
	if (diff === null) return { text: "New", dir: "up", tone: better === "up" ? "good" : "bad" };
	const rounded = Math.round(diff * 10) / 10;
	if (Math.abs(rounded) < 0.05) return { text: "No change", dir: "flat", tone: null };
	const dir = rounded > 0 ? "up" : "down";
	const sign = rounded > 0 ? "+" : "−";
	const size = Math.abs(rounded);
	const text = points ? `${sign}${size.toFixed(1)} pts` : `${sign}${size >= 10 ? Math.round(size) : size.toFixed(1)}%`;
	return { text, dir, tone: dir === better ? "good" : "bad" };
}

/** Failed of total as a share (0..1); null with no runs. */
export function failureRate(failed: number, total: number): number | null {
	return total > 0 ? failed / total : null;
}

/** "12%", "0.5%", an em dash for none. */
export function percentText(share: number | null): string {
	if (share === null) return "—";
	const p = share * 100;
	return `${p > 0 && p < 1 ? p.toFixed(1) : Math.round(p)}%`;
}

export interface DayRow {
	/** `YYYY-MM-DD`. */
	day: string;
	/** The axis label ("Mar 4"). */
	x: string;
	/** The table and tooltip label ("Today, so far", "Tue, Mar 4"). */
	label: string;
	succeeded: number;
	failed: number;
	total: number;
	failureRate: number | null;
}

const dayDate = (day: string) => new Date(`${day}T00:00:00Z`);

/** One row per day of the series, oldest first (the chart's order); the table reads them newest first. */
export function dayRows(series: RunKpis["series"], today: string): DayRow[] {
	return [...series]
		.sort((a, b) => a.day.localeCompare(b.day))
		.map((p) => {
			const d = dayDate(p.day);
			const x = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
			const label = p.day === today ? "Today, so far" : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
			const failed = Math.min(p.failed, p.runs);
			return { day: p.day, x, label, succeeded: p.runs - failed, failed, total: p.runs, failureRate: failureRate(failed, p.runs) };
		});
}

/** The day of `now` as the series names it (UTC, as the API buckets). */
export const todayOf = (now: Date): string => now.toISOString().slice(0, 10);

export type TileId = "deploys" | "median" | "agent" | "tests";
export interface Tile {
	id: TileId;
	label: string;
	icon: "rocket" | "clock" | "bot" | "flask-conical";
	value: string;
	unit?: string;
	delta: Delta | null;
	/** The daily values the sparkline draws. */
	spark: number[];
	/** The kind a click filters the recent runs to. */
	kind: RunKind | null;
}

/** The numbers of some runs: all of them, or one kind's. */
export type KpiPart = Pick<RunKpis, "current" | "previous" | "series">;

export interface TileKpis {
	all: KpiPart | null;
	agent: KpiPart | null;
	deploy: KpiPart | null;
	test: KpiPart | null;
}

const NONE: RunTotals = { total: 0, succeeded: 0, failed: 0, successRate: null, medianDurationMs: null, costCents: 0 };

/** One kind's part of an answer; all zeros over the same days when it did not run. */
export function kindPart(k: RunKpis, kind: RunKind): KpiPart {
	return k.kinds.find((p) => p.kind === kind) ?? { current: NONE, previous: NONE, series: k.series.map(({ day }) => ({ day, runs: 0, failed: 0 })) };
}

const totals = (k: KpiPart | null, which: "current" | "previous"): RunTotals | null => k?.[which] ?? null;
const sparkOf = (k: KpiPart | null, pick: (p: RunKpis["series"][number]) => number) => (k ? [...k.series].sort((a, b) => a.day.localeCompare(b.day)).map(pick) : []);

/** The four KPI tiles: Deploys, Median run time, Agent runs, Test pass rate. */
export function tilesOf(k: TileKpis): Tile[] {
	const medianNow = totals(k.all, "current")?.medianDurationMs ?? null;
	const medianBefore = totals(k.all, "previous")?.medianDurationMs ?? null;
	const passNow = totals(k.test, "current")?.successRate ?? null;
	const passBefore = totals(k.test, "previous")?.successRate ?? null;
	return [
		{
			id: "deploys",
			label: "Deploys",
			icon: "rocket",
			value: String(totals(k.deploy, "current")?.total ?? 0),
			delta: delta(totals(k.deploy, "current")?.total ?? null, totals(k.deploy, "previous")?.total ?? null, "up"),
			spark: sparkOf(k.deploy, (p) => p.runs),
			kind: "deploy",
		},
		{
			id: "median",
			label: "Median run time",
			icon: "clock",
			value: formatDuration(medianNow),
			delta: delta(medianNow, medianBefore, "down"),
			spark: [],
			kind: null,
		},
		{
			id: "agent",
			label: "Agent runs",
			icon: "bot",
			value: String(totals(k.agent, "current")?.total ?? 0),
			delta: delta(totals(k.agent, "current")?.total ?? null, totals(k.agent, "previous")?.total ?? null, "up"),
			spark: sparkOf(k.agent, (p) => p.runs),
			kind: "agent",
		},
		{
			id: "tests",
			label: "Test pass rate",
			icon: "flask-conical",
			value: percentText(passNow),
			delta: delta(passNow, passBefore, "up", true),
			spark: sparkOf(k.test, (p) => (p.runs ? (p.runs - p.failed) / p.runs : 0)),
			kind: "test",
		},
	];
}

/** A saved view's query text for the overview: `range:30d kind:agent,test`. */
export function viewQueryOf(days: RangeDays, kinds: readonly RunKind[]): string {
	return [`range:${days}d`, kinds.length ? `kind:${kinds.join(",")}` : ""].filter(Boolean).join(" ");
}

/** Reads `viewQueryOf` back; unknown tokens are left out. */
export function parseViewQuery(q: string): { days: RangeDays; kinds: RunKind[] } {
	const tokens = q.split(/\s+/).filter(Boolean);
	const range = tokens.find((t) => t.startsWith("range:"))?.slice(6);
	const kinds = (tokens.find((t) => t.startsWith("kind:"))?.slice(5) ?? "").split(",").filter((k): k is RunKind => k in KIND_LABEL);
	return { days: rangeOf(range), kinds };
}

/** The failed runs with a diagnosis, newest first, less those dismissed. */
export function diagnosed(runs: readonly Run[], dismissed: ReadonlySet<string>): Run[] {
	return runs.filter((r) => r.status === "failed" && r.diagnosis && !dismissed.has(r.id));
}

/** "Mar 4 · 10:12 · 4m 12s": when a run started and how long it took (running: "running"). */
export function startedText(run: Pick<Run, "startedAt" | "queuedAt" | "durationMs" | "status">, now: Date): string {
	const at = run.startedAt ?? run.queuedAt;
	if (!at) return "Not started";
	const d = new Date(at);
	const sameDay = d.toDateString() === now.toDateString();
	const when = sameDay ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
	const took = run.status === "running" ? "running" : run.status === "queued" ? "queued" : formatDuration(run.durationMs);
	return `${when} · ${took}`;
}

/** The recent runs the table shows: only the kinds chosen (none chosen: every kind). */
export function filterKinds(runs: readonly Run[], kinds: readonly RunKind[]): Run[] {
	return kinds.length ? runs.filter((r) => kinds.includes(r.kind)) : [...runs];
}

export interface RunRowFacts {
	/** Project id → its key. */
	projects: ReadonlyMap<string, string>;
	/** Machine id → name and whether it is online. */
	machines: ReadonlyMap<string, { name: string; online: boolean }>;
	now: Date;
}

/**
 * Where a run's row goes: an agent's run is a turn of a chat, so its row opens that chat and its number the run's own
 * page; any other run opens its page. `about` is what it works for, with where that is.
 */
export function runLinks(run: Run, at: { org: string; scope: string; projects: ReadonlyMap<string, string> }) {
	const page = `/${at.org}/${at.scope}/runs/${run.id}`;
	const of = (run.projectId && at.projects.get(run.projectId)) || at.scope;
	const about = run.about;
	return {
		href: run.chatId ? `/${at.org}/chat/agent/${encodeURIComponent(run.chatId)}` : page,
		runHref: page,
		about: !about
			? null
			: about.kind === "item"
				? { icon: "circle-dot" as const, type: "issue" as const, id: about.key, title: about.title, href: `/${at.org}/${of}/items/${about.key ?? about.id}` }
				: { icon: "file-text" as const, type: "doc" as const, id: null, title: about.title, href: `/${at.org}/${of}/docs/${about.id}` },
	};
}

/** A run as the runs table draws it (`RunsTableRow` of the shared UI). */
export function runRow(run: Run, facts: RunRowFacts) {
	const machine = run.machineId ? facts.machines.get(run.machineId) : undefined;
	const where = run.location ?? (machine ? "remote" : null);
	// A machine no longer listed still says which kind of place it was.
	const ranOn =
		where === "web" ? { where, label: "Web" } : where && machine ? { where, label: machine.name, offline: !machine.online } : where ? { where, label: where === "local" ? "Local" : "Remote" } : null;
	const tests = run.kind === "test" && (run.testsPassed !== null || run.testsFailed !== null) ? `${run.testsPassed ?? 0} passed${run.testsFailed ? ` · ${run.testsFailed} failed` : ""}` : undefined;
	return {
		id: run.id,
		number: run.number,
		status: run.status,
		title: run.title,
		agent: run.kind === "agent" ? (run.agentProvider ?? true) : false,
		project: run.projectId ? (facts.projects.get(run.projectId) ?? null) : null,
		ranOn,
		started: startedText(run, facts.now),
		detail: tests ?? run.diagnosis?.text,
	};
}

/** A machine's disk as a meter, when it reported one. */
export function diskGauge(disk: { totalBytes: number; freeBytes: number } | null): { label: string; value: number; text: string } | null {
	if (!disk || disk.totalBytes <= 0) return null;
	const used = Math.round(((disk.totalBytes - disk.freeBytes) / disk.totalBytes) * 100);
	return { label: "Disk", value: used, text: `${used}%` };
}

/** "Nov 30 – Dec 29": the days the range covers, ending today (UTC, as the series). */
export function rangeLabel(days: number, now: Date): string {
	const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
	return `${fmt(new Date(now.getTime() - (days - 1) * DAY))} – ${fmt(now)}`;
}

/**
 * Stretches of two or more days with no runs, as the chart's notes ("No runs"): not today, which is still going, and
 * not when the quiet is most of the range (the chart then says so itself).
 */
export function quietSpans(rows: readonly DayRow[], today: string): { from: number; to: number; label: string }[] {
	if (!rows.some((r) => r.total > 0)) return [];
	const spans: { from: number; to: number; label: string }[] = [];
	let start = -1;
	rows.forEach((r, i) => {
		const quiet = r.total === 0 && r.day !== today;
		if (quiet && start < 0) start = i;
		if ((!quiet || i === rows.length - 1) && start >= 0) {
			const end = quiet ? i : i - 1;
			if (end - start >= 1 && end - start + 1 <= rows.length / 2) spans.push({ from: start, to: end, label: "No runs" });
			start = -1;
		}
	});
	return spans;
}

/** CPU or memory as a Machines card gauge. */
export function loadGauge(label: "CPU" | "Mem", percent: number | null): { label: string; value: number; text: string } | null {
	if (percent === null || !Number.isFinite(percent)) return null;
	const value = Math.max(0, Math.min(100, Math.round(percent)));
	return { label, value, text: `${value}%` };
}

/**
 * Failing tests now: each test suite's (project and title) latest run, newest first as the API lists them, counted
 * when it failed: its failed tests, or one when it does not say. Per project too, for the sidebar's dots.
 */
export function failingTests(runs: readonly Run[]): { total: number; byProject: Map<string, number> } {
	const seen = new Set<string>();
	const byProject = new Map<string, number>();
	let total = 0;
	for (const r of runs) {
		if (r.kind !== "test") continue;
		const key = `${r.projectId ?? ""}\u0000${r.title ?? ""}`;
		if (seen.has(key)) continue;
		seen.add(key);
		if (r.status !== "failed") continue;
		const n = Math.max(1, r.testsFailed ?? 0);
		total += n;
		if (r.projectId) byProject.set(r.projectId, (byProject.get(r.projectId) ?? 0) + n);
	}
	return { total, byProject };
}

/** "1 test failing", "3 tests failing". */
export const failingText = (n: number): string => `${n} ${n === 1 ? "test" : "tests"} failing`;

/** Runs per project in what was read; only a full read (no older page left) counts them. */
export function runsByProject(runs: readonly Run[]): Map<string, number> {
	const by = new Map<string, number>();
	for (const r of runs) if (r.projectId) by.set(r.projectId, (by.get(r.projectId) ?? 0) + 1);
	return by;
}
