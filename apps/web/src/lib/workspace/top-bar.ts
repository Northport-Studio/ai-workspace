import type { NotificationRow, RunnerChipKind, RunnerChipOther } from "@yard/shared/ui";
import type { LoadReason, RunnerLoad } from "@yard/shared";
import type { HostStats } from "@yard/shared/protocol";
import { relativeTime } from "./time.ts";

/**
 * What the top bar says about the people here, the runner and the notifications, from the session's own data.
 * Pure, so the wording is tested without a page.
 */

const VIEW_WHERE: Record<string, string> = {
	canvas: "On a canvas",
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
export function presenceWhere(view: string, base: string, sheetHref: string): { where: string; href: string } {
	if (view === "canvas") return { where: VIEW_WHERE.canvas!, href: sheetHref };
	if (VIEW_WHERE[view]) return { where: VIEW_WHERE[view]!, href: VIEW_PATH[view] ? `${base}${VIEW_PATH[view]}` : base };
	return { where: `In project ${view}`, href: `${base}/c/${encodeURIComponent(view)}` };
}

export interface RunnerChipState {
	kind: RunnerChipKind;
	name: string;
	detail?: string;
	/** Replaces the pill's word ("1 offline" on organisation pages). */
	word?: string;
	since?: string;
	explanation: string;
	meters?: { label: string; value: string; percent: number }[];
	facts: { label: string; value: string }[];
}

const GB = 2 ** 30;
const gb = (bytes: number) => Math.round(bytes / GB).toLocaleString("en-US");

/** CPU, Memory and Disk of the runner's machine for the card, each only when the runner reports it. */
export function runnerMeters(host: HostStats | null | undefined): NonNullable<RunnerChipState["meters"]> {
	if (!host) return [];
	const meters: NonNullable<RunnerChipState["meters"]> = [];
	if (host.cpuPercent !== null) meters.push({ label: "CPU", value: `${Math.round(host.cpuPercent)}%`, percent: host.cpuPercent });
	if (host.memUsedBytes !== null && host.memTotalBytes) meters.push({ label: "Memory", value: `${gb(host.memUsedBytes)} of ${gb(host.memTotalBytes)} GB`, percent: (host.memUsedBytes / host.memTotalBytes) * 100 });
	if (host.diskUsedBytes !== null && host.diskTotalBytes) meters.push({ label: "Disk", value: `${gb(host.diskUsedBytes)} of ${gb(host.diskTotalBytes)} GB`, percent: (host.diskUsedBytes / host.diskTotalBytes) * 100 });
	return meters;
}

/** A runner of the organisation in a runner card's list: whether it is up, and what it carries. */
export function runnerOther(runner: { id: string; name: string; online: boolean; workspaceCount: number; capabilities: { gpu: string[] } | null }, href?: string): RunnerChipOther {
	const load = runner.workspaceCount ? `${runner.workspaceCount} workspace${runner.workspaceCount === 1 ? "" : "s"}` : "Idle";
	return { id: runner.id, name: runner.name, online: runner.online, detail: runner.online ? (runner.capabilities?.gpu.length ? `GPU · ${load}` : load) : "Offline", href };
}

/** Organisation pages: how many runners there are, and how many of them are away. */
export function orgRunnerPill(runners: { online: boolean }[]): RunnerChipState {
	const away = runners.filter((r) => !r.online).length;
	const name = `${runners.length} runner${runners.length === 1 ? "" : "s"}`;
	if (!runners.length) return { kind: "ok", name, since: "No runners connected yet", explanation: "Runners are the machines your workspaces and agents run on.", facts: [] };
	if (!away) return { kind: "ok", name, since: runners.length === 1 ? "Online" : "All online", explanation: "", facts: [] };
	return { kind: away === runners.length ? "offline" : "busy", name, word: `${away} offline`, since: `${away} of ${runners.length} offline`, explanation: "Workspaces on a runner that is offline are read-only until it is back.", facts: [] };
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
 * The runner in the top bar, always once the workspace is ready: offline (red), the connection lagging (yellow,
 * read-only), close to a limit (yellow), or fine (a green dot, with how busy its machine is). Null while there is no
 * runner or the workspace is still being set up.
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
	/** How busy the runner's machine is, for the card's meters. */
	host?: HostStats | null;
	/** API ↔ runner round trip: "replies in 12 ms". */
	rttMs?: number | null;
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
			meters: runnerMeters(input.host),
			facts: [],
		};
	}
	return { kind: "ok", name: runner.name, since: input.rttMs != null ? `Connected · replies in ${Math.round(input.rttMs)} ms` : "Connected", explanation: "", meters: runnerMeters(input.host), facts: [] };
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
