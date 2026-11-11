/**
 * A timer that can be held: a toast's time runs out only while nobody points at it or has focus in it. Paused, the
 * time left is kept; resumed, it runs on from there. `cancel` ends it without calling `onend`.
 */

/** The clock a countdown reads; tests pass their own. */
export interface Clock {
	now(): number;
	setTimeout(run: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

export const realClock: Clock = {
	now: () => Date.now(),
	setTimeout: (run, ms) => setTimeout(run, ms),
	clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class Countdown {
	#left: number;
	#startedAt = 0;
	#handle: unknown = null;
	#paused = false;
	#done = false;
	#onend: () => void;
	#clock: Clock;

	constructor(ms: number, onend: () => void, clock: Clock = realClock) {
		this.#left = ms;
		this.#onend = onend;
		this.#clock = clock;
		this.#start();
	}

	/** How long until it ends, as of now. */
	get left(): number {
		if (this.#done) return 0;
		return this.#paused ? this.#left : Math.max(0, this.#left - (this.#clock.now() - this.#startedAt));
	}

	get paused(): boolean {
		return this.#paused;
	}

	get done(): boolean {
		return this.#done;
	}

	pause(): void {
		if (this.#paused || this.#done) return;
		this.#left = this.left;
		this.#paused = true;
		this.#clock.clearTimeout(this.#handle);
		this.#handle = null;
	}

	resume(): void {
		if (!this.#paused || this.#done) return;
		this.#paused = false;
		this.#start();
	}

	cancel(): void {
		if (this.#done) return;
		this.#done = true;
		this.#clock.clearTimeout(this.#handle);
		this.#handle = null;
	}

	#start(): void {
		this.#startedAt = this.#clock.now();
		this.#handle = this.#clock.setTimeout(() => {
			if (this.#done || this.#paused) return;
			this.#done = true;
			this.#onend();
		}, this.#left);
	}
}
