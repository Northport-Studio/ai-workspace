import { posix } from "node:path";
import type { BackgroundProcess, BoxPort } from "@yard/shared/contract";
import { withoutYardRun } from "@yard/shared/tests";
import type { BoxDriver, BoxMember, BoxSpec } from "../box/driver.ts";
import { asMember, runInBox } from "../box/driver.ts";
import { type KillRecord, recordKill } from "../box/kills.ts";
import { listBoxPorts } from "../box/port-proxy.ts";
import { log } from "../log.ts";
import { windowsProcesses, windowsSignalArgv } from "../windows/procs.ts";

/** A Windows runner in direct mode, where processes are tracked by the runner rather than read from `/proc`. */
const onWindows = (driver: BoxDriver) => process.platform === "win32" && driver.name === "process";

/**
 * Processes an agent turn left behind. Every process a turn starts inherits `YARD_TURN` and `YARD_BOX` from the
 * CLI's environment (`TurnRunner.run`), `nohup`, `setsid` and `&` children included, so `yard-procs.sh` finds them
 * in the box without relying on process groups. A process that clears its environment is not found.
 */

/** One line of `yard-procs.sh`: a process carrying a turn's tags. */
export interface TaggedProcess {
	pid: number;
	ppid: number;
	pgid: number;
	turn: string;
	box: string;
	/** Milliseconds since the epoch. */
	startedAt: number;
	cwd: string;
	args: string;
	/** The member uid it runs as (`BoxMember.user`); unset: the workspace user. Only that uid may read or signal it. */
	as?: string;
}

/** What is never a turn's own work, even when it carries the tags: the box's idle process and its init. */
const PLUMBING = /^(sleep infinity$|\/sbin\/docker-init|docker-init|tini)/;

/** `yard-procs.sh` output (see `__fixtures__/yard-procs.jsonl`). Lines that are not a process are skipped. */
export function parseTaggedProcesses(text: string): TaggedProcess[] {
	const out: TaggedProcess[] = [];
	for (const line of text.split("\n")) {
		if (!line.startsWith("{")) continue;
		try {
			const p = JSON.parse(line) as Partial<TaggedProcess>;
			if (typeof p.pid !== "number" || typeof p.turn !== "string" || !p.turn || typeof p.args !== "string") continue;
			out.push({ pid: p.pid, ppid: Number(p.ppid) || 0, pgid: Number(p.pgid) || 0, turn: p.turn, box: String(p.box ?? ""), startedAt: Number(p.startedAt) || Date.now(), cwd: String(p.cwd ?? ""), args: p.args.slice(0, 500) });
		} catch {
			// A line cut short: the process is looked at again on the next poll.
		}
	}
	return out.filter((p) => p.pid > 1 && !PLUMBING.test(p.args));
}

/**
 * Each uid processes in the box may run as: the workspace user and every member known here. A process's environment
 * (where the tags are) is readable only by its own uid, so the box is looked at as each of them in turn.
 */
function identities(spec: BoxSpec): { as: string | undefined; spec: BoxSpec }[] {
	const out: { as: string | undefined; spec: BoxSpec }[] = [{ as: undefined, spec: asMember(spec, null) }];
	const seen = new Set<number>([spec.uid]);
	for (const m of [...(spec.member ? [spec.member] : []), ...(spec.peers ?? [])] as BoxMember[]) {
		if (seen.has(m.uid)) continue;
		seen.add(m.uid);
		out.push({ as: m.user, spec: asMember(spec, m) });
	}
	return out;
}

