/** How a person looks at Docs, kept in this browser: cards or a list, and what is folded in the column. */
import { SvelteMap } from "svelte/reactivity";

export type DocsLayout = "grid" | "list";

const KEY = "yard:docs-view";

export class DocsView {
	#layout = $state<DocsLayout>("grid");
	readonly #open = new SvelteMap<string, boolean>();

	constructor(private readonly store: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage) {
		try {
			const kept = JSON.parse(this.store?.getItem(KEY) ?? "{}") as { layout?: unknown; open?: Record<string, unknown> };
			if (kept.layout === "list") this.#layout = "list";
			for (const [key, open] of Object.entries(kept.open ?? {})) if (typeof open === "boolean") this.#open.set(key, open);
		} catch {
			// Nothing kept, or no storage here: cards, and everything as it starts.
		}
	}

	get layout(): DocsLayout {
		return this.#layout;
	}

	set layout(layout: DocsLayout) {
		this.#layout = layout;
		this.#save();
	}

	/** Whether a folder, project or Research is unfolded; `otherwise` until the person says. */
	isOpen(key: string, otherwise = true): boolean {
		return this.#open.get(key) ?? otherwise;
	}

	setOpen(key: string, open: boolean): void {
		this.#open.set(key, open);
		this.#save();
	}

	#save(): void {
		try {
			this.store?.setItem(KEY, JSON.stringify({ layout: this.#layout, open: Object.fromEntries(this.#open) }));
		} catch {
			// Remembered until the page is left.
		}
	}
}
