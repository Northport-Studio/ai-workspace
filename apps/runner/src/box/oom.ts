import type { BoxDriver, BoxMemory, BoxSpec } from "./driver.ts";
import { safeList, safeRead, safeRemove } from "../fs/safe.ts";
import { log } from "../log.ts";

/** Where a box leaves its kill records (`docker/box/yard-oom.sh`), under its run directory: `/run/yard/oom` inside. */
export const OOM_DIR = "oom";

/** `cat memory.events; echo ---; cat memory.max; echo ---; cat memory.peak` of a cgroup v2 box. Null when there is no `oom_kill` line. */
export function parseCgroupMemory(text: string): BoxMemory | null {
	const [events = "", max = "", peak = ""] = text.split(/^---$/m);
	const kills = events.match(/^oom_kill (\d+)$/m);
	if (!kills) return null;
	const number = (value: string) => (/^\d+$/.test(value.trim()) ? Number(value.trim()) : null);
	return { oomKills: Number(kills[1]), limitBytes: number(max), peakBytes: number(peak) };
}

/** The shell command that prints what `parseCgroupMemory` reads. `dir` is the cgroup directory as the box sees it. */
export const cgroupMemoryScript = (dir = "/sys/fs/cgroup") => `cat ${dir}/memory.events; echo ---; cat ${dir}/memory.max; echo ---; cat ${dir}/memory.peak 2>/dev/null; true`;

/** One record the hook wrote: the command a kill happened in. */
export interface OomRecord {
	at: string;
	command: string | null;
	limitBytes: number | null;
	peakBytes: number | null;
}

/** Records older than this when they are found are from a box's earlier life, not news. */
const RECORD_MAX_AGE_MS = 10 * 60_000;

/**
 * Takes a box's kill records out of its run directory, oldest first. The box owns that directory, so it is read only
 * through `safe.ts`, and a file that is not a record is dropped.
 */
export function takeRecords(spec: Pick<BoxSpec, "runDir">, now = Date.now()): OomRecord[] {
	let names: string[];
	try {
		names = safeList(spec.runDir, OOM_DIR).filter((name) => /^\d{1,13}-\d{1,10}\.json$/.test(name));
	} catch {
		return [];
	}
	const records: OomRecord[] = [];
	for (const name of names.sort((a, b) => Number(a.split("-")[0]) - Number(b.split("-")[0]) || a.localeCompare(b))) {
		const path = `${OOM_DIR}/${name}`;
		try {
			const raw = JSON.parse(safeRead(spec.runDir, path, 16 * 1024)?.toString("utf8") ?? "null") as Record<string, unknown> | null;
			const at = typeof raw?.at === "string" && !Number.isNaN(Date.parse(raw.at)) ? raw.at : new Date(Number(name.split("-")[0]) * 1000).toISOString();
			if (raw && now - Date.parse(at) <= RECORD_MAX_AGE_MS) {
				const bytes = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);
				records.push({ at, command: typeof raw.command === "string" && raw.command.trim() ? raw.command.slice(0, 300) : null, limitBytes: bytes(raw.limitBytes), peakBytes: bytes(raw.peakBytes) });
			}
		} catch {
			// Not a record (the box can write anything here): dropped below all the same.
		}
		try {
			safeRemove(spec.runDir, path);
		} catch {
			// Gone already.
		}
	}
	return records;
}

/** What the runner reports for a kill (`box.oom`). */
export interface BoxOom {
	workspaceId: string;
	container: string | null;
	at: string;
	command: string | null;
	limitBytes: number | null;
	peakBytes: number | null;
	turnId: string | null;
}

export interface OomWatcherDeps {
	driver: BoxDriver;
	/** The boxes this runner has handed out specs for. */
	specs(): BoxSpec[];
	/** Whether a turn or a terminal holds the box now: those are polled for kills outside a bash command too. */
	busy(boxId: string): boolean;
	/** The turn running in the box now (the newest), if any. */
	turnIn(boxId: string): string | null;
	emit(event: BoxOom): void;
	/** How often run directories are looked at (and busy boxes' cgroups read). */
	pollMs?: number;
	/** How long a Docker `oom` event waits for the hook's record of the same kill. */
	settleMs?: number;
}

/** One line of `docker events --format '{{json .}}'`: the box an `oom` event is about, or null. */
export function parseOomEvent(line: string): string | null {
	try {
		const event = JSON.parse(line) as { Action?: string; status?: string; Actor?: { Attributes?: Record<string, string> } };
		if ((event.Action ?? event.status) !== "oom") return null;
		return event.Actor?.Attributes?.["yard.box"] ?? null;
	} catch {
		return null;
	}
}

/**
 * Notices when the kernel ends a process in a box for memory, and reports each once (`box.oom`), with the command it
 * happened in when the box's bash hook recorded one.
 *
 * Three things make it look: a Docker `oom` event, a record in a box's run directory (looked for every few seconds,
 * on the host, which costs nothing), and, for boxes a turn or terminal holds, the cgroup's `oom_kill` count read on
 * the same beat (kills outside a bash command, and Docker versions that send no event for a child process). Whatever
 * made it look, a kill counts once: the last `oom_kill` count reported is kept per box.
 */
