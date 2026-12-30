/**
 * The bell's list (plan F44): the newest notifications, one row per page they point at (three runs failing on one
 * project are one row, "3"), the row as urgent as its most urgent one and unread while any of them is.
 */
import type { NotificationDto } from "#lib/state/notifications.svelte.ts";

export const BELL_MAX = 20;

export type BellKind = NotificationDto["kind"];

/** Most urgent first: what the row's mark shows. */
const RANK: Record<BellKind, number> = { error: 0, needs_input: 1, monitor: 2, done: 3 };

export interface BellGroup {
	/** The page they point at. */
	href: string;
	/** The newest one's. */
	id: string;
	title: string;
	body: string;
	kind: BellKind;
	count: number;
	unread: boolean;
	/** Every one in the row, to read them together. */
	ids: string[];
	unreadIds: string[];
	createdAt: string;
	settled: boolean;
}

/** Where a notification points: its page, or the Inbox thread it opens (`?t=`), each thread its own row. */
function groupKey(n: Pick<NotificationDto, "href" | "id">): string {
	const [path, query = ""] = n.href.split("#")[0]!.split("?");
	const page = path!.replace(/\/+$/, "");
	const thread = new URLSearchParams(query).get("t");
	return (thread ? `${page}?t=${thread}` : page) || n.id;
}

/** Groups the newest `max` notifications by where they point, newest first. */
export function groupNotifications(items: readonly NotificationDto[], max = BELL_MAX): BellGroup[] {
	const newest = [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, max);
	const groups = new Map<string, BellGroup>();
	for (const n of newest) {
		const key = groupKey(n);
		const g = groups.get(key);
		if (!g) {
			groups.set(key, { href: n.href, id: n.id, title: n.title, body: n.body, kind: n.kind, count: 1, unread: !n.readAt, ids: [n.id], unreadIds: n.readAt ? [] : [n.id], createdAt: n.createdAt, settled: !!n.settledAt });
			continue;
		}
		g.count += 1;
		g.ids.push(n.id);
		if (!n.readAt) {
			g.unread = true;
			g.unreadIds.push(n.id);
		}
		if (RANK[n.kind] < RANK[g.kind]) g.kind = n.kind;
		g.settled = g.settled && !!n.settledAt;
	}
	return [...groups.values()];
}

export const BELL_ICON: Record<BellKind, "circle-alert" | "circle-help" | "activity" | "circle-check"> = {
	error: "circle-alert",
	needs_input: "circle-help",
	monitor: "activity",
	done: "circle-check",
};