/** Every process in the box that carries its tags, of any turn and any uid. Null when the helper could not run (the box is gone, or a hiccup). */
export async function readTaggedProcesses(driver: BoxDriver, spec: BoxSpec): Promise<TaggedProcess[] | null> {
	// Windows (direct mode): no /proc; the runner tracks what it started, by process tree (`windows/procs.ts`).
	if (onWindows(driver)) return windowsProcesses.tagged(spec.id).catch(() => null);
	const looks = await Promise.all(
		identities(spec).map(async (who) => {
			const res = await runInBox(driver, who.spec, ["sh", posix.join(driver.toolsDir, "yard-procs.sh"), spec.id], { timeoutMs: 15_000, maxBytes: 4 * 1024 * 1024 }).catch(() => null);
			if (!res || res.code !== 0) {
				log.warn("box_procs_failed", { box: spec.id, as: who.as ?? null, code: res?.code ?? null, error: res?.stderr.slice(0, 200) ?? "" });
				return null;
			}
			return parseTaggedProcesses(res.stdout).map((p) => (who.as ? { ...p, as: who.as } : p));
		}),
	);
	if (looks[0] === null && looks.every((l) => l === null)) return null;
	// Where every uid is the same one (the process driver without root), each process is seen by every look: the first wins.
	const byPid = new Map<number, TaggedProcess>();
	for (const p of looks.flatMap((l) => l ?? [])) if (!byPid.has(p.pid)) byPid.set(p.pid, p);
	return [...byPid.values()];
}

/** As `readTaggedProcesses`, empty when the helper could not run. */
export async function listTaggedProcesses(driver: BoxDriver, spec: BoxSpec): Promise<TaggedProcess[]> {
	return (await readTaggedProcesses(driver, spec)) ?? [];
}

/** The processes of one turn (all of them, children too). */
export async function listTurnProcesses(driver: BoxDriver, spec: BoxSpec, turnId: string): Promise<TaggedProcess[]> {
	return (await listTaggedProcesses(driver, spec)).filter((p) => p.turn === turnId);
}

/**
 * The processes of a turn worth naming: those whose parent is not another process of the same turn. A test runner
 * and its workers read as the one command that was started; children whose parent went away become their own.
 */
export function roots(processes: TaggedProcess[]): TaggedProcess[] {
	const pids = new Set(processes.map((p) => `${p.turn}:${p.pid}`));
	const top = processes.filter((p) => !pids.has(`${p.turn}:${p.ppid}`));
	// A check's `yard run` runs its command under a supervisor of its own (`--supervise`), outside its caller's tree, and
	// only follows it (`--follower <pid>`): the check is the supervisor, and what stops it. The follower, and the shells
	// above it, are not listed again.
	const followers = new Set(processes.flatMap((p) => {
		const m = / run --supervise \S+ (?:.* )?--follower (\d+)(?: |$)/.exec(p.args);
		return m ? [`${p.turn}:${m[1]}`] : [];
	}));
	if (!followers.size) return top;
	const hidden = new Set<string>();
	for (const key of followers) {
		for (let p = processes.find((q) => `${q.turn}:${q.pid}` === key); p; p = processes.find((q) => q.turn === p!.turn && q.pid === p!.ppid)) hidden.add(`${p.turn}:${p.pid}`);
	}
	return top.filter((p) => !hidden.has(`${p.turn}:${p.pid}`));
}

/** A tagged process as the API and the chat see it. A command run through `yard run` reads as the command itself. */
export const toBackground = (p: TaggedProcess): BackgroundProcess => ({ id: `${p.turn}:${p.pid}`, pid: p.pid, command: withoutYardRun(p.args) || p.args, startedAt: new Date(p.startedAt).toISOString(), state: "running" });

/** The ports a process, or one below it, listens on, sorted. */
export function portsOf(pid: number, ports: BoxPort[]): number[] {
	return [...new Set(ports.filter((p) => p.pid === pid || p.ancestors.includes(pid)).map((p) => p.port))].sort((a, b) => a - b);
}

/** The box's listening ports; null when they could not be listed. */
export const readBoxPorts = (driver: BoxDriver, spec: BoxSpec): Promise<BoxPort[] | null> => listBoxPorts(driver, spec).catch(() => null);

/** The process with the ports it serves: a server is not waited for (`waitsOn`). */
export function withPortsOf(p: BackgroundProcess, ports: BoxPort[]): BackgroundProcess {
	const own = p.pid > 0 ? portsOf(p.pid, ports) : [];
	const { ports: _old, ...rest } = p;
	return own.length ? { ...rest, ports: own } : rest;
}

