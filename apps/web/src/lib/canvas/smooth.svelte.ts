import type { Point } from "./geometry.ts";

/** Time constant of the easing: after τ ms a value has covered about 63% of the way to its target. */
const TAU_MS = 80;
/** Closer than this (canvas px) to its target, a value is put on it and stops moving. */
const SETTLE_PX = 0.5;
/** A jump farther than this (canvas px) is not animated: the value is put on its target at once. */
const SNAP_PX = 2000;

export interface SmoothOptions {
	tau?: number;
	/** Schedules the next frame; `requestAnimationFrame` in the browser. */
	frame?: (step: (now: number) => void) => unknown;
	/** The current time in ms, on the same clock as `frame`'s argument. */
	now?: () => number;
	/** Put every value on its target at once (`prefers-reduced-motion`). */
	reduced?: () => boolean;
}

function browserReduced(): boolean {
	return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Remote positions that arrive a few times a second, eased so they glide instead of jumping. One target and one
 * shown value per key; a single animation frame loop moves every shown value toward its target and stops once all
 * of them have settled, so it costs nothing while nobody moves.
 *
 * `value(key, target)` may be called from a `$derived`: it records the target without touching reactive state, and
 * the derived re-runs on each frame of the loop through `frame`.
 */
export class Smoother {
	/** Bumped on every animation frame, so a reader of `value` re-runs while values move. */
	frameCount = $state(0);
	readonly #shown = new Map<string, { x: number; y: number; tx: number; ty: number }>();
	readonly #tau: number;
	readonly #frame: (step: (now: number) => void) => unknown;
	readonly #now: () => number;
	readonly #reduced: () => boolean;
	#running = false;
	#last = 0;

	constructor(options: SmoothOptions = {}) {
		this.#tau = options.tau ?? TAU_MS;
		this.#frame = options.frame ?? ((step) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(step) : setTimeout(() => step(performance.now()), 16)));
		this.#now = options.now ?? (() => performance.now());
		this.#reduced = options.reduced ?? browserReduced;
	}

	/** True while the loop is scheduled. */
	get running(): boolean {
		return this.#running;
	}

	/**
	 * The shown value for `key`, now heading for `target`. A key seen for the first time, seen again after `null`, or
	 * whose target jumped very far, is put on its target at once. `null` forgets the key.
	 */
	value(key: string, target: Point | null): Point | null {
		void this.frameCount;
		if (!target) {
			this.#shown.delete(key);
			return null;
		}
		const shown = this.#shown.get(key);
		if (!shown || this.#reduced() || Math.hypot(target.x - shown.x, target.y - shown.y) > SNAP_PX) {
			this.#shown.set(key, { x: target.x, y: target.y, tx: target.x, ty: target.y });
			return { x: target.x, y: target.y };
		}
		shown.tx = target.x;
		shown.ty = target.y;
		if (shown.x !== shown.tx || shown.y !== shown.ty) this.#start();
		return { x: shown.x, y: shown.y };
	}

	/** Forgets every key not in `keep` (people who left), so they appear without easing when they come back. */
	retain(keep: Iterable<string>): void {
		const live = new Set(keep);
		for (const key of this.#shown.keys()) if (!live.has(key)) this.#shown.delete(key);
	}

	#start(): void {
		if (this.#running) return;
		this.#running = true;
		this.#last = this.#now();
		this.#frame((now) => this.#step(now));
	}

	#step(now: number): void {
		const dt = Math.max(0, now - this.#last);
		this.#last = now;
		// Frame-rate independent: the same share of the remaining distance per ms, however long the frame took.
		const k = this.#reduced() ? 1 : 1 - Math.exp(-dt / this.#tau);
		let moving = false;
		for (const v of this.#shown.values()) {
			v.x += (v.tx - v.x) * k;
			v.y += (v.ty - v.y) * k;
			if (Math.abs(v.tx - v.x) < SETTLE_PX && Math.abs(v.ty - v.y) < SETTLE_PX) {
				v.x = v.tx;
				v.y = v.ty;
			} else moving = true;
		}
		this.frameCount++;
		if (moving) this.#frame((t) => this.#step(t));
		else this.#running = false;
	}
}
