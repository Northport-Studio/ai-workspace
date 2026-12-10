import { log } from "./log.ts";

/** How often the timer that measures the lag is due. */
const EVERY_MS = 500;
/** A tick this late is a stall worth a log line: nothing on the runner (pongs included) was answered meanwhile. */
const STALL_MS = 2_000;
/** The worst lag is reported over this window. */
const WINDOW_MS = 60_000;

/**
 * Measures how late a timer fires on the runner's event loop. Synchronous work (a big file read, a JSON parse) holds
 * everything else back, the link's pongs included, and a stall longer than the API's silence limit costs the link:
 * each stall over 2 s is logged (`event_loop_stalled`), and `worst()` is sent with every pong.
 */
export class LoopLag {
	private timer: ReturnType<typeof setInterval> | null = null;
	private due = 0;
	/** Lags over the window, newest last, as [when, ms]. */
	private lags: [number, number][] = [];

	constructor(private readonly options: { everyMs?: number; stallMs?: number; now?: () => number } = {}) {}

	start(): void {
		if (this.timer) return;
		const every = this.options.everyMs ?? EVERY_MS;
		this.due = this.now() + every;
		this.timer = setInterval(() => this.tick(), every);
		this.timer.unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}

	/** One tick: `at` is when it fired. Public for tests. */
	tick(at = this.now()): void {
		const lag = Math.max(0, at - this.due);
		this.due = at + (this.options.everyMs ?? EVERY_MS);
		this.record(lag, at);
	}

	/** A lag measured some other way (the link's watchdog), counted like the timer's own. */
	record(lag: number, at = this.now()): void {
		this.lags = this.lags.filter(([when]) => at - when < WINDOW_MS);
		if (lag > 0) this.lags.push([at, Math.round(lag)]);
		if (lag > (this.options.stallMs ?? STALL_MS)) log.warn("event_loop_stalled", { lagMs: Math.round(lag) });
	}

	/** The worst lag of the last minute, in ms. */
	worst(at = this.now()): number {
		return this.lags.reduce((worst, [when, ms]) => (at - when < WINDOW_MS && ms > worst ? ms : worst), 0);
	}

	/** The longest the loop stalled within the last `ms` (a run's tracker waits that much longer). */
	worstWithin(ms: number, at = this.now()): number {
		return this.lags.reduce((worst, [when, lag]) => (at - when < ms && lag > worst ? lag : worst), 0);
	}

	private now(): number {
		return this.options.now?.() ?? Date.now();
	}
}