/** Each process with the ports it serves. */
export const withPorts = (processes: BackgroundProcess[], ports: BoxPort[]): BackgroundProcess[] => processes.map((p) => withPortsOf(p, ports));

/**
 * The checks a turn started through `yard run` (`docker/box/yard.ts`), with everything below them: work meant to outlive
 * the turn when it is cut off rather than stopped by a person (`TurnRunner.runSession`, `stopLeftovers` in `runner/agent-sessions.ts`).
 */
export function yardRunWork(processes: TaggedProcess[], turnId: string | null): TaggedProcess[] {
	const own = turnId === null ? processes : processes.filter((p) => p.turn === turnId);
	return withDescendants(own, own.filter((p) => withoutYardRun(p.args) !== p.args).map((p) => p.pid));
}

/** These processes and every tagged process below them. */
function withDescendants(all: TaggedProcess[], pids: number[]): TaggedProcess[] {
	const chosen = new Set(pids);
	for (let grew = true; grew; ) {
		grew = false;
		for (const p of all) {
			if (chosen.has(p.pid) || !chosen.has(p.ppid)) continue;
			chosen.add(p.pid);
			grew = true;
		}
	}
	return all.filter((p) => chosen.has(p.pid));
}

/**
 * What to signal: a process group when its leader is one of the processes being stopped (the group is the work's
 * own), otherwise the pid alone, since the group is shared with plumbing (the CLI's, `docker exec`'s, or on the
 * `process` driver the runner's own).
 */
export function signalTargets(targets: TaggedProcess[]): string[] {
	const pids = new Set(targets.map((p) => p.pid));
	const out = new Set<string>();
	for (const p of targets) out.add(p.pgid > 1 && pids.has(p.pgid) ? `-${p.pgid}` : String(p.pid));
	return [...out];
}

const signalAs = (driver: BoxDriver, spec: BoxSpec, sig: "TERM" | "KILL", targets: string[]) =>
	onWindows(driver)
		? Promise.all(windowsSignalArgv(sig, targets).map((argv) => Bun.spawn(argv, { stdout: "ignore", stderr: "ignore", windowsHide: true }).exited)).then(() => null)
		: targets.length ? runInBox(driver, spec, ["sh", "-c", `for t; do kill -${sig} "$t" 2>/dev/null; done; exit 0`, "sh", ...targets], { timeoutMs: 15_000 }) : Promise.resolve(null);

/** Signals each process as the uid it runs as (only that uid may: a box has no capabilities). */
async function signal(driver: BoxDriver, spec: BoxSpec, sig: "TERM" | "KILL", processes: TaggedProcess[], targets: (group: TaggedProcess[]) => string[]): Promise<void> {
	const byUid = new Map<string, TaggedProcess[]>();
	for (const p of processes) byUid.set(p.as ?? "", [...(byUid.get(p.as ?? "") ?? []), p]);
	const who = identities(spec);
	await Promise.all([...byUid].map(([as, group]) => signalAs(driver, who.find((w) => (w.as ?? "") === as)?.spec ?? asMember(spec, null), sig, targets(group))));
}

/** Shells (`bash -c …`, `sh -c …`) whose command is among the work: signalled after it, so their hook can say why it ended. */
const SHELL = /^(?:\S*\/)?(?:ba|da|z)?sh(?:\s|$)/;
/** How long the commands get to end before their shells are signalled too. */
const SHELL_LAG_MS = 1_000;

/** Why work is stopped, written to the box's kill ledger before any signal (`box/kills.ts`). */
export type StopWhy = Pick<KillRecord, "reason" | "by"> & { turnId?: string | null };

/**
 * Stops processes of the box (and the tagged processes below them): SIGTERM to each one's group, or to the pid when
 * the group is not theirs alone, then SIGKILL to whatever is still alive after `graceMs`. Only processes that carry
 * this box's tags are touched. Returns the processes that were asked to stop.
 *
 * `why` goes to the box's kill ledger first. The commands go before the shells that run them: a shell ended by a
 * signal says nothing, while one whose command ended reads the ledger and names the cause in the command's output
 * ("was stopped by Yard: …").
 */
