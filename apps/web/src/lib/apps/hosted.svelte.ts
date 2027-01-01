/**
 * The Apps page's list (A68): the hosted apps of the scope (a project, or every project with `all`), the runner
 * tiles, the org's hosting domain, the selected app, and Stop. Made by `routes/(app)/[org]/[scope]/apps/+page.svelte`.
 */
import type { AppDeployEntry, HostedApp, HostedAppList, RunnerTile } from "@yard/shared/contract";
import { errorText } from "#lib/format/nav.ts";
import type { Notice } from "#lib/files/folder.svelte.ts";
import { hostingApi, type HostingClient } from "./hosted-client.ts";

/** Whose apps: one project's, or (project null) every project's of the org. */
export interface HostedScope {
	org: string | null;
	project: string | null;
}

/** The sidebar's status groups (round-3 apps-hosting): deploying counts as live, crashing as failing. */
export type AppGroup = "live" | "failing" | "stopped" | "waiting";

export function groupOf(app: HostedApp): AppGroup {
	if (app.status === "crashing") return "failing";
	if (app.status === "stopped" || app.status === "waiting") return app.status;
	return "live";
}

/** One row of "Recent deploys · all apps": the deploy and the app it was for. */
export interface RecentDeploy {
	app: HostedApp;
	entry: AppDeployEntry;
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
	/** A status group picked in the sidebar: the list shows only its apps. */
	groupFilter = $state<AppGroup | null>(null);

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
		const { runnerFilter: runner, groupFilter: group } = this;
		if (!runner && !group) return this.apps;
		return this.apps.filter((a) => (!runner || a.runsOn?.id === runner) && (!group || groupOf(a) === group));
	}

	/** How many apps are in each status group. */
	get groups(): Record<AppGroup, number> {
		const n: Record<AppGroup, number> = { live: 0, failing: 0, stopped: 0, waiting: 0 };
		for (const a of this.apps) n[groupOf(a)]++;
		return n;
	}

	/** Picks a status group, or (the same again, or null) shows every status. */
	filterGroup(group: AppGroup | null): void {
		this.groupFilter = this.groupFilter === group ? null : group;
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

	// ── Delete app and saves ─────────────────────────────────────────────
	/** The app the Delete confirm is open for. */
	deleting = $state.raw<HostedApp | null>(null);

	askDelete(app: HostedApp | null): void {
		this.deleting = app;
	}

	/** Stop it if it runs, then put its object in the trash; it leaves the list at once. */
	async remove(): Promise<boolean> {
		const app = this.deleting;
		if (!app || this.busy) return false;
		this.busy = app.id;
		try {
			if (app.status !== "stopped") await this.#client.stop(app.id);
			await this.#client.trash(app.id);
			this.apps = this.apps.filter((a) => a.id !== app.id);
			this.recent = this.recent.filter((d) => d.app.id !== app.id);
			if (this.selected === app.id) this.selected = null;
			this.deleting = null;
			this.#notify(`Deleted ${app.title}`);
			return true;
		} catch (err) {
			this.#notify(errorText(err), "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	// ── Recent deploys, all apps ─────────────────────────────────────────
	/** The newest deploys across the listed apps, newest first. */
	recent = $state.raw<RecentDeploy[]>([]);
	recentLoading = $state(false);
	#recentSeq = 0;

	/** Reads the deploy history of the first `apps` listed apps and keeps the newest `rows`. A failed read is skipped. */
	async loadRecent(apps = 12, rows = 5): Promise<void> {
		const list = this.apps.slice(0, apps);
		const seq = ++this.#recentSeq;
		if (!list.length) {
			this.recent = [];
			return;
		}
		this.recentLoading = true;
		const read = await Promise.all(
			list.map(async (app) => {
				try {
					return (await this.#client.deploys(app.id)).deploys.map((entry) => ({ app, entry }));
				} catch {
					return [];
				}
			}),
		);
		if (seq !== this.#recentSeq) return;
		this.recent = read
			.flat()
			.sort((a, b) => b.entry.startedAt.localeCompare(a.entry.startedAt))
			.slice(0, rows);
		this.recentLoading = false;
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
