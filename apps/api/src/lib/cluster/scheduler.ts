/**
 * The API's periodic jobs, in one place. Each job runs under its cluster lock (`Cluster.leader`), so with several API
 * processes one of them does it, unless it looks after this process's own state (`leader: false`). Every wait is
 * jittered (±10 %), so processes started together do not all reach for the database at the same moment, and the next
 * run is counted from the end of the last one, so a slow pass never overlaps the next.
 */

type Leader = (name: string, job: () => Promise<void>) => Promise<void>;

export interface EveryOptions {
	/** False: runs on every process (it sweeps what this process holds in memory). Default: on the lock's holder only. */
	leader?: boolean;
	/** The first run this long after start, instead of one (jittered) period. */
	firstMs?: number;
}

/** How far each wait may stray from the period, either way. */
export const JITTER = 0.1;

export class Scheduler {
	private readonly timers = new Set<ReturnType<typeof setTimeout>>();
	private stopped = false;

	constructor(
		private readonly leader: Leader,
		private readonly random: () => number = Math.random,
	) {}

	/** `ms`, moved by up to ±10 %. */
	jittered(ms: number): number {
		return Math.round(ms * (1 + JITTER * (2 * this.random() - 1)));
	}

	/** Runs `job` about every `everyMs`, until the returned function or `stop()` is called. Failures are logged. */
	every(name: string, everyMs: number, job: () => unknown, options: EveryOptions = {}): () => void {
		let timer: ReturnType<typeof setTimeout> | null = null;
		let cancelled = false;
		const arm = (ms: number) => {
			if (cancelled || this.stopped) return;
			const t = setTimeout(() => void run(t), ms);
			t.unref?.();
			this.timers.add(t);
			timer = t;
		};
		const run = async (t: ReturnType<typeof setTimeout>) => {
			this.timers.delete(t);
			if (cancelled || this.stopped) return;
			try {
				if (options.leader === false) await job();
				else await this.leader(name, async () => void (await job()));
			} catch (err) {
				console.error(JSON.stringify({ tag: "job_failed", job: name, error: String(err) }));
			}
			arm(this.jittered(everyMs));
		};
		arm(options.firstMs ?? this.jittered(everyMs));
		return () => {
			cancelled = true;
			if (timer) {
				clearTimeout(timer);
				this.timers.delete(timer);
			}
		};
	}

	/** Runs `job` once now, under its lock like `every` (the holder runs it; elsewhere nothing happens). */
	async runOnce(name: string, job: () => unknown): Promise<void> {
		if (this.stopped) return;
		await this.leader(name, async () => void (await job()));
	}

	/** At shutdown: no job starts after this (one already running finishes). */
	stop(): void {
		this.stopped = true;
		for (const t of this.timers) clearTimeout(t);
		this.timers.clear();
	}
}
