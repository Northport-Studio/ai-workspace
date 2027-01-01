/**
 * Automatic updates for the desktop app's runners: no prompt, on unless the person turns them off (`autoUpdate: false`
 * in config.json, read at every check). A desktop runner checks every 6 hours, installs only a signed build
 * (`@yard/shared/release-signing`), installs while nothing runs, and at the latest 24 hours after it first saw the
 * build: then new turns wait while the running ones finish. Before it restarts it starts the **update guard**, the
 * build that worked, which puts that build back when the new one is not online within 2 minutes (YRD-UPDATE-001). A
 * build that failed twice is skipped until a newer one is out. Every outcome is kept in `<dataDir>/updates.json`
 * for the desktop app's Help & logs and its "Updated to …" note. With updates off, a newer signed build is only noted
 * (`available`): the desktop app offers "Update now", which sets `installNow` and asks the runner to check at once.
 *
 * The decisions are pure and tested; cli.ts (the daemon's `start`) and `yard runner update-guard` do the work.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadPersistedConfig, updatePersistedConfig, writeFileAtomic } from "./persist.ts";

export const UPDATE_POLICY = {
	checkEveryMs: 6 * 3600_000,
	/** After this long waiting for the runner to be idle, new turns wait so the update can go in. */
	deadlineMs: 24 * 3600_000,
	/** The new build must be online within this long, or the previous one is put back. */
	onlineWithinMs: 2 * 60_000,
	/** A build that failed this many times is not tried again. */
	maxFailures: 2,
} as const;

export type UpdateOutcome = "installed" | "rolled_back" | "refused";

export interface UpdateHistory {
	entries: { from: string; to: string; at: string; outcome: UpdateOutcome; reason?: string }[];
	/** The build waiting to be installed, and since when (for the 24-hour deadline). */
	waiting?: { version: string; since: string };
	/** Failed tries per version. */
	failures: Record<string, number>;
	/** Shown once by the desktop app ("Updated to 0.15.0"), then cleared. */
	notice?: { to: string; at: string } | null;
	/** With automatic updates off: the newer signed build that waits for the person's "Update now", and since when. */
	available?: { version: string; since: string } | null;
	/** The person pressed "Update now" for this version: it installs like an automatic update, this once. */
	installNow?: string | null;
}

/** Whether this desktop runner installs updates by itself. On unless the person turned it off. */
export const autoUpdateOn = (dataDir: string, localServer?: boolean): boolean => {
	const config = loadPersistedConfig(dataDir);
	const local = localServer ?? (config?.apiUrl ? /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(config.apiUrl) : false);
	return local ? config?.localOnlineUpdates === true && config.autoUpdate !== false : config?.autoUpdate !== false;
};

export function setAutoUpdate(dataDir: string, on: boolean, localServer?: boolean): void {
	const config = loadPersistedConfig(dataDir);
	const local = localServer ?? (config?.apiUrl ? /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(config.apiUrl) : false);
	updatePersistedConfig(dataDir, { autoUpdate: on, ...(local ? { localOnlineUpdates: on } : {}) });
}

export const historyPath = (dataDir: string) => join(dataDir, "updates.json");

export function loadHistory(dataDir: string): UpdateHistory {
	try {
		const parsed = JSON.parse(readFileSync(historyPath(dataDir), "utf8")) as UpdateHistory;
		return { entries: parsed.entries ?? [], failures: parsed.failures ?? {}, waiting: parsed.waiting, notice: parsed.notice ?? null, available: parsed.available ?? null, installNow: parsed.installNow ?? null };
	} catch {
		return { entries: [], failures: {} };
	}
}

export function saveHistory(dataDir: string, history: UpdateHistory): void {
	writeFileAtomic(historyPath(dataDir), `${JSON.stringify({ ...history, entries: history.entries.slice(-50) }, null, 2)}\n`, 0o600);
}

