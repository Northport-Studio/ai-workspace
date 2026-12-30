import type { IconName, ToastItem } from "@yard/shared/ui";
import { Countdown, realClock, type Clock } from "./countdown.ts";

const DEFAULT_MS = 2600;
const ERROR_MS = 6000;
/** A toast that offers something to press stays long enough to be pressed. */
const ACTION_MS = 8000;

/** A button on a toast, e.g. "Show". */
export interface ToastAction {
	label: string;
	run: () => void;
	/** An icon before the label (Undo's arrow). */
	icon?: IconName;
	/** The keys that press it too, as the toast shows them ("⌘Z"). */
	keys?: string;
	/** The same keys for assistive technology (`aria-keyshortcuts`, "Meta+Z"). */
	ariaKeys?: string;
}

/** How a toast went: its button was pressed, it was dismissed, or its time ran out. */
export type ToastEnd = "action" | "dismiss" | "timeout";

/** The most toasts shown at once (plan F44): the rest wait their turn, oldest first. */
export const TOASTS_SHOWN = 3;

/**
 * The app's queue of toasts. The root layout's `<Toaster>` renders it, or, while the shell is there, the shell's
 * Pane `ToastHost` (`host()`: the old one then shows nothing, so a toast is never drawn twice). A toast's time stands
 * still while the pointer is over it or focus is inside it, so its button can be reached.
 */
export class Toasts {
	#all = $state<ToastItem[]>([]);
	#hosts = $state(0);
	#seq = 0;
	#actions = new Map<string, () => void>();
	#timers = new Map<string, Countdown>();
	#onend = new Map<string, (how: ToastEnd) => void>();
	#holds = new Map<string, Set<"pointer" | "focus">>();
	readonly #clock: Clock;

	constructor(clock: Clock = realClock) {
		this.#clock = clock;
	}

	/** What the root layout's `<Toaster>` draws: everything queued, unless the shell's host is drawing them. */
	get items(): ToastItem[] {
		return this.#hosts > 0 ? [] : this.#all;
	}

	/** Every toast queued, oldest first. */
	get queued(): ToastItem[] {
		return this.#all;
	}

	/** The ones on screen: the oldest `TOASTS_SHOWN`; a later one shows when one of them goes. */
	get shown(): ToastItem[] {
		return this.#all.slice(0, TOASTS_SHOWN);
	}

	/** A host that draws `shown` is on the page until the returned function is called. */
	host(): () => void {
		this.#hosts += 1;
		let done = false;
		return () => {
			if (done) return;
			done = true;
			this.#hosts -= 1;
		};
	}

	/** `ms` keeps it up longer than usual, for a toast that asks for a decision; `onend` hears how it went. */
	show(text: string, tone: "default" | "error" = "default", action?: ToastAction, ms?: number, onend?: (how: ToastEnd) => void): string {
		const id = `t${++this.#seq}`;
		const button = action ? { label: action.label, ...(action.icon ? { icon: action.icon } : {}), ...(action.keys ? { keys: action.keys } : {}), ...(action.ariaKeys ? { ariaKeys: action.ariaKeys } : {}) } : undefined;
		this.#all = [...this.#all, { id, text, tone, ...(button ? { action: button } : {}) }];
		if (action) this.#actions.set(id, action.run);
		if (onend) this.#onend.set(id, onend);
		const timer = new Countdown(ms ?? (action ? ACTION_MS : tone === "error" ? ERROR_MS : DEFAULT_MS), () => this.#close(id, "timeout"), this.#clock);
		// Waiting its turn: its time starts when it shows.
		if (this.#all.length > TOASTS_SHOWN) timer.pause();
		this.#timers.set(id, timer);
		return id;
	}

	/** The toast's button was pressed: the toast goes and its action runs. */
	act(id: string): void {
		const run = this.#actions.get(id);
		this.#close(id, "action");
		run?.();
	}

	dismiss(id: string): void {
		this.#close(id, "dismiss");
	}

	/** The pointer or focus came to the toast (true) or left it (false): its time stands still while either is there. */
	hold(id: string, by: "pointer" | "focus", held: boolean): void {
		const timer = this.#timers.get(id);
		if (!timer) return;
		const holds = this.#holds.get(id) ?? new Set();
		if (held) holds.add(by);
		else holds.delete(by);
		this.#holds.set(id, holds);
		if (holds.size) timer.pause();
		else timer.resume();
	}

	#close(id: string, how: ToastEnd): void {
		if (!this.#timers.has(id)) return;
		this.#timers.get(id)?.cancel();
		this.#timers.delete(id);
		this.#actions.delete(id);
		this.#holds.delete(id);
		const onend = this.#onend.get(id);
		this.#onend.delete(id);
		this.#all = this.#all.filter((t) => t.id !== id);
		// The next in line shows: its time runs from now.
		for (const t of this.shown) if (!this.#holds.get(t.id)?.size) this.#timers.get(t.id)?.resume();
		onend?.(how);
	}
}

export const toasts = new Toasts();
