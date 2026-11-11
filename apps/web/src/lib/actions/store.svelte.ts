/**
 * The actions of one workspace, kept live: the list (with the git state) for the sidebar and the Actions page, and the
 * events of the workspace channel for whoever shows an action or a run. One store per workspace (`actionsOf`); `use()`
 * reads the list and follows `action.changed` (reload) and `action.run` / `action.step` (the list's last runs, and the
 * listeners a run page or an action page registers with `onEvent`) until the last user lets go.
 */
import type { ActionEvent, ActionGitState, ActionSummary } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";

export class WorkspaceActions {
	actions = $state.raw<ActionSummary[]>([]);
	git = $state.raw<ActionGitState | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);

	#users = 0;
	#off: (() => void) | null = null;
	#listeners = new Set<(event: ActionEvent) => void>();
	#reload: ReturnType<typeof setTimeout> | null = null;

	constructor(readonly workspaceId: string) {}

	/** Reads the list and keeps it live; call the returned function when done (what an `$effect` returns). */
	use(): () => void {
		this.#users++;
		this.#listen();
		if (!this.loaded) void this.load();
		let released = false;
		return () => {
			if (released) return;
			released = true;
			this.#users = Math.max(0, this.#users - 1);
			if (this.#users > 0) return;
			this.#off?.();
			this.#off = null;
		};
	}

	/** Every event of the workspace's actions while the store is used; returns how to stop. */
	onEvent(listener: (event: ActionEvent) => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	byId(id: string): ActionSummary | undefined {
		return this.actions.find((action) => action.id === id);
	}

	bySlug(slug: string): ActionSummary | undefined {
		return this.actions.find((action) => action.slug === slug || action.id === slug);
	}

	async load(): Promise<void> {
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/actions", { params: { path: { ws: this.workspaceId }, query: {} } }));
			this.actions = list.actions;
			this.git = list.git;
			this.error = null;
		} catch (err) {
			this.error = (err as Error).message || "The actions could not be read.";
		}
		this.loaded = true;
	}

	/** Several events in a row (a run's steps) read the list once. */
	#soon(): void {
		if (this.#reload) return;
		this.#reload = setTimeout(() => {
			this.#reload = null;
			void this.load();
		}, 250);
	}

	#listen(): void {
		if (this.#off) return;
		this.#off = hub.subscribe(`ws:${this.workspaceId}`, (event) => {
			if (event.name !== "action.run" && event.name !== "action.changed") return;
			const payload = event.payload as ActionEvent;
			if (payload.type === "action.changed") this.#soon();
			else if (payload.type === "action.run") {
				this.actions = this.actions.map((a) =>
					a.id === payload.actionId && a.lastRun?.id === payload.runId ? { ...a, lastRun: { ...a.lastRun, status: payload.status, waitingLabel: payload.waitingLabel } } : a,
				);
				if (!this.actions.some((a) => a.lastRun?.id === payload.runId)) this.#soon();
			}
			for (const listener of this.#listeners) listener(payload);
		});
	}
}

const stores = new Map<string, WorkspaceActions>();

export function actionsOf(workspaceId: string): WorkspaceActions {
	let store = stores.get(workspaceId);
	if (!store) stores.set(workspaceId, (store = new WorkspaceActions(workspaceId)));
	return store;
}
