import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export interface TerminalTab {
	/** Stays the same while the tab is open, also when its shell is replaced by a new one. */
	key: string;
	/** The terminal on the API; null until the first attach asks for one. */
	id: string | null;
	title: string;
	/**
	 * A chat's agent running as its own CLI rather than a shell: its chat. Closing its tab only detaches (the chat ends
	 * the session), and its shell is never replaced by another.
	 */
	agent?: { chatId: string };
	/** Where an agent's terminal is (its chat's project, or null for the workspace): it may be shown in another place's panel. */
	container?: string | null;
}

type Listed = { id: string; container: string | null; cwd?: string | null; title: string; agent?: { chatId: string } };

/** What an agent's terminal is called on its tab: the chat's title, without the API's "Agent · " before it. */
export function agentTabTitle(title: string): string {
	return title.replace(/^Agent · /, "") || "Agent";
}

/** A request to show an agent's terminal in the bottom panel, for the panel to take up once it is there. */
export const agentTerminalRequest = $state<{ current: { workspaceId: string; terminalId: string; chatId: string; container: string | null } | null }>({ current: null });

/** Asks the bottom panel to show an agent's terminal on its tab (the caller opens the panel). */
export function requestAgentTerminal(workspaceId: string, terminalId: string, chatId: string, container: string | null): void {
	agentTerminalRequest.current = { workspaceId, terminalId, chatId, container };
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
		/** The folder new shells start in, under the container (a worktree's repository). Null: the container itself. */
		readonly cwd: string | null = null,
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

	#tab(id: string | null, title: string, agent?: Listed["agent"], container?: string | null): TerminalTab {
		return { key: `${this.place}:${this.#count++}`, id, title, ...(agent ? { agent, container: container ?? null } : {}) };
	}

	/** Every terminal of the workspace, agents' included. */
	async #all(): Promise<Listed[]> {
		const { terminals } = await unwrap(api.GET("/v1/workspaces/{ws}/terminals", { params: { path: { ws: this.workspaceId } } }));
		return terminals;
	}

	/** The shells open here: an agent's terminal is not one of them. */
	async #open(): Promise<Listed[]> {
		return (await this.#all()).filter((terminal) => terminal.container === this.container && !terminal.agent && (terminal.cwd ?? null) === this.cwd);
	}

	#create(another: boolean): Promise<{ id: string; title: string }> {
		return unwrap(api.POST("/v1/workspaces/{ws}/terminals", { params: { path: { ws: this.workspaceId } }, body: { ...(this.container ? { container: this.container } : {}), ...(this.cwd ? { cwd: this.cwd } : {}), ...(another ? { new: true } : {}) } }));
	}

	/**
	 * Reads the terminals that are open here. With no shell (or when they cannot be read) the one tab stays, and its
	 * shell starts on attach. Agents' terminals here join as tabs of their own, and those whose session ended go.
	 */
	async load(): Promise<void> {
		let all: Listed[];
		try {
			all = await this.#all();
		} catch {
			// The attach reports what is wrong (runner offline, no access).
			return;
		}
		const here = all.filter((terminal) => terminal.container === this.container);
		const shells = here.filter((terminal) => !terminal.agent && (terminal.cwd ?? null) === this.cwd);
		const active = this.active;
		let tabs = this.tabs.filter((tab) => !tab.agent || !tab.id || all.some((terminal) => terminal.id === tab.id)).map((tab) => {
			const listed = tab.agent ? all.find((terminal) => terminal.id === tab.id) : undefined;
			return listed && listed.title !== tab.title ? { ...tab, title: listed.title } : tab;
		});
		// Only the untouched first tab is replaced: a shell opened meanwhile stays.
		const own = tabs.filter((tab) => !tab.agent);
		if (shells.length && own.length === 1 && !own[0]!.id) {
			const placeholder = own[0]!;
			tabs = [...shells.map((terminal) => this.#tab(terminal.id, terminal.title)), ...tabs.filter((tab) => tab !== placeholder)];
			if (active === placeholder.key) this.active = tabs[0]!.key;
		}
		for (const terminal of here) if (terminal.agent && !tabs.some((tab) => tab.id === terminal.id)) tabs = [...tabs, this.#tab(terminal.id, terminal.title, terminal.agent, terminal.container)];
		if (!tabs.length) tabs = [this.#tab(null, this.place)];
		this.tabs = tabs;
		if (!tabs.some((tab) => tab.key === this.active)) this.active = tabs[0]!.key;
	}

	/** Shows an agent's terminal: its tab, added when it is not there yet. */
	showAgent(terminalId: string, chatId: string, container: string | null): void {
		let tab = this.tabs.find((other) => other.id === terminalId);
		if (!tab) {
			tab = this.#tab(terminalId, "Agent", { chatId }, container);
			this.tabs = [...this.tabs, tab];
		}
		this.active = tab.key;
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

	/** A tab can be closed: an agent's always (it only detaches), a shell while there is another tab. */
	closable(tab: TerminalTab): boolean {
		return !!tab.agent || this.tabs.length > 1;
	}

	/** Closes a terminal and ends its shell, for everyone. The last one stays. An agent's terminal is only put away here: its chat ends it. */
	async close(key: string): Promise<void> {
		const index = this.tabs.findIndex((tab) => tab.key === key);
		const tab = this.tabs[index];
		if (!tab || !this.closable(tab)) return;
		this.tabs = this.tabs.filter((other) => other.key !== key);
		if (!this.tabs.length) this.tabs = [this.#tab(null, this.place)];
		if (this.active === key) this.active = (this.tabs[index] ?? this.tabs[index - 1])!.key;
		if (tab.agent) return;
		// Already gone (its shell exited, or someone else closed it) is as good as closed.
		if (tab.id) await api.DELETE("/v1/workspaces/{ws}/terminals/{id}", { params: { path: { ws: this.workspaceId, id: tab.id } } }).catch(() => {});
	}

	/** The terminal a tab attaches to. One whose shell has exited is replaced by a new one. */
	async idFor(key: string): Promise<string> {
		const tab = this.tabs.find((other) => other.key === key);
		if (!tab) throw new Error("This terminal was closed.");
		if (tab.agent && tab.id) {
			// An agent's terminal is never replaced by a shell: once its session ended there is nothing to attach to.
			if ((await this.#all()).some((terminal) => terminal.id === tab.id)) return tab.id;
			throw new ApiRequestError(404, "agent_terminal_ended", "This agent's terminal session has ended.");
		}
		const open = tab.id ? await this.#open() : [];
		if (tab.id && open.some((terminal) => terminal.id === tab.id)) return tab.id;
		// Next to other open terminals it is one more; alone it is the place's shared first terminal.
		const terminal = await this.#create(open.length > 0);
		this.tabs = this.tabs.map((other) => (other.key === key ? { ...other, id: terminal.id, title: terminal.title } : other));
		return terminal.id;
	}
}