export async function stopProcesses(driver: BoxDriver, spec: BoxSpec, pids: number[], graceMs = 5_000, why: StopWhy = { reason: "leftovers_stopped", by: "Yard" }): Promise<TaggedProcess[]> {
	if (!pids.length) return [];
	const all = await listTaggedProcesses(driver, spec);
	const targets = withDescendants(all, pids.filter((pid) => all.some((p) => p.pid === pid)));
	if (!targets.length) return [];
	recordKill(spec, { reason: why.reason, by: why.by, turnId: why.turnId ?? (new Set(targets.map((t) => t.turn)).size === 1 ? targets[0]!.turn : null), pids: targets.map((t) => t.pid), box: false });
	const isShell = (t: TaggedProcess) => SHELL.test(t.args) && targets.some((c) => c.ppid === t.pid);
	const work = targets.filter((t) => !isShell(t));
	const shells = targets.filter(isShell);
	if (shells.length && work.length) {
		// Each command by itself (not its group, which a shell leads as often as not), then a moment for it to end.
		await signal(driver, spec, "TERM", work, (group) => group.map((t) => String(t.pid)));
		const lag = Date.now() + Math.min(SHELL_LAG_MS, graceMs);
		while (Date.now() < lag) {
			await new Promise((r) => setTimeout(r, Math.min(100, graceMs)));
			const now = await listTaggedProcesses(driver, spec);
			if (!work.some((t) => now.some((p) => p.pid === t.pid && p.turn === t.turn && p.startedAt === t.startedAt))) break;
		}
	}
	await signal(driver, spec, "TERM", targets, signalTargets);
	const deadline = Date.now() + graceMs;
	let alive = targets;
	while (Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, Math.min(250, graceMs)));
		const now = await listTaggedProcesses(driver, spec);
		alive = targets.filter((t) => now.some((p) => p.pid === t.pid && p.turn === t.turn && p.startedAt === t.startedAt));
		if (!alive.length) break;
	}
	if (alive.length) await signal(driver, spec, "KILL", alive, (group) => group.map((p) => String(p.pid)));
	return targets;
}

/** How often the processes of finished turns are looked at. */
const POLL_MS = 2_000;

interface Watched {
	spec: BoxSpec;
	/** By turn: what was reported last, by process id. */
	turns: Map<string, Map<string, BackgroundProcess>>;
	timer: ReturnType<typeof setInterval> | null;
	release: () => void;
	polling: boolean;
}

export interface BackgroundReport {
	workspaceId: string;
	container: string | null;
	turnId: string;
	processes: BackgroundProcess[];
}

/**
 * Follows the processes finished turns left running, per box (`workspaceId:container`), every `POLL_MS` while any
 * runs. Each change is reported for its turn, with every process the turn left (ended ones included); a turn whose
 * processes have all ended is reported once more and then forgotten. The box is held while it is watched, so the
 * idle sweeper does not stop it under the work.
 */
export class BackgroundWatcher {
	private readonly boxes = new Map<string, Watched>();

	constructor(
		private readonly driver: BoxDriver,
		private readonly hold: (spec: BoxSpec) => () => void,
		private readonly report: (report: BackgroundReport) => void,
		private readonly pollMs = POLL_MS,
	) {}

	private key(spec: BoxSpec): string {
		return `${spec.workspaceId}:${spec.container ?? ""}`;
	}

	/** The turns watched in this box. */
	turnsIn(spec: BoxSpec): string[] {
		return [...(this.boxes.get(this.key(spec))?.turns.keys() ?? [])];
	}

