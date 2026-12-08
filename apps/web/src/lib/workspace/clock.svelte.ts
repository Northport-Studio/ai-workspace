/**
 * The one clock of the app, for the times on screen: "3m ago" moves on once a minute, and only while something on
 * screen counts in seconds (a running agent's "12 s") does it tick every second. Nothing reads it, nothing ticks:
 * the timer runs only while an effect or a derived reads `currentTime()`.
 */
import { createSubscriber } from "svelte/reactivity";

const SECOND = 1000;
const MINUTE = 60_000;

class Clock {
	#now = Date.now();
	/** How many on screen need seconds now. */
	#seconds = 0;
	#timer: ReturnType<typeof setTimeout> | null = null;
	/** Tells what reads the clock that it moved; null while nothing does. */
	#update: (() => void) | null = null;

	readonly #subscribe = createSubscriber((update) => {
		this.#update = update;
		this.#now = Date.now();
		this.#schedule();
		// A hidden tab's timers sleep: back in view, the times are read again at once.
		const shown = () => {
			if (document.visibilityState === "visible") this.#tick();
		};
		if (typeof document !== "undefined") document.addEventListener("visibilitychange", shown);
		return () => {
			this.#update = null;
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = null;
			if (typeof document !== "undefined") document.removeEventListener("visibilitychange", shown);
		};
	});

	get now(): number {
		this.#subscribe();
		return this.#update ? this.#now : Date.now();
	}

	seconds(): () => void {
		this.#seconds++;
		// Read afresh at once, outside the effect that asked: the seconds start from now, not from the last minute.
		queueMicrotask(() => this.#tick());
		let held = true;
		return () => {
			if (!held) return;
			held = false;
			this.#seconds--;
			this.#schedule();
		};
	}

	#tick(): void {
		this.#now = Date.now();
		this.#update?.();
		this.#schedule();
	}

	/** The next tick on the next whole second or minute, so every time shown moves on together. */
	#schedule(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		if (!this.#update) return;
		const step = this.#seconds > 0 ? SECOND : MINUTE;
		this.#timer = setTimeout(() => this.#tick(), step - (Date.now() % step) + 5);
	}
}

const clock = new Clock();

/** The time now, as of the clock's last tick when read in an effect or a derived (which then moves on with it). */
export const currentTime = (): number => clock.now;

/** Makes the clock tick every second until the returned function is called: return it from an `$effect` while a time in seconds is on screen. */
export const everySecond = (): (() => void) => clock.seconds();
