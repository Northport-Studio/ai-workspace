/**
 * The org home's system (plan O3, `/[org]/all`): `GET /v1/orgs/{org}/home` in one call; the cards' order
 * (`PATCH /v1/orgs/{org}/projects/order`), moved by dragging a card; archiving a project
 * (`POST /v1/workspaces/{ws}/archive`, with Undo in a toast) and the archived ones, recovered onto a machine
 * (`RecoverFlow`, `POST /v1/workspaces/{ws}/unarchive`).
 */
import type { OrgHome, OrgHomeProject } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { WorkspaceDto } from "#lib/state/workspace.svelte.ts";
import type { UndoEntry } from "#lib/undo/undo.svelte.ts";
import { RecoverFlow, unarchiveWorkspace } from "#lib/workspace/recover.svelte.ts";

export interface OrgHomeDeps {
	/** The app's undo system (`undo`): an archive goes on it, with a toast. */
	undo?: { push(entry: UndoEntry, opts?: { toast?: boolean }): void };
}

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export class OrgHomeState {
	home = $state.raw<OrgHome | null>(null);
	loading = $state(true);
	error = $state<string | null>(null);
	/** Saving a new order failed: the cards went back. */
	orderError = $state<string | null>(null);
	/** The org's archived projects, loaded when the Archived fold first opens. */
	archived = $state.raw<WorkspaceDto[]>([]);
	archivedLoaded = $state(false);
	/** The project being archived right now. */
	archiving = $state<string | null>(null);
	archiveError = $state<string | null>(null);
	readonly recover: RecoverFlow;

	readonly #org: string;
	readonly #deps: OrgHomeDeps;
	#seq = 0;

	constructor(org: string, deps: OrgHomeDeps = {}) {
		this.#org = org;
		this.#deps = deps;
		this.recover = new RecoverFlow(
			() => this.home?.org.id,
			() => void this.#refresh(),
		);
	}

	get projects(): OrgHomeProject[] {
		return this.home?.projects ?? [];
	}

	/** The org has nothing yet: the first-run state (no projects, no machines). */
	get empty(): boolean {
		const h = this.home;
		return !!h && !h.guest && h.projects.length === 0;
	}

	async load(): Promise<void> {
		const seq = ++this.#seq;
		this.loading = true;
		this.error = null;
		try {
			const home = await unwrap(api.GET("/v1/orgs/{org}/home", { params: { path: { org: this.#org } } }));
			if (seq === this.#seq) this.home = home;
		} catch (e) {
			if (seq === this.#seq) this.error = message(e, "The org home did not load");
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	async loadArchived(): Promise<void> {
		const org = this.home?.org.id;
		if (!org) return;
		try {
			this.archived = (await unwrap(api.GET("/v1/orgs/{org}/workspaces", { params: { path: { org }, query: { archived: "true" } } }))).workspaces;
			this.archiveError = null;
		} catch (e) {
			this.archiveError = message(e, "The archived projects did not load");
		} finally {
			this.archivedLoaded = true;
		}
	}

	async #refresh(): Promise<void> {
		await Promise.all([this.load(), this.archivedLoaded ? this.loadArchived() : Promise.resolve()]);
	}

	/** Puts card `id` where card `before` is (or last); saves the order, and puts it back when that fails. */
	async move(id: string, before: string | null): Promise<void> {
		const home = this.home;
		if (!home || id === before) return;
		const moving = home.projects.find((p) => p.id === id);
		if (!moving) return;
		const rest = home.projects.filter((p) => p.id !== id);
		const found = before ? rest.findIndex((p) => p.id === before) : -1;
		const at = found < 0 ? rest.length : found;
		const next = [...rest.slice(0, at), moving, ...rest.slice(at)];
		if (next.every((p, i) => p.id === home.projects[i]?.id)) return;
		this.home = { ...home, projects: next.map((p, i) => ({ ...p, position: i })) };
		this.orderError = null;
		try {
			await unwrap(api.PATCH("/v1/orgs/{org}/projects/order", { params: { path: { org: this.#org } }, body: { order: next.map((p) => p.id) } }));
		} catch (e) {
			this.home = home;
			this.orderError = message(e, "The new order was not saved");
		}
	}

	/**
	 * Archives a project: its card goes at once (back when the call fails), and Undo in the toast brings it back on
	 * the machine it was on. Resolves to whether it was archived.
	 */
	async archive(id: string, opts: { undoable?: boolean } = {}): Promise<boolean> {
		const home = this.home;
		const project = home?.projects.find((p) => p.id === id);
		if (!home || !project || this.archiving) return false;
		this.archiving = id;
		this.archiveError = null;
		this.home = { ...home, projects: home.projects.filter((p) => p.id !== id) };
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/archive", { params: { path: { ws: id } } }));
		} catch (e) {
			this.home = { ...this.home!, projects: home.projects };
			this.archiveError = message(e, `${project.name} was not archived`);
			return false;
		} finally {
			this.archiving = null;
		}
		if (this.archivedLoaded) void this.loadArchived();
		if (opts.undoable !== false)
			this.#deps.undo?.push(
				{
					label: `Archived ${project.name}`,
					undo: () => this.unarchive(id, project.machine?.id),
					redo: () => this.archive(id, { undoable: false }),
					scope: `/${this.#org}`,
				},
				{ toast: true },
			);
		return true;
	}

	/** Brings an archived project back (Undo of an archive): on `runnerId` when given, else where the API puts it. */
	async unarchive(id: string, runnerId?: string): Promise<boolean> {
		try {
			await unarchiveWorkspace(id, runnerId);
			await this.#refresh();
			return true;
		} catch (e) {
			this.archiveError = message(e, "The project was not brought back");
			return false;
		}
	}

	dispose(): void {
		this.recover.dispose();
	}
}