export function record(history: UpdateHistory, entry: UpdateHistory["entries"][number]): UpdateHistory {
	const failures = { ...history.failures };
	if (entry.outcome !== "installed") failures[entry.to] = (failures[entry.to] ?? 0) + 1;
	const done = entry.outcome === "installed";
	return {
		...history,
		entries: [...history.entries, entry],
		failures,
		waiting: undefined,
		notice: done ? { to: entry.to, at: entry.at } : history.notice,
		available: done ? null : history.available,
		installNow: null,
	};
}

export type UpdateDecision =
	/** Nothing newer, or the newer one failed too often. */
	| { action: "none"; reason?: string }
	/** Automatic updates are off: a newer signed build waits for the person's "Update now". */
	| { action: "offer" }
	/** Install it now. */
	| { action: "install" }
	/** Install when the runner is idle (it is busy now); `drain` once the deadline passed: new turns wait. */
	| { action: "wait"; drain: boolean; since: string };

export function decideUpdate(input: { latest: string | null; current: string; busy: boolean; now: Date; history: UpdateHistory; signed: boolean; auto?: boolean }): UpdateDecision {
	const { latest, busy, now, history } = input;
	if (!latest || latest === input.current) return { action: "none" };
	if ((history.failures[latest] ?? 0) >= UPDATE_POLICY.maxFailures) return { action: "none", reason: `${latest} failed ${history.failures[latest]} times; waiting for a newer build` };
	if (!input.signed) return { action: "none", reason: `${latest} is not signed with Yard's release key` };
	if (input.auto === false && history.installNow !== latest) return { action: "offer" };
	if (!busy) return { action: "install" };
	const since = history.waiting?.version === latest ? history.waiting.since : now.toISOString();
	return { action: "wait", drain: now.getTime() - Date.parse(since) >= UPDATE_POLICY.deadlineMs, since };
}

/** What the old process leaves for the guard: where the builds are and what must come online. */
export interface GuardPlan {
	dataDir: string;
	target: string;
	previous: string;
	from: string;
	to: string;
	/** ISO time by which `to` must report connected. */
	deadline: string;
}

export const guardPlanPath = (dataDir: string) => join(dataDir, "update-guard.json");

/** The runner's own status file says the new build is connected. */
export function newBuildOnline(status: { version?: string; connected?: boolean } | null, to: string): boolean {
	return !!status && status.version === to && status.connected === true;
}

/**
 * The guard's loop: watches the status file until the new build is online (installed) or the deadline passes (put
 * the previous build back and restart). Its side effects come in as functions, so it is tested without a service.
 */
export async function runGuard(
	plan: GuardPlan,
	io: {
		readStatus: () => { version?: string; connected?: boolean } | null;
		restore: () => Promise<void>;
		restart: () => Promise<void>;
		now?: () => number;
		sleep?: (ms: number) => Promise<void>;
		pollMs?: number;
	},
): Promise<UpdateOutcome> {
	const now = io.now ?? Date.now;
	const sleep = io.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
	const deadline = Date.parse(plan.deadline);
	let history = loadHistory(plan.dataDir);
	while (now() < deadline) {
		if (newBuildOnline(io.readStatus(), plan.to)) {
			saveHistory(plan.dataDir, record(history, { from: plan.from, to: plan.to, at: new Date(now()).toISOString(), outcome: "installed" }));
			return "installed";
		}
		await sleep(io.pollMs ?? 2000);
	}
	await io.restore();
	await io.restart();
	history = loadHistory(plan.dataDir);
	saveHistory(plan.dataDir, record(history, { from: plan.from, to: plan.to, at: new Date(now()).toISOString(), outcome: "rolled_back", reason: `not online within ${Math.round(UPDATE_POLICY.onlineWithinMs / 1000)} s` }));
	return "rolled_back";
}

export function readGuardPlan(dataDir: string): GuardPlan | null {
	const path = guardPlanPath(dataDir);
	if (!existsSync(path)) return null;
	try {
		return JSON.parse(readFileSync(path, "utf8")) as GuardPlan;
	} catch {
		return null;
	}
}
