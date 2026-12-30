/**
 * The Apps page's list (A68): the hosted apps of the scope (a project, or every project with `all`), the runner
 * tiles, the org's hosting domain, the selected app, and Stop. Made by `routes/(app)/[org]/[scope]/apps/+page.svelte`.
 */
import type { HostedApp, HostedAppList, RunnerTile } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import type { Notice } from "#lib/files/folder.svelte.ts";
import { hostingApi, type HostingClient } from "./hosted-client.ts";

/** Whose apps: one project's, or (project null) every project's of the org. */
export interface HostedScope {
	org: string | null;
	project: string | null;
}

export class HostedAppsState {
	apps = $state.raw<HostedApp[]>([]);
	runners = $state.raw<RunnerTile[]>([]);
	domain = $state<string | null>(null);
	loaded = $state(false);
	loading = $state(false);
	error = $state<string | null>(null);
	selected = $state<string | null>(null);
	busy = $state<string | null>(null);
	/** A runner tile picked: the list shows only its apps. */
	runnerFilter = $state<string | null>(null);

	readonly #client: HostingClient;
	readonly #notify: Notice;
	#seq = 0;

	constructor(
		private readonly scope: () => HostedScope,
		deps: { client?: HostingClient; notify?: Notice } = {},
	) {
		this.#client = deps.client ?? hostingApi;
		this.#notify = deps.notify ?? (() => {});
	}

	get shown(): HostedApp[] {
		return this.runnerFilter ? this.apps.filter((a) => a.runsOn?.id === this.runnerFilter) : this.apps;
	}

	get selectedApp(): HostedApp | null {
		return this.apps.find((a) => a.id === this.selected) ?? null;
	}

	/** Per runner: how many of its apps crash, and how many wait for it. */
	counts(runner: string): { crashing: number; waiting: number } {
		const mine = this.apps.filter((a) => a.runsOn?.id === runner);
		return { crashing: mine.filter((a) => a.status === "crashing").length, waiting: mine.filter((a) => a.status === "waiting").length };
	}

	async load(): Promise<void> {
		const { org, project } = this.scope();
		if (!org && !project) return;
		const seq = ++this.#seq;
		this.loading = true;
		try {
			const list: HostedAppList = project ? await this.#client.projectApps(project) : await this.#client.orgApps(org!);
			if (seq !== this.#seq) return;
			this.apps = list.apps;
			this.runners = list.runners;
			this.domain = list.domain;
			this.error = null;
			if (this.selected && !list.apps.some((a) => a.id === this.selected)) this.selected = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) {
				this.loading = false;
				this.loaded = true;
			}
		}
	}

	select(id: string | null): void {
		this.selected = id;
	}

	filterRunner(id: string | null): void {
		this.runnerFilter = this.runnerFilter === id ? null : id;
	}

	/** An app the panel deployed or changed: in the list at once, before the next read. */
	put(app: HostedApp): void {
		const at = this.apps.findIndex((a) => a.id === app.id);
		this.apps = at < 0 ? [app, ...this.apps] : this.apps.map((a) => (a.id === app.id ? app : a));
		this.selected = app.id;
	}

	stop(app: HostedApp): Promise<boolean> {
		return this.#act(app, () => this.#client.stop(app.id), `Stopped ${app.title}`);
	}

	/** A72: start it again from a fresh source (a crashing app, or new commits). */
	restart(app: HostedApp): Promise<boolean> {
		return this.#act(app, () => this.#client.restart(app.id), `Restarting ${app.title}`);
	}

	/** A72: start a stopped or waiting app on its runner. */
	wake(app: HostedApp): Promise<boolean> {
		return this.#act(app, () => this.#client.wake(app.id), `Starting ${app.title}`);
	}

	// ── Move to another runner (A72) ─────────────────────────────────────
	/** The app the Move dialog is open for, and the runner picked in it. */
	moving = $state.raw<HostedApp | null>(null);
	moveTo = $state<string | null>(null);

	/** Runners the app could move to: hosting on, not the one it runs on. */
	get moveTargets(): RunnerTile[] {
		const from = this.moving?.runsOn?.id;
		return this.runners.filter((r) => r.hosting && r.id !== from);
	}

	openMove(app: HostedApp): void {
		this.moving = app;
		this.moveTo = null;
		const first = this.moveTargets.find((r) => r.online);
		this.moveTo = first?.id ?? null;
	}

	closeMove(): void {
		this.moving = null;
		this.moveTo = null;
	}

	pickMove(id: string): void {
		this.moveTo = id;
	}

	async move(): Promise<void> {
		const app = this.moving;
		const to = this.runners.find((r) => r.id === this.moveTo);
		if (!app || !to) return;
		const ok = await this.#act(app, () => this.#client.move(app.id, to.id), `Moving ${app.title} to ${to.name}`);
		if (ok) this.closeMove();
	}

	// ── Move to another project ──────────────────────────────────────────
	/** The app the Move to project dialog is open for, and the project picked in it. */
	movingProject = $state.raw<HostedApp | null>(null);
	projectTo = $state<string | null>(null);

	openMoveProject(app: HostedApp): void {
		this.movingProject = app;
		this.projectTo = null;
	}

	closeMoveProject(): void {
		this.movingProject = null;
		this.projectTo = null;
	}

	pickProject(id: string): void {
		this.projectTo = id;
	}

	/** The app as it is in its new project, or null when nothing moved. It leaves a one-project list. */
	async moveProject(name: string): Promise<HostedApp | null> {
		const app = this.movingProject;
		const to = this.projectTo;
		if (!app || !to || to === app.projectId || this.busy) return null;
		this.busy = app.id;
		try {
			const moved = await this.#client.moveToProject(app.id, to);
			if (this.scope().project && moved.projectId !== this.scope().project) {
				this.apps = this.apps.filter((a) => a.id !== moved.id);
				if (this.selected === moved.id) this.selected = null;
			} else this.put(moved);
			this.#notify(`Moved ${app.title} to ${name}`);
			this.closeMoveProject();
			return moved;
		} catch (err) {
			this.#notify(errorText(err), "error");
			return null;
		} finally {
			this.busy = null;
		}
	}

	async #act(app: HostedApp, call: () => Promise<HostedApp>, done: string): Promise<boolean> {
		if (this.busy) return false;
		this.busy = app.id;
		try {
			this.put(await call());
			this.#notify(done);
			return true;
		} catch (err) {
			this.#notify(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}
}
