import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/state/nav.ts";

export interface TerminalTab {
	/** Stays the same while the tab is open, also when its shell is replaced by a new one. */
	key: string;
	/** The terminal on the API; null until the first attach asks for one. */
	id: string | null;
	title: string;
}

/**
 * The terminals of one place, the workspace or one of its projects, as the
 * bottom panel shows them. They are shared: everyone with edit access sees
 * the same ones.
 */
export class TerminalList {
	tabs = $state.raw<TerminalTab[]>([]);
	active = $state<string | null>(null);
	/** A terminal is being opened. */
	adding = $state(false);
	#count = 0;

	constructor(
		readonly workspaceId: string,
		/** Container slug, or null for the workspace's own terminals. */
		readonly container: string | null,
	) {
		// Shown at once; `load` replaces it with the terminals that are open.
		this.tabs = [this.#tab(null, this.place)];
		this.active = this.tabs[0]!.key;
	}

	get place(): string {
		return this.container ?? "workspace";
	}

	get current(): TerminalTab | null {
		return this.tabs.find((tab) => tab.key === this.active) ?? this.tabs[0] ?? null;
	}

	#tab(id: string | null, title: string): TerminalTab {
		return { key: `${this.place}:${this.#count++}`, id, title };
	}

	async #open(): Promise<{ id: string; title: string }[]> {
		const { terminals } = await unwrap(api.GET("/v1/workspaces/{ws}/terminals", { params: { path: { ws: this.workspaceId } } }));
		return terminals.filter((terminal) => terminal.container === this.container);
	}

	#create(another: boolean): Promise<{ id: string; title: string }> {
		return unwrap(api.POST("/v1/workspaces/{ws}/terminals", { params: { path: { ws: this.workspaceId } }, body: { ...(this.container ? { container: this.container } : {}), ...(another ? { new: true } : {}) } }));
	}

	/** Reads the terminals that are open here. With none (or when they cannot be read) the one tab stays, and its shell starts on attach. */
	async load(): Promise<void> {
		try {
			const open = await this.#open();
			// Only the untouched first tab is replaced: one opened meanwhile stays.
			if (!open.length || this.tabs.length !== 1 || this.tabs[0]!.id) return;
			this.tabs = open.map((terminal) => this.#tab(terminal.id, terminal.title));
			this.active = this.tabs[0]!.key;
		} catch {
			// The attach reports what is wrong (runner offline, no access).
		}
	}

	/** Opens another terminal here and shows it. Answers with what went wrong, or null. */
	async add(): Promise<string | null> {
		if (this.adding) return null;
		this.adding = true;
		try {
			// The first tab's shell may not have been asked for yet: it comes first, so the new one is a second.
			const first = this.tabs.find((tab) => !tab.id);
			if (first) await this.idFor(first.key);
			const terminal = await this.#create(true);
			const tab = this.#tab(terminal.id, terminal.title);
			this.tabs = [...this.tabs, tab];
			this.active = tab.key;
			return null;
		} catch (err) {
			return errorText(err);
		} finally {
			this.adding = false;
		}
	}

	/** Closes a terminal and ends its shell, for everyone. The last one stays. */
	async close(key: string): Promise<void> {
		const index = this.tabs.findIndex((tab) => tab.key === key);
		const tab = this.tabs[index];
		if (!tab || this.tabs.length < 2) return;
		this.tabs = this.tabs.filter((other) => other.key !== key);
		if (this.active === key) this.active = (this.tabs[index] ?? this.tabs[index - 1])!.key;
		// Already gone (its shell exited, or someone else closed it) is as good as closed.
		if (tab.id) await api.DELETE("/v1/workspaces/{ws}/terminals/{id}", { params: { path: { ws: this.workspaceId, id: tab.id } } }).catch(() => {});
	}

	/** The terminal a tab attaches to. One whose shell has exited is replaced by a new one. */
	async idFor(key: string): Promise<string> {
		const tab = this.tabs.find((other) => other.key === key);
		if (!tab) throw new Error("This terminal was closed.");
		const open = tab.id ? await this.#open() : [];
		if (tab.id && open.some((terminal) => terminal.id === tab.id)) return tab.id;
		// Next to other open terminals it is one more; alone it is the place's shared first terminal.
		const terminal = await this.#create(open.length > 0);
		this.tabs = this.tabs.map((other) => (other.key === key ? { ...other, id: terminal.id, title: terminal.title } : other));
		return terminal.id;
	}
}
