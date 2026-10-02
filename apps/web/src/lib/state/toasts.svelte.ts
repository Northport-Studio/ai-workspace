import type { ToastItem } from "@horus/shared/ui";

const DEFAULT_MS = 2600;
const ERROR_MS = 6000;

/** The app's toast queue. One `<Toaster>` in the root layout renders it. */
class Toasts {
	items = $state<ToastItem[]>([]);
	#seq = 0;

	show(text: string, tone: "default" | "error" = "default"): string {
		const id = `t${++this.#seq}`;
		this.items = [...this.items, { id, text, tone }];
		setTimeout(() => this.dismiss(id), tone === "error" ? ERROR_MS : DEFAULT_MS);
		return id;
	}

	dismiss(id: string): void {
		this.items = this.items.filter((t) => t.id !== id);
	}
}

export const toasts = new Toasts();
