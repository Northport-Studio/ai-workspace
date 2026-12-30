/**
 * Automations drafted by agents (A60). The composer under the list sends a sentence (`POST …/automations/draft`): an
 * agent writes a `.flow` bundle under the project's `.yard/automations/`, and nothing runs until someone turns it on.
 * What an agent changed in an automation's bundle shows on it as diff chips ("flow.yaml +6 −1", from
 * `GET /automations/{id}/changes`); Keep changes saves the flow the bundle holds as the next version.
 * Made by the Automations page; handed to `DraftComposer` and `AgentChanges`.
 */
import type { AgentItemResult, AutomationChanges, FlowBundle } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

/** A toast, with a button (Open) when there is somewhere to go. */
export type DraftNotice = (text: string, tone?: "default" | "error", action?: { label: string; run: () => void }) => void;

export interface DraftClient {
	draft(project: string, prompt: string, automationId: string | null): Promise<AgentItemResult>;
	changes(id: string): Promise<AutomationChanges>;
	keep(id: string, flow: FlowBundle, baseVersion: number): Promise<unknown>;
}

export const draftApi: DraftClient = {
	draft: (project, prompt, automationId) => unwrap(api.POST("/v1/projects/{project}/automations/draft", { params: { path: { project } }, body: { prompt, automationId } })),
	changes: (id) => unwrap(api.GET("/v1/automations/{id}/changes", { params: { path: { id } } })) as Promise<AutomationChanges>,
	keep: (id, flow, baseVersion) => unwrap(api.PUT("/v1/automations/{id}/flow", { params: { path: { id } }, body: { flow, baseVersion } })),
};

/** "flow.yaml +6 −1": a chip's words. */
export const chipText = (c: { path: string; added: number; removed: number }): string => `${c.path} +${c.added} −${c.removed}`;

export interface DraftDeps {
	client?: DraftClient;
	notify: DraftNotice;
	/** The item the agent works on, by `KEY-n` (the toast's Open). */
	openItem?: (key: string) => void;
	/** After Keep changes: the list is read again. */
	onkept?: (id: string) => void;
}

export class AutomationDraftState {
	prompt = $state("");
	busy = $state(false);
	/** The last draft asked for: its item, for "SHED-61 · Claude is drafting it". */
	last = $state.raw<AgentItemResult | null>(null);
	/** The selected automation's agent changes, by its id. */
	changes = $state.raw<AutomationChanges | null>(null);
	changesOf = $state<string | null>(null);
	keeping = $state(false);

	readonly #client: DraftClient;
	readonly #deps: DraftDeps;
	#asked = 0;

	constructor(
		private readonly scope: () => { project: string | null },
		deps: DraftDeps,
	) {
		this.#client = deps.client ?? draftApi;
		this.#deps = deps;
	}

	setPrompt(text: string): void {
		this.prompt = text;
	}

	/** "Draft the flow": the agent starts on it; the composer empties. */
	async draft(automationId: string | null = null): Promise<boolean> {
		const project = this.scope().project;
		const prompt = this.prompt.trim();
		if (!project || !prompt || this.busy) return false;
		this.busy = true;
		try {
			const made = await this.#client.draft(project, prompt, automationId);
			this.last = made;
			this.prompt = "";
			const open = this.#deps.openItem ? { label: "Open", run: () => this.#deps.openItem?.(made.key) } : undefined;
			if (made.notStarted) this.#deps.notify(`Made ${made.key}, but the agent did not start: ${made.notStarted.message}`, "default", open);
			else this.#deps.notify(`Claude is drafting it in ${made.key}. Nothing runs until you turn it on`, "default", open);
			return true;
		} catch (err) {
			this.#deps.notify(`The draft could not be started: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.busy = false;
		}
	}

	/** Reads what an agent changed in automation `id` (null clears). A failed read shows no chips. */
	async loadChanges(id: string | null): Promise<void> {
		const ask = ++this.#asked;
		this.changesOf = id;
		this.changes = null;
		if (!id) return;
		try {
			const got = await this.#client.changes(id);
			if (ask === this.#asked) this.changes = got;
		} catch {
			// The computer is offline, say: the saved version is all there is to show.
		}
	}

	/** Whether there are changes to show as chips. */
	get pending(): boolean {
		return !!this.changes?.files.length;
	}

	/** Keep changes: saves the flow the bundle holds as the next version. */
	async keep(): Promise<boolean> {
		const id = this.changesOf;
		const ch = this.changes;
		if (!id || !ch || this.keeping) return false;
		if (!ch.flow) {
			this.#deps.notify(ch.problems[0] ? `The changes cannot be kept: ${ch.problems[0]}` : "The changes cannot be kept: flow.yaml is not a valid flow", "error");
			return false;
		}
		this.keeping = true;
		try {
			await this.#client.keep(id, ch.flow, ch.version);
			this.#deps.notify("Kept the agent's changes");
			this.#deps.onkept?.(id);
			await this.loadChanges(id);
			return true;
		} catch (err) {
			this.#deps.notify(`The changes could not be kept: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.keeping = false;
		}
	}
}
