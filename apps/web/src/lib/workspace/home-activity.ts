/**
 * Home's look back: what was done lately (Recently done) and a few numbers about the week (This week) that say more
 * than a count of projects. Pure: the page passes the projects (open and closed), the docs and the time.
 */
import type { HomeListRow, OverviewTile } from "@yard/shared/ui";
import { relativeTime } from "./time.ts";

const DAY = 24 * 60 * 60_000;

/** What these read of a project. */
export interface ActivityProject {
	id: string;
	slug: string;
	title: string;
	status: string;
	additions: number;
	deletions: number;
	createdAt: string;
	updatedAt: string;
	closedAt: string | null;
	reportAt: string | null;
	criteria: { done: number; total: number };
	progress?: { lastAction: string | null } | null;
	createdBy?: { name: string } | null;
}

/** What these read of a doc. */
export interface ActivityDoc {
	id: string;
	title: string;
	untitled?: boolean;
	archived?: boolean;
	createdAt: string | null;
	sheetId: string | null;
}

export interface ActivityHrefs {
	project(slug: string): string;
	doc(id: string, sheetId: string | null): string;
}

const at = (iso: string | null | undefined): number => (iso ? Date.parse(iso) || 0 : 0);
const within = (iso: string | null | undefined, days: number, now: number): boolean => {
	const when = at(iso);
	return when > 0 && now - when <= days * DAY;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const thousands = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString("en-US"));

/** When a project was finished: closed, or its report written once it was done. */
function finishedAt(project: ActivityProject): string | null {
	if (project.closedAt) return project.closedAt;
	return project.status === "done" ? (project.reportAt ?? project.updatedAt) : null;
}

/** "3h", "2.5 days". */
export function duration(ms: number): string {
	const hours = ms / (60 * 60_000);
	if (hours < 1) return `${Math.max(1, Math.round(ms / 60_000))}m`;
	if (hours < 24) return `${Math.round(hours)}h`;
	const days = Math.round((hours / 24) * 10) / 10;
	return `${days} ${days === 1 ? "day" : "days"}`;
}

function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * This week, in a tile each, left out when there is nothing to say: the lines the projects worked on this week
 * changed, how long a project takes from start to done (the median of the last 30 days), how much of the open
 * projects' acceptance criteria is met, and the docs written this week.
 */
export function weekStats(projects: readonly ActivityProject[], docs: readonly ActivityDoc[], now = Date.now()): OverviewTile[] {
	const tiles: OverviewTile[] = [];

	const active = projects.filter((project) => within(project.updatedAt, 7, now));
	const added = active.reduce((sum, project) => sum + project.additions, 0);
	const removed = active.reduce((sum, project) => sum + project.deletions, 0);
	if (added + removed > 0) tiles.push({ id: "lines", count: added + removed, value: `+${thousands(added)} −${thousands(removed)}`, label: "lines changed", detail: `in ${plural(active.length, "project")} this week` });

	const finished = projects.map((project) => ({ project, done: finishedAt(project) })).filter(({ done }) => within(done, 30, now));
	const spans = finished.map(({ project, done }) => at(done) - at(project.createdAt)).filter((ms) => ms > 0);
	if (spans.length) tiles.push({ id: "time-to-done", count: spans.length, value: duration(median(spans)), label: "start to done", detail: `median of ${plural(spans.length, "project")}, last 30 days` });

	const open = projects.filter((project) => !project.closedAt && project.criteria.total > 0);
	const met = open.reduce((sum, project) => sum + project.criteria.done, 0);
	const total = open.reduce((sum, project) => sum + project.criteria.total, 0);
	if (total > 0) tiles.push({ id: "criteria", count: met, value: `${Math.round((met / total) * 100)}%`, label: "criteria met", detail: `${met} of ${total} in open projects` });

	const written = docs.filter((doc) => !doc.archived && within(doc.createdAt, 7, now)).length;
	if (written > 0) tiles.push({ id: "docs", count: written, label: written === 1 ? "doc written" : "docs written", detail: "this week" });

	return tiles;
}

/**
 * Recently done, newest first: projects closed or finished and waiting for a review, and docs written, in the last
 * two weeks. Each row says what happened, what the agent did last and who started it.
 */
export function recentlyDone(projects: readonly ActivityProject[], docs: readonly ActivityDoc[], hrefs: ActivityHrefs, now = Date.now(), limit = 8): HomeListRow[] {
	const rows: { at: number; row: HomeListRow }[] = [];
	for (const project of projects) {
		const done = finishedAt(project);
		if (!done || !within(done, 14, now)) continue;
		const closed = !!project.closedAt;
		rows.push({
			at: at(done),
			row: {
				key: `project:${project.id}`,
				ref: { kind: "project", id: project.slug, label: project.title },
				icon: "layers",
				label: project.title,
				href: hrefs.project(project.slug),
				note: project.progress?.lastAction ?? undefined,
				status: closed ? { label: "Closed", tone: "neutral" } : { label: "Ready to review", tone: "info" },
				who: project.createdBy?.name,
				when: relativeTime(done, now),
				data: { "data-home-row": project.slug, "data-home-done": closed ? "closed" : "review" },
			},
		});
	}
	for (const doc of docs) {
		if (doc.archived || !within(doc.createdAt, 14, now)) continue;
		const title = doc.untitled || !doc.title ? "Untitled" : doc.title;
		rows.push({
			at: at(doc.createdAt),
			row: {
				key: `doc:${doc.id}`,
				ref: { kind: "doc", id: doc.id, label: title },
				icon: "note",
				label: title,
				href: hrefs.doc(doc.id, doc.sheetId),
				kind: "Doc written",
				when: relativeTime(doc.createdAt, now),
				data: { "data-home-row": doc.id, "data-home-done": "doc" },
			},
		});
	}
	return rows
		.sort((a, b) => b.at - a.at)
		.slice(0, limit)
		.map(({ row }) => row);
}
