/**
 * The org home's system (plan O3, `/[org]/all`): `GET /v1/orgs/{org}/home` in one call; the cards' order
 * (`PATCH /v1/orgs/{org}/projects/order`), moved by dragging a card; archiving a project
 * (`POST /v1/projects/{ws}/archive`, with Undo in a toast) and the archived ones, recovered onto a machine
 * (`RecoverFlow`, `POST /v1/workspaces/{ws}/unarchive`).
 */
import type { OrgHome, OrgHomeProject } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { uploadFile } from "#lib/uploads.ts";
import type { ProjectDto } from "#lib/project/project-context.svelte.ts";
import { recall, remember } from "#lib/state/recall.ts";
import type { UndoEntry } from "#lib/undo/undo.svelte.ts";
import { RecoverFlow, unarchiveWorkspace } from "#lib/workspace/recover.svelte.ts";

export interface OrgHomeDeps {
	/** The app's undo system (`undo`): an archive goes on it, with a toast. */
	undo?: { push(entry: UndoEntry, opts?: { toast?: boolean }): void };
	/** A toast: what a drop on a card uploaded, or why it did not. */
	notify?: (text: string, tone?: "default" | "error") => void;
	/** Puts a file into a project (`uploadFile`); tests pass their own. */
	upload?: (projectId: string, file: File) => Promise<{ path: string }>;
}

const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

export class OrgHomeState {
	home = $state.raw<OrgHome | null>(null);
	loading = $state(true);
	error = $state<string | null>(null);
	/** Saving a new order failed: the cards went back. */
	orderError = $state<string | null>(null);
	/** The org's archived projects, loaded when the Archived fold first opens. */
	archived = $state.raw<ProjectDto[]>([]);
	archivedLoaded = $state(false);
	/** The project being archived right now. */
	archiving = $state<string | null>(null);
	archiveError = $state<string | null>(null);
	/** The project files dropped on its card are going into right now. */
	uploading = $state<string | null>(null);
	/**
	 * What the first-run checklist reads besides the home: a machine of the caller's that is online (their own
	 * counts too, which the home's org machines leave out) and whether they signed in to an agent. Null until read.
	 */
	facts = $state.raw<{ machine: string | null; agentSignedIn: boolean } | null>(null);
	readonly recover: RecoverFlow;

	readonly #org: string;
	readonly #deps: OrgHomeDeps;
	#seq = 0;

	constructor(org: string, deps: OrgHomeDeps = {}) {
		this.#org = org;
		this.#deps = deps;
		// What it showed last, read again behind it (`load`).
		this.home = recall<OrgHome>(`org-home.${org}`) ?? null;
		this.recover = new RecoverFlow(
			() => this.home?.org.id,
			() => void this.#refresh(),
		);
	}

	/**
	 * Files dropped from the computer on a project's card go into its `uploads/` folder, one by one, as Upload on its
	 * Files page does. Resolves to how many arrived.
	 */
	async upload(project: Pick<OrgHomeProject, "id" | "name">, files: readonly File[]): Promise<number> {
		if (!files.length || this.uploading) return 0;
		const put = this.#deps.upload ?? uploadFile;
		this.uploading = project.id;
		let arrived = 0;
		let last = "";
		try {
			for (const file of files) {
				try {
					await put(project.id, file);
					arrived++;
					last = file.name || "1 file";
				} catch (e) {
					this.#deps.notify?.(message(e, `${file.name || "The file"} could not be uploaded to ${project.name}.`), "error");
				}
			}
			if (arrived) this.#deps.notify?.(arrived === 1 ? `Added ${last} to ${project.name}` : `Added ${arrived} files to ${project.name}`);
			return arrived;
		} finally {
			this.uploading = null;
		}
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
			if (seq === this.#seq) this.home = remember(`org-home.${this.#org}`, home);
			if (seq === this.#seq && !home.guest) void this.#loadFacts(home.org.id, seq);
		} catch (e) {
			if (seq === this.#seq) this.error = message(e, "The org home did not load");
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	/** The checklist's facts; a reading that fails leaves the checklist to the home's own machines. */
	async #loadFacts(orgId: string, seq: number): Promise<void> {
		const [runners, accounts] = await Promise.all([
			unwrap(api.GET("/v1/orgs/{org}/runners", { params: { path: { org: orgId } } })).catch(() => null),
			unwrap(api.GET("/v1/agent-accounts")).catch(() => null),
		]);
		if (seq !== this.#seq) return;
		const online = runners?.runners.find((r) => r.online && (r.kind === "personal" || r.kind === "org")) ?? null;
		const homeMachine = this.home?.machines.find((m) => m.online) ?? null;
		this.facts = { machine: online?.name ?? homeMachine?.name ?? null, agentSignedIn: !!accounts?.accounts.some((a) => a.status === "active") };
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
			await unwrap(api.POST("/v1/projects/{ws}/archive", { params: { path: { ws: id } } }));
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
