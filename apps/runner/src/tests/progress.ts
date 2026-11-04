import { type TestRun, TestRunDir, type TestRunState } from "@yard/shared/contract";
import { OOM_EXIT, OutputProgressReader, ProgressFileReader, testRunLabel } from "@yard/shared/tests";
import type { BoxSpec } from "../box/driver.ts";
import { safeList, safeRead, safeReadFrom, safeRemove, safeRemoveDir } from "../fs/safe.ts";
import { log } from "../log.ts";

/**
 * Test runs in progress. A command run through `yard run` in a box (`docker/box/yard.ts`) leaves its output, and a
 * progress file it may write itself, under `<run dir>/runs/<id>/`. `TestRunTracker` follows those directories while
 * a turn or terminal runs in the box, and for as long as a run in it is still going, and reports each run whenever it
 * changed. The box owns that directory, so everything in it is read through the path jail and nothing in it is
 * trusted: sizes are capped, names are checked, and what cannot be read is skipped.
 */

/** Under a box's run directory. */
export const RUNS_DIR = "runs";
const RUN_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Directories the runner made for a suite it runs itself (`runSuite`): not `yard run`'s, so not followed here. */
export const SUITE_PREFIX = "suite-";
const POLL_MS = 1_000;
/** A run whose `yard run` neither reported an end nor wrote its `alive` file for this long is over. */
const DEAD_AFTER_MS = 30_000;
/** How much of a log is read per look: a run that writes faster is caught up with over the next ones. */
const READ_BYTES = 2 * 1024 * 1024;

export interface TestRunReport {
	workspaceId: string;
	container: string | null;
	run: TestRun;
}

/**
 * How a command ended, from its exit code or the signal that ended it. A SIGKILL is `oom` only when `yard run` saw the
 * box's memory-kill count rise while it ran (`oom`); any other SIGKILL is `killed` (its `cause` says by what, when
 * `yard run` could tell), never guessed to be memory.
 */
export function endState(end: { exitCode: number | null; signal?: string | null; timedOut?: boolean; oom?: boolean | null }, failed: number): Exclude<TestRunState, "running"> {
	if (end.timedOut) return "timed_out";
	if (end.oom === true) return "oom";
	if (end.signal === "SIGKILL" || end.exitCode === OOM_EXIT) return "killed";
	if (end.signal || end.exitCode === null || end.exitCode === 143 || end.exitCode === 130 || end.exitCode === 129) return "stopped";
	return end.exitCode === 0 && failed === 0 ? "passed" : "failed";
}

/**
 * One run's output and progress file, read as they grow, as a `TestRun`. The progress file wins over the output from
 * its first readable line on; output no reader recognises gives no counts, only its last line.
 */
export class RunProgress {
	readonly #out = new OutputProgressReader();
	readonly #file = new ProgressFileReader();
	readonly #outText = new TextDecoder();
	readonly #fileText = new TextDecoder();
	#lastReportAt: string | null;

	constructor(private readonly base: Pick<TestRun, "id" | "command" | "label" | "repo" | "dir" | "origin" | "processId" | "startedAt">) {
		this.#lastReportAt = base.startedAt;
	}

	output(chunk: Uint8Array, at = new Date()): void {
		if (!chunk.length) return;
		this.#out.push(this.#outText.decode(chunk, { stream: true }));
		this.#lastReportAt = at.toISOString();
	}

	file(chunk: Uint8Array, at = new Date()): void {
		if (!chunk.length) return;
		this.#file.push(this.#fileText.decode(chunk, { stream: true }));
		this.#lastReportAt = at.toISOString();
	}

	run(end?: RunEnd): TestRun {
		const out = this.#out.snapshot();
		const counted = this.#file.seen ? this.#file.snapshot() : out;
		const source = this.#file.seen ? "file" : out.tool ? "output" : "activity";
		return {
			...this.base,
			source,
			tool: out.tool,
			unit: counted.unit,
			passed: counted.passed,
			failed: counted.failed,
			skipped: counted.skipped,
			total: counted.total,
			totalKind: counted.total === null ? null : "exact",
			current: end ? null : counted.current,
			failures: counted.failures.map((f) => ({ file: f.file.slice(0, 400), name: f.name.slice(0, 400) })),
			lastLine: end?.lost ? LOST_LINE : out.lastLine,
			lastReportAt: this.#lastReportAt,
			state: end ? (end.state ?? endState(end, counted.failed)) : "running",
			endedAt: end ? (end.endedAt ?? new Date().toISOString()) : null,
			exitCode: end?.exitCode ?? null,
			...(end?.cause ? { cause: end.cause } : {}),
		};
	}
}

