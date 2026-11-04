import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/format/nav.ts";
import type { WorkspaceDto } from "./workspace.svelte.ts";

/** The workspaces of one organization that the caller can open, kept live over the org channel. */
export class WorkspacesState {
	workspaces = $state.raw<WorkspaceDto[]>([]);
	archived = $state.raw<WorkspaceDto[]>([]);
	loaded = $state(false);
	archivedLoaded = $state(false);
	error = $state<string | null>(null);

	#reload: ReturnType<typeof setTimeout> | null = null;
	#seq = 0;

	constructor(private readonly orgId: () => string | undefined) {}

	async load(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		const seq = ++this.#seq;
		try {
			const { workspaces } = await unwrap(api.GET("/v1/orgs/{org}/workspaces", { params: { path: { org } } }));
			if (seq !== this.#seq) return;
			this.workspaces = workspaces;
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
	}

	async loadArchived(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		try {
			this.archived = (await unwrap(api.GET("/v1/orgs/{org}/workspaces", { params: { path: { org }, query: { archived: "true" } } }))).workspaces;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.archivedLoaded = true;
		}
	}

	/** Loads the list and follows status changes of workspaces and runners. Returns the stop function. */
	watch(): () => void {
		const org = this.orgId();
		void this.load();
		if (!org) return () => {};
		hub.start();
		const off = hub.subscribe(`org:${org}`, (event) => {
			if (event.name === "workspace.load") return this.#loadChanged(event.payload);
			if (event.name !== "workspace.status" && event.name !== "runner.status") return;
			// Provisioning reports several steps in a row: one reload covers them.
			if (this.#reload) return;
			this.#reload = setTimeout(() => {
				this.#reload = null;
				void this.load();
				if (this.archivedLoaded) void this.loadArchived();
			}, 150);
		});
		// The status event can be published before this tab subscribed: while one is being set up, look now and then too.
		const poll = setInterval(() => {
			if (this.workspaces.some((w) => w.status === "provisioning") && document.visibilityState === "visible") void this.load();
		}, 2000);
		return () => {
			off();
			clearInterval(poll);
			if (this.#reload) clearTimeout(this.#reload);
			this.#reload = null;
		};
	}

	/** A workspace's load level changed: only its card changes, nothing is reloaded. */
	#loadChanged(payload: unknown): void {
		const { workspaceId, level } = (payload ?? {}) as { workspaceId?: unknown; level?: unknown };
		if (typeof workspaceId !== "string" || (level !== "normal" && level !== "high" && level !== "critical")) return;
		this.workspaces = this.workspaces.map((w) => (w.id === workspaceId && w.runner ? { ...w, runner: { ...w.runner, load: level } } : w));
	}

	/** An archived workspace was recovered: it leaves the archived list and shows among the others while it is set up again. */
	recovered(workspace: WorkspaceDto): void {
		this.archived = this.archived.filter((w) => w.id !== workspace.id);
		this.workspaces = [workspace, ...this.workspaces.filter((w) => w.id !== workspace.id)];
	}

	/** Creates a workspace; the runner then sets it up in the background. Throws with a readable message. */
	async create(name: string, runnerId: string, useGpu: boolean, storageBucketId: string | null = null): Promise<WorkspaceDto> {
		const org = this.orgId();
		if (!org) throw new Error("The organization is not loaded yet.");
		const created = await unwrap(api.POST("/v1/orgs/{org}/workspaces", { params: { path: { org } }, body: { name, runnerId, ...(useGpu ? { useGpu: true } : {}), ...(storageBucketId ? { storageBucketId } : {}) } }));
		this.workspaces = [created, ...this.workspaces.filter((w) => w.id !== created.id)];
		return created;
	}

	/** Deletes an archived workspace for good. */
	async remove(id: string): Promise<boolean> {
		try {
			await unwrap(api.DELETE("/v1/workspaces/{ws}", { params: { path: { ws: id } } }));
			this.archived = this.archived.filter((w) => w.id !== id);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		}
	}
}
