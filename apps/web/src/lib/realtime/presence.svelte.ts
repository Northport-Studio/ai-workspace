/**
 * Who else is here (plan F45): the people looking at the same project, and at the same object, for the top bar's
 * avatars and the rows' marks. It rides the hub's presence of a project (`ws:<project id>`: subscribing tells who is
 * there, each `presence` message says where one is, a socket that goes leaves): this tab says where it is (`view`,
 * the object's reference or the app) when it joins, when it moves and every 20s; someone not heard from for 45s is
 * taken as gone, should their leaving have been missed.
 */
import { hub } from "./hub.ts";

export const HEARTBEAT_MS = 20_000;
export const EXPIRE_MS = 45_000;

/** One socket's presence, as the hub sends it. */
export interface PresenceEntry {
	socketId: string;
	userId: string;
	name: string;
	view: string;
}

/** One person here (several tabs are one person). */
export interface Present {
	id: string;
	name: string;
	/** Where they are: the view of their newest socket. */
	view: string;
	seenAt: number;
}

/** What presence needs of the hub: the project's channel and saying where this tab is. */
export interface PresenceTransport {
	subscribe(projectId: string, onPeople: (people: PresenceEntry[]) => void, onReady: () => void): () => void;
	announce(projectId: string, view: string): void;
}

export const hubPresence: PresenceTransport = {
	subscribe: (projectId, onPeople, onReady) => {
		hub.start();
		return hub.subscribe(
			`ws:${projectId}`,
			(event) => {
				if (event.name === "presence") onPeople(((event.payload as { people?: PresenceEntry[] }).people ?? []) as PresenceEntry[]);
			},
			{ onReady },
		);
	},
	announce: (projectId, view) => hub.sendPresence({ workspaceId: projectId, view }),
};

/**
 * The people of a presence list, once each, without me, newest view first. `seen` keeps when each was last heard
 * of: the ones not heard of for `EXPIRE_MS` are left out.
 */
export function mergePresence(entries: readonly PresenceEntry[], me: string | null, seen: ReadonlyMap<string, number>, now: number): Present[] {
	const out = new Map<string, Present>();
	for (const e of entries) {
		if (!e.userId || e.userId === me) continue;
		const at = seen.get(e.userId) ?? now;
		if (now - at > EXPIRE_MS) continue;
		out.set(e.userId, { id: e.userId, name: e.name, view: e.view, seenAt: at });
	}
	return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export interface PresenceDeps {
	me: () => string | null;
	transport?: PresenceTransport;
	now?: () => number;
	timers?: { setInterval(run: () => void, ms: number): unknown; clearInterval(handle: unknown): void };
}

export class PresenceState {
	/** The project joined, and where in it this tab is. */
	project = $state<string | null>(null);
	view = $state("");
	#entries = $state.raw<PresenceEntry[]>([]);
	#seen = $state.raw<Map<string, number>>(new Map());
	#tick = $state(0);
	#off: (() => void) | null = null;
	#beat: unknown = null;
	readonly #deps: PresenceDeps;
	readonly #transport: PresenceTransport;

	constructor(deps: PresenceDeps) {
		this.#deps = deps;
		this.#transport = deps.transport ?? hubPresence;
	}

	#now(): number {
		return this.#deps.now?.() ?? Date.now();
	}

	/** Everyone else in the project. */
	get people(): Present[] {
		void this.#tick;
		return mergePresence(this.#entries, this.#deps.me(), this.#seen, this.#now());
	}

	/** Everyone else looking at `view` (an object's reference). */
	at(view: string): Present[] {
		return this.people.filter((p) => p.view === view);
	}

	/** The hub's list came: who is in it is heard of now. */
	received(entries: readonly PresenceEntry[]): void {
		const now = this.#now();
		const seen = new Map<string, number>();
		for (const e of entries) seen.set(e.userId, now);
		this.#seen = seen;
		this.#entries = [...entries];
	}

	/** Joins `projectId` (null: none, the `all` scope) at `view`; moving within the same project only says the new view. */
	join(projectId: string | null, view: string): void {
		if (projectId === this.project) {
			if (view !== this.view && projectId) {
				this.view = view;
				this.#transport.announce(projectId, view);
			}
			return;
		}
		this.leave();
		if (!projectId) return;
		this.project = projectId;
		this.view = view;
		this.#off = this.#transport.subscribe(
			projectId,
			(people) => this.received(people),
			() => this.#transport.announce(projectId, this.view),
		);
		const timers = this.#deps.timers ?? { setInterval: (run: () => void, ms: number) => setInterval(run, ms), clearInterval: (h: unknown) => clearInterval(h as ReturnType<typeof setInterval>) };
		this.#beat = timers.setInterval(() => this.beat(), HEARTBEAT_MS);
	}

	/** The heartbeat: says where this tab is again, and lets the ones not heard of expire. */
	beat(): void {
		if (this.project) this.#transport.announce(this.project, this.view);
		this.#tick += 1;
	}

	leave(): void {
		this.#off?.();
		this.#off = null;
		if (this.#beat !== null) (this.#deps.timers ?? { clearInterval: (h: unknown) => clearInterval(h as ReturnType<typeof setInterval>) }).clearInterval(this.#beat);
		this.#beat = null;
		this.project = null;
		this.view = "";
		this.#entries = [];
		this.#seen = new Map();
	}
}
