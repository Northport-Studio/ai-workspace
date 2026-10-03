import type { ToastItem } from "@yard/shared/ui";

const DEFAULT_MS = 2600;
const ERROR_MS = 6000;
/** A toast that offers something to press stays long enough to be pressed. */
const ACTION_MS = 8000;

/** A button on a toast, e.g. "Show". */
export interface ToastAction {
	label: string;
	run: () => void;
}

/** The app's toast queue. One `<Toaster>` in the root layout renders it. */
class Toasts {
	items = $state<ToastItem[]>([]);
	#seq = 0;
	#actions = new Map<string, () => void>();

	/** `ms` keeps it up longer than usual, for a toast that asks for a decision. */
	show(text: string, tone: "default" | "error" = "default", action?: ToastAction, ms?: number): string {
		const id = `t${++this.#seq}`;
		this.items = [...this.items, { id, text, tone, ...(action ? { action: { label: action.label } } : {}) }];
		if (action) this.#actions.set(id, action.run);
		setTimeout(() => this.dismiss(id), ms ?? (action ? ACTION_MS : tone === "error" ? ERROR_MS : DEFAULT_MS));
		return id;
	}

	/** The toast's button was pressed: its action runs and the toast goes. */
	act(id: string): void {
		const run = this.#actions.get(id);
		this.dismiss(id);
		run?.();
	}

	dismiss(id: string): void {
		this.#actions.delete(id);
		this.items = this.items.filter((t) => t.id !== id);
	}
}

export const toasts = new Toasts();