	/**
	 * Starts (or goes on) watching these turns in the box. `initial`: what the turn's `done` reported, so the first
	 * poll only reports a change. `announce`: each turn is reported after the first poll whatever it finds, an empty
	 * list included (after a restart, its work may have ended while the runner was away).
	 */
	watch(spec: BoxSpec, turnIds: string[], initial: BackgroundProcess[] = [], announce = false): void {
		const key = this.key(spec);
		let box = this.boxes.get(key);
		if (!box) {
			box = { spec, turns: new Map(), timer: null, release: this.hold(spec), polling: false };
			this.boxes.set(key, box);
			box.timer = setInterval(() => void this.poll(key), this.pollMs);
			box.timer.unref?.();
		}
		for (const turnId of turnIds) {
			const known = box.turns.get(turnId) ?? new Map<string, BackgroundProcess>();
			for (const p of initial) if (p.id.startsWith(`${turnId}:`)) known.set(p.id, p);
			box.turns.set(turnId, known);
		}
		void this.poll(key, announce ? new Set(turnIds) : undefined);
	}

	/** Marks processes as stopped (by whom), so they are not reported as having exited on their own. */
	stopped(spec: BoxSpec, ids: string[], by?: string): void {
		const box = this.boxes.get(this.key(spec));
		if (!box) return;
		const at = new Date().toISOString();
		for (const known of box.turns.values()) {
			for (const id of ids) {
				const p = known.get(id);
				if (p && p.state === "running") known.set(id, { ...p, state: "stopped", endedAt: at, ...(by ? { stoppedBy: by } : {}) });
			}
		}
	}

	/** Stops watching a box (it is going away). */
	forget(spec: BoxSpec): void {
		const key = this.key(spec);
		const box = this.boxes.get(key);
		if (!box) return;
		if (box.timer) clearInterval(box.timer);
		box.release();
		this.boxes.delete(key);
	}

	stopAll(): void {
		for (const box of [...this.boxes.values()]) this.forget(box.spec);
	}

	/** `announce`: turns reported even when nothing changed (they were just asked for). */
	private async poll(key: string, announce = new Set<string>()): Promise<void> {
		const box = this.boxes.get(key);
		if (!box || box.polling) {
			// A poll is under way: the turns just asked for are announced by the next one.
			if (box && announce.size) setTimeout(() => void this.poll(key, announce), 100).unref?.();
			return;
		}
		box.polling = true;
		try {
			// A box that is not running has nothing running in it; one whose listing failed for a moment is looked at again.
			const all = (await readTaggedProcesses(this.driver, box.spec)) ?? ((await this.driver.running(box.spec.id)) ? null : []);
			if (!all) return;
			// What listens on a port is a server: one that starts serving is reported as changed, and stays a server until it
			// ends. Null: not known this time.
			const ports = all.length ? await readBoxPorts(this.driver, box.spec) : [];
			const now = new Date().toISOString();
			for (const [turnId, known] of box.turns) {
				const alive = roots(all.filter((p) => p.turn === turnId)).map(toBackground);
				let changed = announce.has(turnId);
				for (const found of alive) {
					const was = known.get(found.id);
					if (was) {
						if (!ports || was.state !== "running") continue;
						const serving = withPortsOf(was, ports);
						if (!serving.ports || serving.ports.join() === (was.ports ?? []).join()) continue;
						known.set(found.id, serving);
						changed = true;
						continue;
					}
					const p = ports ? withPortsOf(found, ports) : found;
					// A child whose parent went away is named on its own from now on.
					known.set(p.id, p);
					changed = true;
				}
				// A tagged process that is not a root any more (or not there) is over only once none of its id is alive.
				const live = new Set(all.filter((p) => p.turn === turnId).map((p) => `${p.turn}:${p.pid}`));
				for (const [id, p] of known) {
					if (p.state !== "running" || live.has(id) || p.id.includes(":task:")) continue;
					known.set(id, { ...p, state: "exited", endedAt: now });
					changed = true;
				}
				const over = ![...known.values()].some((p) => p.state === "running");
				if (changed || over) this.report({ workspaceId: box.spec.workspaceId, container: box.spec.container, turnId, processes: [...known.values()] });
				if (over) box.turns.delete(turnId);
			}
			if (!box.turns.size) this.forget(box.spec);
		} catch (err) {
			log.warn("background_poll_failed", { box: box.spec.id, error: String(err) });
		} finally {
			box.polling = false;
		}
	}
}