interface Followed {
	progress: RunProgress;
	outOffset: number;
	fileOffset: number;
	/** When the run started (`meta.json`): the heartbeat counts from it until `alive` can be read. */
	startedAt: number;
	/** When a look first found the heartbeat stale; null while it is fresh. */
	staleSince: number | null;
	/** How it ended, once known: the rest of its log is read over the next looks before it is reported. */
	end: RunEnd | null;
	/** What was reported last, to report only changes. */
	sent: string;
}

interface WatchedBox {
	spec: BoxSpec;
	holders: number;
	timer: ReturnType<typeof setInterval>;
	runs: Map<string, Followed>;
	/** Directories that are not a run (no readable `meta.json`), and when they were first seen. */
	unreadable: Map<string, number>;
}

type RunEnd = { exitCode: number | null; signal?: string | null; timedOut?: boolean; endedAt?: string; state?: Exclude<TestRunState, "running">; lost?: boolean; oom?: boolean | null; cause?: string | null };

/** What a run reads as when its `yard run` stopped reporting without saying how it ended. */
const LOST_LINE = "Yard lost track of this run: it stopped reporting without saying how it ended.";

const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.length > 0 ? v.slice(0, max) : null);

export class TestRunTracker {
	private readonly boxes = new Map<string, WatchedBox>();

	constructor(
		private readonly report: (report: TestRunReport) => void,
		private readonly pollMs = POLL_MS,
		private readonly options: {
			/** The longest the runner's own event loop stalled within the last `ms` (`LoopLag.worstWithin`). */
			stalledMs?: (ms: number) => number;
			/** Tests: how long a heartbeat may be silent (`DEAD_AFTER_MS`). */
			deadAfterMs?: number;
		} = {},
	) {}

	/** Follows the box's runs until every holder has let go and no run in it is still going. */
	hold(spec: BoxSpec): () => void {
		let box = this.boxes.get(spec.id);
		if (!box) {
			const created: WatchedBox = { spec, holders: 0, runs: new Map(), unreadable: new Map(), timer: setInterval(() => this.sweep(created), this.pollMs) };
			created.timer.unref?.();
			this.boxes.set(spec.id, created);
			box = created;
		}
		box.holders++;
		let released = false;
		return () => {
			if (released) return;
			released = true;
			const current = this.boxes.get(spec.id);
			if (!current) return;
			current.holders--;
			// One more look: a run that ended with the turn is reported before the box is let go.
			this.sweep(current);
		};
	}

	/** Looks at a box once more, when something else says work is still running in it (a turn's background processes). */
	watch(spec: BoxSpec): void {
		this.hold(spec)();
	}

	stop(): void {
		for (const box of this.boxes.values()) clearInterval(box.timer);
		this.boxes.clear();
	}

	private sweep(box: WatchedBox): void {
		const { spec } = box;
		try {
			for (const name of safeList(spec.runDir, RUNS_DIR)) {
				if (!RUN_NAME.test(name) || name.startsWith(SUITE_PREFIX)) continue;
				const followed = box.runs.get(name) ?? this.open(box, name);
				if (followed) this.read(box, name, followed);
			}
		} catch (err) {
			log.warn("test_runs_sweep_failed", { boxId: spec.id, error: String(err) });
		}
		if (box.holders <= 0 && box.runs.size === 0) {
			clearInterval(box.timer);
			this.boxes.delete(spec.id);
		}
	}

	private open(box: WatchedBox, name: string): Followed | null {
		const { spec } = box;
		const dir = `${RUNS_DIR}/${name}`;
		let meta: Record<string, unknown> | null = null;
		try {
			meta = JSON.parse(safeRead(spec.runDir, `${dir}/meta.json`, 16 * 1024)?.toString("utf8") ?? "null");
		} catch {
			meta = null;
		}
		const command = text(meta?.command, 2000);
		const startedAt = text(meta?.startedAt, 40);
		if (!meta || !command || !startedAt || Number.isNaN(Date.parse(startedAt))) {
			// `yard run` writes it at once: a directory still without one after a while is not a run, and goes.
			const first = box.unreadable.get(name) ?? Date.now();
			box.unreadable.set(name, first);
			if (Date.now() - first > DEAD_AFTER_MS) this.remove(box, name);
			return null;
		}
		box.unreadable.delete(name);
		const repo = text(meta.repo, 100);
		// `yard run` in `apps/runner` of the checkout: where the same command runs again on the base (`yard tests base`).
		const inRepo = TestRunDir.safeParse(typeof meta.dir === "string" ? meta.dir.replace(/\/+$/, "") : null);
		const turn = text(meta.turn, 100);
		const pid = typeof meta.pid === "number" && Number.isInteger(meta.pid) ? meta.pid : null;
		const followed: Followed = {
			progress: new RunProgress({
				id: `${spec.id}:${name}`.slice(0, 100),
				command,
				label: testRunLabel(command),
				repo: repo && /^[A-Za-z0-9._-]+$/.test(repo) && repo !== "." && repo !== ".." ? repo : null,
				...(inRepo.success && repo ? { dir: inRepo.data } : {}),
				origin: "agent",
				processId: turn && pid ? `${turn}:${pid}`.slice(0, 200) : null,
				startedAt: new Date(Date.parse(startedAt)).toISOString(),
			}),
			outOffset: 0,
			fileOffset: 0,
			startedAt: Date.parse(startedAt),
			staleSince: null,
			end: null,
			sent: "",
		};
		box.runs.set(name, followed);
		return followed;
	}

