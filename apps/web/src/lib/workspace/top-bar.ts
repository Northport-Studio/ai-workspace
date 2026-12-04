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
		text: previewOf(item.body),
		when: relativeTime(item.createdAt, now),
		unread: !item.readAt,
		handled: !!item.settledAt,
		today: !Number.isNaN(at) && at >= midnight.getTime(),
	};
}

/** What of the body the bell shows: its first lines (blank ones dropped), at most 3 and about 280 characters; the row clamps it to three lines. */
export function previewOf(body: string): string | undefined {
	const lines = body.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 3);
	const text = lines.join("\n");
	if (!text) return undefined;
	return text.length > 280 ? `${text.slice(0, 279).trimEnd()}…` : text;
}

/** The project tabs a link can open, as the bell names them. */
const TABS: Record<string, string> = { chat: "Chat", changes: "Changes", spec: "Spec", plan: "Plan", files: "Files", canvas: "Canvas", apps: "Apps" };

/**
 * Where a notification points, from its link: the workspace, the project, and what of it opens.
 * `/org/w/ai/c/rethinking-the-board?tab=changes&comment=c1` → `ai › rethinking-the-board · Changes, comment`;
 * a workspace's own page → its slug; `/org/w/ai/actions/a1/runs/r1` → `ai › actions`.
 */
export function whereOf(href: string): string | undefined {
	const [path = "", query = ""] = href.split("#")[0]!.split("?");
	const decode = (part: string) => {
		try {
			return decodeURIComponent(part);
		} catch {
			return part;
		}
	};
	const workspace = path.match(/\/w\/([^/]+)(?:\/([^/]+)(?:\/([^/]+))?)?/);
	if (!workspace) return undefined;
	const ws = decode(workspace[1]!);
	if (workspace[2] !== "c" || !workspace[3]) return workspace[2] ? `${ws} › ${decode(workspace[2])}` : ws;
	const params = new URLSearchParams(query);
	const what = [TABS[params.get("tab") ?? ""], params.has("comment") ? "comment" : undefined].filter(Boolean).join(", ");
	return `${ws} › ${decode(workspace[3])}${what ? ` · ${what}` : ""}`;
}

/** The Runners pill, on every page: how many runners are online and offline, and the panel it opens. */
export function runnersPillOf(runners: { online: boolean }[], href: string, open: boolean): { online: number; offline: number; href: string; open: boolean } {
	const online = runners.filter((r) => r.online).length;
	return { online, offline: runners.length - online, href, open };
}
