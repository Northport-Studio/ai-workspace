/**
 * What agents are making or changing in an app (`GET /projects/{project}/agent-work`): the live rows `BeingMade.svelte`
 * draws at the top of Automations, Prototypes and Docs, each a link to its item. One state per page:
 *
 *   const making = new AgentWorkState("prototype", () => projectIds);
 *   $effect(() => making.follow());
 *   <BeingMade rows={making.rows} href={(row) => …} />
 *
 * It starts from the last answer, reads again behind it when the project's files, items or chats change, and keeps the
 * rows' order.
 */
import type { AgentWorkKind, AgentWorkRow, AgentWorkState as WorkState } from "@yard/shared/contract";
import { untrack } from "svelte";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { recall, remember } from "#lib/state/recall.ts";

/** A row, and the project it is in. */
export interface MakingRow extends AgentWorkRow {
	project: string;
}

export interface AgentWorkClient {
	list(project: string, kind: AgentWorkKind): Promise<AgentWorkRow[]>;
	/** Something in the project changed that may change its rows; returns how to stop. */
	follow(project: string, on: () => void): () => void;
}

const EVENTS = new Set(["fs.changed", "git.changed", "container.status", "chat.status", "chat.created"]);

export const agentWorkApi: AgentWorkClient = {
	list: async (project, kind) => (await unwrap(api.GET("/v1/projects/{project}/agent-work", { params: { path: { project }, query: { kind } } }))).work,
	follow: (project, on) => hub.subscribe(`ws:${project}`, (event) => void (EVENTS.has(event.name) && on())),
};

export const WORK_WORDS: Record<WorkState, string> = { working: "Working", queued: "Queued", your_turn: "Your turn", not_started: "Not started", error: "Stopped with an error" };

/** `next` in the order `prev` had; what is new comes first. */
export function steadyRows<T extends { id: string }>(prev: readonly T[], next: readonly T[]): T[] {
	const at = new Map(prev.map((r, i) => [r.id, i]));
	return [...next].sort((a, b) => (at.get(a.id) ?? -1) - (at.get(b.id) ?? -1));
}

const SETTLE_MS = 400;

export class AgentWorkState {
	rows = $state.raw<MakingRow[]>([]);
	#key = "";
	#seq = 0;

	constructor(
		private readonly kind: AgentWorkKind,
		private readonly projects: () => readonly string[],
		private readonly client: AgentWorkClient = agentWorkApi,
	) {}

	/** Reads the rows and keeps them in step; call it in an `$effect` and return what it returns. */
	follow(): () => void {
		const projects = [...this.projects()];
		const key = `agent-work:${this.kind}:${projects.join(",")}`;
		if (key !== this.#key) {
			this.#key = key;
			this.rows = recall<MakingRow[]>(key) ?? [];
		}
		untrack(() => void this.load());
		let waiting: ReturnType<typeof setTimeout> | undefined;
		const soon = () => {
			clearTimeout(waiting);
			waiting = setTimeout(() => void this.load(), SETTLE_MS);
		};
		const offs = projects.map((p) => this.client.follow(p, soon));
		return () => {
			clearTimeout(waiting);
			for (const off of offs) off();
		};
	}

	async load(): Promise<void> {
		const seq = ++this.#seq;
		const key = this.#key;
		// A project that cannot be read keeps what it showed.
		const lists = await Promise.all(this.projects().map((p) => this.client.list(p, this.kind).then((rows) => rows.map((r) => ({ ...r, project: p })), () => this.rows.filter((r) => r.project === p))));
		if (seq === this.#seq) this.rows = remember(key, steadyRows(this.rows, lists.flat()));
	}
}
