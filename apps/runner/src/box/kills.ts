import { safeList, safeRead, safeRemove, safeWrite } from "../fs/safe.ts";
import { log } from "../log.ts";
import type { BoxSpec } from "./driver.ts";

/**
 * The kill ledger: before the runner ends work in a box (a process, or the whole box), it says why in a record under
 * the box's run directory, `/run/yard/kills/` inside. The box's bash hook (`docker/box/yard-oom.sh`) reads it when a
 * command ends by a signal, so the command's own output names the cause ("was stopped by Yard: …") instead of a bare
 * exit 137; `yard run` reads it for how a check ended.
 *
 * The run directory belongs to the box user, so it is written and read only through `safe.ts`. A record lives
 * `KILL_RECORD_MAX_AGE_MS`; the hook only counts records written after its command started.
 */
export const KILLS_DIR = "kills";

/** Records older than this are dropped: they explain no kill that happens now. */
export const KILL_RECORD_MAX_AGE_MS = 10 * 60_000;

export type KillReason = "turn_cancelled" | "leftovers_stopped" | "user_stopped" | "background_cap" | "idle_stop" | "load_pause" | "box_replaced" | "workspace_stopped" | "box_removed" | "runner_update";

export interface KillRecord {
	at: string;
	reason: KillReason;
	/** The processes signalled; empty when the whole box is stopped. */
	pids: number[];
	/** The whole box is stopped or removed (`docker stop`, `docker rm -f`). */
	box: boolean;
	turnId: string | null;
	/** "Yard", a person's name, or the agent. */
	by: string | null;
}

/** What the record says in a `yard:` line: "… was stopped by Yard: <why>." */
export function killWhy(record: Pick<KillRecord, "reason" | "by">): string {
	switch (record.reason) {
		case "turn_cancelled":
			return "the agent turn it belonged to was stopped";
		case "leftovers_stopped":
			return "an earlier session left it running, and a new turn started in this box";
		case "user_stopped":
			return record.by && record.by !== "Yard" ? `${record.by} stopped it` : "it was stopped from the chat";
		case "background_cap":
			return "the agent's background shells ran past their time cap";
		case "idle_stop":
			return "the box was stopped after a while with no activity";
		case "load_pause":
			return "the box was paused because the computer was under heavy load";
		case "box_replaced":
			return "the box was replaced to apply new settings";
		case "workspace_stopped":
			return "the workspace's boxes were stopped";
		case "box_removed":
			return "the box was removed (its project or workspace was closed or moved)";
		case "runner_update":
			return "the computer restarted for an update";
	}
}

let seq = 0;
const NAME = /^\d{1,13}-\d{1,10}\.json$/;

/**
 * Writes a record before the signal goes out. Never throws: a box whose run directory cannot be written (it was
 * never started, or it is going away) is stopped all the same. Old records are dropped on the way.
 */
export function recordKill(spec: Pick<BoxSpec, "id" | "runDir">, record: Omit<KillRecord, "at"> & { at?: string }, now = Date.now()): void {
	const at = record.at ?? new Date(now).toISOString();
	const body = {
		at,
		// Seconds since the epoch, for the hook, which compares it with its command's start using builtins only.
		atEpoch: Math.floor(Date.parse(at) / 1000),
		reason: record.reason,
		why: killWhy(record).replace(/["\\\n\r\t]/g, " "),
		pids: record.pids.filter((pid) => Number.isInteger(pid) && pid > 0).slice(0, 2000),
		box: record.box,
		turnId: record.turnId,
		by: record.by,
	};
	try {
		pruneKills(spec, now);
		safeWrite(spec.runDir, `${KILLS_DIR}/${Math.floor(now / 1000)}-${process.pid % 100_000}${(++seq % 100_000).toString().padStart(5, "0")}.json`, `${JSON.stringify(body)}\n`, 0o644);
	} catch (err) {
		log.warn("kill_record_failed", { boxId: spec.id, reason: record.reason, error: String(err) });
	}
}

/** The box's records, oldest first: old ones and files that are not records are removed. */
export function readKills(spec: Pick<BoxSpec, "runDir">, now = Date.now()): KillRecord[] {
	let names: string[];
	try {
		names = safeList(spec.runDir, KILLS_DIR);
	} catch {
		return [];
	}
	const out: (KillRecord & { t: number })[] = [];
	for (const name of names) {
		const path = `${KILLS_DIR}/${name}`;
		const record = NAME.test(name) ? parse(safeReadQuiet(spec.runDir, path)) : null;
		if (!record || now - Date.parse(record.at) > KILL_RECORD_MAX_AGE_MS) {
			removeQuiet(spec.runDir, path);
			continue;
		}
		out.push({ ...record, t: Date.parse(record.at) });
	}
	return out.sort((a, b) => a.t - b.t).map(({ t: _t, ...record }) => record);
}

/** Drops what is too old to explain anything, and what is not a record. */
export function pruneKills(spec: Pick<BoxSpec, "runDir">, now = Date.now()): void {
	readKills(spec, now);
}

function parse(raw: Buffer | null): KillRecord | null {
	if (!raw) return null;
	try {
		const r = JSON.parse(raw.toString("utf8")) as Record<string, unknown>;
		if (typeof r.at !== "string" || Number.isNaN(Date.parse(r.at)) || typeof r.reason !== "string") return null;
		return {
			at: r.at,
			reason: r.reason as KillReason,
			pids: Array.isArray(r.pids) ? r.pids.filter((p): p is number => Number.isInteger(p) && (p as number) > 0) : [],
			box: r.box === true,
			turnId: typeof r.turnId === "string" ? r.turnId : null,
			by: typeof r.by === "string" ? r.by : null,
		};
	} catch {
		return null;
	}
}

function safeReadQuiet(root: string, path: string): Buffer | null {
	try {
		return safeRead(root, path, 64 * 1024);
	} catch {
		return null;
	}
}

function removeQuiet(root: string, path: string): void {
	try {
		safeRemove(root, path);
	} catch {
		// Gone already.
	}
}
