import type { NotificationRow, RunnerChipKind } from "@yard/shared/ui";
import type { LoadReason, RunnerLoad } from "@yard/shared";
import { relativeTime } from "./time.ts";

/**
 * What the top bar says about the people here, the runner and the notifications, from the session's own data.
 * Pure, so the wording is tested without a page.
 */

const VIEW_WHERE: Record<string, string> = {
	canvas: "On the board",
	home: "On Home",
	files: "In Files",
	pinned: "On Pinned",
	insights: "On Insights",
	monitors: "On Monitors",
	conflicts: "Resolving conflicts",
	git: "In git",
};
const VIEW_PATH: Record<string, string> = { home: "/home", files: "/files", pinned: "/pinned", insights: "/insights", monitors: "/monitors", conflicts: "/conflicts" };

/** Where someone is, from the view presence reports ("canvas", "files" or a project's slug), and where "Go to" takes you. */
export function presenceWhere(view: string, base: string, boardHref: string): { where: string; href: string } {
	if (view === "canvas") return { where: VIEW_WHERE.canvas!, href: boardHref };
	if (VIEW_WHERE[view]) return { where: VIEW_WHERE[view]!, href: VIEW_PATH[view] ? `${base}${VIEW_PATH[view]}` : base };
	return { where: `In project ${view}`, href: `${base}/c/${encodeURIComponent(view)}` };
}

export interface RunnerChipState {
	kind: RunnerChipKind;
	name: string;
	detail?: string;
	since?: string;
	explanation: string;
	facts: { label: string; value: string }[];
}

const REASON: Record<LoadReason, string> = { cpu: "CPU", memory: "memory", disk: "disk", "cpu-limit": "CPU limit", "memory-limit": "memory limit" };
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
/** "4 min" for the chip: how long it has been away, without "ago". */
function awayFor(iso: string, now: number): string {
	const minutes = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
	if (minutes < 1) return "just now";
	if (minutes < 60) return `${minutes} min`;
	const hours = Math.floor(minutes / 60);
	return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} days`;
}

/** Why the connection counts as lagging (`ConnectionHealth.lagReason`). */
export type LagReason = "reconnecting" | "no-reply" | "runner-quiet";

const LAG_SINCE: Record<LagReason, string> = { reconnecting: "Reconnecting to the server", "no-reply": "No reply from the server", "runner-quiet": "The runner is not responding" };
const LAG_EXPLANATION: Record<LagReason, string> = {
	reconnecting: "The connection to the server dropped and is being opened again.",
	"no-reply": "The server has not answered for a while, so what you see may be out of date.",
	"runner-quiet": "The runner is connected but has not answered for a while.",
};

/** "18 s", "2 min": how long the silence has lasted. */
function quietFor(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min`;
}

/**
 * The runner in the top bar, only when it matters: offline (red), the connection lagging (yellow, read-only), or
 * close to a limit (yellow). A healthy runner gives null: the bar says nothing about it and the footer keeps its status.
 */
export function runnerChip(input: {
	runner: { name: string; online: boolean; lastSeenAt: string | null } | null;
	ready: boolean;
	online: boolean;
	load: RunnerLoad | null;
	lastSyncedAt: string | null;
	storage: boolean;
	/** The connection is lagging, and for how long nothing has answered; the canvases are read-only meanwhile. */
	lag?: { reason: LagReason; sinceReplyMs: number } | null;
	now?: number;
}): RunnerChipState | null {
	const { runner, ready, online, load, lastSyncedAt, storage } = input;
	const now = input.now ?? Date.now();
	if (!runner || !ready) return null;
	if (!online) {
		const synced = relativeTime(lastSyncedAt, now);
		return {
			kind: "offline",
			name: runner.name,
			detail: runner.lastSeenAt ? awayFor(runner.lastSeenAt, now) : undefined,
			since: runner.lastSeenAt ? `Offline since ${clock(runner.lastSeenAt)}, ${relativeTime(runner.lastSeenAt, now)}` : "Offline",
			explanation: storage
				? "This workspace is read-only until it is back: agents, apps and saving wait for it. Your changes are kept, and images and files come from the last synced copy."
				: "This workspace is read-only until it is back: agents, apps and saving wait for it. No storage is connected, so images and files cannot be shown, and the workspace cannot be moved, until then.",
			facts: [
				...(runner.lastSeenAt ? [{ label: "Last seen", value: clock(runner.lastSeenAt) }] : []),
				{ label: "Storage", value: storage ? (synced ? `Synced ${synced}` : "Connected, not synced yet") : "None connected" },
			],
		};
	}
	if (input.lag) {
		const { reason, sinceReplyMs } = input.lag;
		return {
			kind: "lagging",
			name: runner.name,
			detail: reason === "reconnecting" ? "reconnecting" : `no reply for ${quietFor(sinceReplyMs)}`,
			since: LAG_SINCE[reason],
			explanation: `${LAG_EXPLANATION[reason]} The workspace is read-only until it recovers, so nothing typed is lost on the way. It usually clears by itself within seconds.`,
			facts: [{ label: "Last reply", value: `${quietFor(sinceReplyMs)} ago` }],
		};
	}
	if (load && load.level !== "normal") {
		const what = load.reasons.map((reason) => REASON[reason]);
		const named = what.length ? `${what.join(", ")} ${what.length === 1 ? "is" : "are"}` : "Its resources are";
		return {
			kind: "busy",
			name: runner.name,
			detail: what.length ? `${what[0]!.replace(/^./, (c) => c.toUpperCase())}${what.length > 1 ? ` +${what.length - 1}` : ""}` : undefined,
			since: load.level === "critical" ? "Near its limit" : "Under load",
			explanation: `${named.replace(/^./, (c) => c.toUpperCase())} over ${load.level === "critical" ? "97" : "90"}%. Everything keeps working, but agents and apps may be slow.`,
			facts: [],
		};
	}
	return null;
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