export class OomWatcher {
	private readonly reported = new Map<string, number>();
	/** Kill counts a turn reported itself (`seen`). */
	private readonly claimed = new Map<string, number>();
	private readonly checking = new Map<string, Promise<void>>();
	private timer: ReturnType<typeof setInterval> | null = null;
	private events: { kill(): void } | null = null;
	private stopped = true;

	constructor(private readonly deps: OomWatcherDeps) {}

	start(): void {
		if (!this.stopped) return;
		this.stopped = false;
		this.timer = setInterval(() => void this.poll(), this.deps.pollMs ?? 5_000);
		this.timer.unref?.();
		if (this.deps.driver.name === "docker") this.listen();
	}

	stop(): void {
		this.stopped = true;
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
		this.events?.kill();
		this.events = null;
	}

	/** A box started or went away: its cgroup (and count) is new next time. */
	forget(boxId: string): void {
		this.reported.delete(boxId);
		this.claimed.delete(boxId);
	}

	/** A kill the caller has reported itself (the agent CLI's own, in its turn's error): not reported again. */
	seen(boxId: string, oomKills: number): void {
		this.reported.set(boxId, Math.max(this.reported.get(boxId) ?? 0, oomKills));
		this.claimed.set(boxId, Math.max(this.claimed.get(boxId) ?? 0, oomKills));
	}

	/** Looks at one box now. Calls for the same box run one after the other. */
	check(spec: BoxSpec, options: { read?: boolean; settleMs?: number } = {}): Promise<void> {
		const previous = this.checking.get(spec.id) ?? Promise.resolve();
		const next = previous
			.then(() => this.look(spec, options))
			.catch((err) => log.warn("oom_check_failed", { boxId: spec.id, error: String(err) }))
			.finally(() => {
				if (this.checking.get(spec.id) === next) this.checking.delete(spec.id);
			});
		this.checking.set(spec.id, next);
		return next;
	}

	private async poll(): Promise<void> {
		await Promise.all(this.deps.specs().map((spec) => this.check(spec, { read: this.deps.busy(spec.id) })));
	}

	private async look(spec: BoxSpec, options: { read?: boolean; settleMs?: number }): Promise<void> {
		if (options.settleMs) await new Promise((resolve) => setTimeout(resolve, options.settleMs));
		let records = takeRecords(spec);
		if (!records.length && !options.read) return;
		const memory = await this.deps.driver.memory(spec).catch(() => null);
		const last = this.reported.get(spec.id);
		if (memory) this.reported.set(spec.id, Math.max(last ?? 0, memory.oomKills));
		// Without a record only a rise in the count is news; a box seen for the first time sets where counting starts.
		const rose = !!memory && last !== undefined && memory.oomKills > last;
		if (!records.length && !rose) return;
		// Read between the kill and the hook writing its record: the record, with the command, follows in a moment. Or
		// the kill was the agent CLI's own, and its turn says so in its error.
		if (!records.length) {
			await new Promise((resolve) => setTimeout(resolve, this.deps.settleMs ?? 1_000));
			records = takeRecords(spec);
			if (!records.length && memory && (this.claimed.get(spec.id) ?? 0) >= memory.oomKills) return;
		}
		// A record whose kill was already counted (reported by the turn, say) is not news either.
		if (records.length && memory && last !== undefined && !rose) return;
		const record = records.at(-1);
		this.deps.emit({
			workspaceId: spec.workspaceId,
			container: spec.container,
			at: record?.at ?? new Date().toISOString(),
			command: record?.command ?? null,
			limitBytes: memory?.limitBytes ?? record?.limitBytes ?? null,
			peakBytes: memory?.peakBytes ?? record?.peakBytes ?? null,
			turnId: this.deps.turnIn(spec.id),
		});
	}

	/** `docker events` for `oom`, started again whenever it ends. */
	private listen(): void {
		if (this.stopped) return;
		const proc = Bun.spawn(["docker", "events", "--filter", "type=container", "--filter", "event=oom", "--filter", "label=yard.box", "--format", "{{json .}}"], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
		this.events = { kill: () => proc.kill() };
		void (async () => {
			const decoder = new TextDecoder();
			let buffer = "";
			for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
				buffer += decoder.decode(chunk, { stream: true });
				let nl: number;
				while ((nl = buffer.indexOf("\n")) !== -1) {
					const boxId = parseOomEvent(buffer.slice(0, nl));
					buffer = buffer.slice(nl + 1);
					const spec = boxId ? this.deps.specs().find((s) => s.id === boxId) : undefined;
					// The hook writes its record as the killed command's shell exits: a moment later.
					if (spec) void this.check(spec, { read: true, settleMs: this.deps.settleMs ?? 1_000 });
				}
			}
			await proc.exited;
			if (this.stopped) return;
			const again = setTimeout(() => this.listen(), 5_000);
			again.unref?.();
		})();
	}
}
