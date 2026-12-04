import type { NotificationRow } from "@yard/shared/ui";
import { relativeTime } from "./time.ts";

/**
 * What the top bar says about the people here, the runner and the notifications, from the session's own data.
 * Pure, so the wording is tested without a page.
 */

const VIEW_WHERE: Record<string, string> = {
	canvas: "On a canvas",
	home: "On Home",
	files: "In Files",
	insights: "On Insights",
	monitors: "On Monitors",
	conflicts: "Resolving conflicts",
	git: "In git",
};
const VIEW_PATH: Record<string, string> = { files: "/files", insights: "/insights", monitors: "/monitors", conflicts: "/conflicts" };

/** Where someone is, from the view presence reports ("canvas", "files" or a project's slug), and where "Go to" takes you. */
export function presenceWhere(view: string, base: string, sheetHref: string): { where: string; href: string } {
	if (view === "canvas") return { where: VIEW_WHERE.canvas!, href: sheetHref };
	if (VIEW_WHERE[view]) return { where: VIEW_WHERE[view]!, href: VIEW_PATH[view] ? `${base}${VIEW_PATH[view]}` : base };
	return { where: `In project ${view}`, href: `${base}/c/${encodeURIComponent(view)}` };
}

/** A notification as a row of the list: its title, where it happened (from its link), one line of what happened. */
export function notificationRow(item: { id: string; kind: NotificationRow["kind"]; title: string; body: string; href: string; readAt: string | null; settledAt?: string | null; createdAt: string }, now = Date.now()): NotificationRow {
	const at = Date.parse(item.createdAt);
	const midnight = new Date(now);
	midnight.setHours(0, 0, 0, 0);
	return {
		id: item.id,
		kind: item.kind,
		title: item.title,
		where: whereOf(item.href),
		text: item.body.split("\n")[0]?.trim() || undefined,
		when: relativeTime(item.createdAt, now),
		unread: !item.readAt,
		handled: !!item.settledAt,
		today: !Number.isNaN(at) && at >= midnight.getTime(),
	};
}

/** `/org/w/ai-workspace/c/rethinking-the-board` → `rethinking-the-board`; a workspace's own page → its slug. */
export function whereOf(href: string): string | undefined {
	const path = href.split(/[?#]/)[0] ?? "";
	const project = path.match(/\/w\/[^/]+\/c\/([^/]+)/);
	if (project) return decodeURIComponent(project[1]!);
	const workspace = path.match(/\/w\/([^/]+)/);
	return workspace ? decodeURIComponent(workspace[1]!) : undefined;
}

/** The Runners pill, on every page: how many runners are online and offline, and the panel it opens. */
export function runnersPillOf(runners: { online: boolean }[], href: string, open: boolean): { online: number; offline: number; href: string; open: boolean } {
	const online = runners.filter((r) => r.online).length;
	return { online, offline: runners.length - online, href, open };
}