	private read(box: WatchedBox, name: string, followed: Followed): void {
		const { spec } = box;
		const dir = `${RUNS_DIR}/${name}`;
		// The end is looked for first: what the log holds by then is all of it, and is read below.
		followed.end ??= this.ended(spec, dir, followed);
		const end = followed.end;
		// A slice per look, also once it ended: a 64 MB log read in one go would hold the runner's event loop (and its
		// pongs) for that long. The end is reported once the log is read to its end.
		let rest = false;
		const out = safeReadFrom(spec.runDir, `${dir}/output.log`, followed.outOffset, READ_BYTES);
		if (out && out.data.length > 0) {
			followed.outOffset = out.offset;
			followed.progress.output(out.data);
			rest = out.offset < out.size;
		}
		const file = safeReadFrom(spec.runDir, `${dir}/progress.jsonl`, followed.fileOffset, READ_BYTES);
		if (file?.data.length) {
			followed.fileOffset = file.offset;
			followed.progress.file(file.data);
		}
		if (end && rest) return;
		const run = followed.progress.run(end ?? undefined);
		const now = JSON.stringify(run);
		if (now !== followed.sent) {
			followed.sent = now;
			this.report({ workspaceId: spec.workspaceId, container: spec.container, run });
		}
		if (end) {
			box.runs.delete(name);
			this.remove(box, name);
		}
	}

	/**
	 * How a run ended, or null while it runs. `end.json` says it; without one, a run whose heartbeat (`alive`, every
	 * 5 s) went stale is over only when two looks at least `DEAD_AFTER_MS` apart both find it stale, and then longer
	 * still when the runner itself stalled meanwhile (its own lag is no sign of the run's). An `alive` that cannot be
	 * read (empty, half written, gone) says nothing: the heartbeat then counts from the run's start.
	 */
	private ended(spec: BoxSpec, dir: string, followed: Followed): RunEnd | null {
		const raw = safeRead(spec.runDir, `${dir}/end.json`, 4096);
		if (raw) {
			try {
				const e = JSON.parse(raw.toString("utf8")) as Record<string, unknown>;
				const endedAt = text(e.endedAt, 40);
				return {
					exitCode: typeof e.exitCode === "number" && Number.isInteger(e.exitCode) ? e.exitCode : null,
					signal: text(e.signal, 20),
					timedOut: e.timedOut === true,
					...(endedAt && !Number.isNaN(Date.parse(endedAt)) ? { endedAt: new Date(Date.parse(endedAt)).toISOString() } : {}),
					...(typeof e.oom === "boolean" ? { oom: e.oom } : {}),
					...(text(e.cause, 400) ? { cause: text(e.cause, 400) } : {}),
				};
			} catch {
				return { exitCode: null, signal: "SIGKILL", timedOut: false };
			}
		}
		const now = Date.now();
		const beat = Number(safeRead(spec.runDir, `${dir}/alive`, 32)?.toString("utf8").trim() || Number.NaN);
		const last = Number.isFinite(beat) && beat > 0 ? Math.max(beat, followed.startedAt) : followed.startedAt;
		const deadAfter = this.options.deadAfterMs ?? DEAD_AFTER_MS;
		if (now - last < deadAfter) {
			followed.staleSince = null;
			return null;
		}
		followed.staleSince ??= now;
		const wait = deadAfter + (this.options.stalledMs?.(deadAfter * 3) ?? 0);
		if (now - followed.staleSince < wait) return null;
		// `yard run` itself is gone without a word: nothing says how its command ended, so it reads as lost, not stopped by a signal.
		log.warn("test_run_lost", { boxId: spec.id, run: dir, staleForMs: now - last });
		return { exitCode: null, signal: null, timedOut: false, state: "stopped", lost: true };
	}

	/** A run that is over leaves nothing behind: its output was the command's own, which the agent has. */
	private remove(box: WatchedBox, name: string): void {
		const dir = `${RUNS_DIR}/${name}`;
		for (const file of safeList(box.spec.runDir, dir)) safeRemove(box.spec.runDir, `${dir}/${file}`);
		safeRemoveDir(box.spec.runDir, dir);
		box.unreadable.delete(name);
	}
}
