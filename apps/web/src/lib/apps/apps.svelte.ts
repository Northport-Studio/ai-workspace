/**
 * The Apps tab of one project (docs/hosting.md): its apps after the config
 * layers are merged, their instances on the runner that hosts them, live logs, the data
 * browser and the env of the project and the workspace.
 *
 * Realtime: `app.status` and `app.log` arrive on the project's channel
 * (`ctr:<id>`) and update in place; `app.config` on the workspace's channel
 * (`ws:<id>`) means some layer changed, so the list is read again.
 */
import type { AppInstance, DbRows, DbTable, ProjectApps, ResolvedApp } from "@yard/shared/contract";
import type { AppLogLine, AppSpecInput } from "@yard/shared/protocol";
import type { AppRowBusy } from "@yard/shared/ui";
import { SvelteMap } from "svelte/reactivity";
import { channels } from "@yard/shared/protocol";
import { hub } from "#lib/realtime/hub.ts";
import { copyText, errorText } from "#lib/format/nav.ts";
import { appsApi, type AppAction, type AppRowAction } from "./client.ts";
import { DeviceLinks } from "./device-links.svelte.ts";
import { AppEnvState } from "./app-env.svelte.ts";
import { ConfigEditor, type ConfigLayer } from "./config-editor.svelte.ts";
import { EnvLayer } from "./env.svelte.ts";
import { streamLocalLogs } from "./local-logs.ts";

export type AppRef = { repo: string; name: string };
export type AppsDrawer = { kind: "logs" | "data"; repo: string; name: string } | { kind: "env" } | null;

const REFRESH_MS = 250;
const PAGE = 50;
/** Lines kept in the log drawer; older ones drop off the top. */
const MAX_LINES = 5000;

export const appKey = (app: AppRef) => `${app.repo}/${app.name}`;

export interface AppsViewOptions {
	containerId: string;
	workspaceId: string;
	toast: (text: string, tone?: "default" | "error") => void;
	/** "Set up apps": asks the agent in a project of its own; resolves to whether it was sent. */
	ask?: () => Promise<boolean>;
}

export class AppsView {
	data = $state.raw<ProjectApps | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** Per app (`repo/name`): what is in flight. */
	readonly busy = new SvelteMap<string, AppRowBusy>();
	allBusy = $state<"start" | "stop" | "reset" | null>(null);
	asking = $state(false);
	/** "Promote to workspace" for all of the project's own apps is on its way. */
	promotingAll = $state(false);
	/** Why an app was not promoted by that, by `<repo>/<name>`. */
	promoteErrors = $state.raw<Record<string, string>>({});

	drawer = $state.raw<AppsDrawer>(null);

	// ── Logs of the app in the drawer ─────────────────────────────────
	logLines = $state.raw<AppLogLine[]>([]);
	logsLoading = $state(false);
	logsError = $state<string | null>(null);
	#logInstance: string | null = null;
	#logSeqs = new Set<number>();

	// ── Data browser ──────────────────────────────────────────────────
	tables = $state.raw<DbTable[]>([]);
	table = $state<string | null>(null);
	rows = $state.raw<DbRows | null>(null);
	offset = $state(0);
	readonly limit = PAGE;
	dbLoading = $state(false);
	dbError = $state<string | null>(null);
	query = $state("");
	queryRunning = $state(false);

	// ── Env ───────────────────────────────────────────────────────────
	envTab = $state<"project" | "workspace">("project");
	readonly projectEnv: EnvLayer;
	readonly workspaceEnv: EnvLayer;

	// ── Dialogs ───────────────────────────────────────────────────────
	/** Reset asked for one app, or for all of them. */
	resetting = $state.raw<AppRef | "all" | null>(null);
	keepData = $state(false);
	editor = $state.raw<ConfigEditor | null>(null);

	#timer: ReturnType<typeof setTimeout> | null = null;
	#seq = 0;

	/** "Open on a device": the dialog with an app's device links. */
	readonly devices: DeviceLinks;

	constructor(private readonly options: AppsViewOptions) {
		const { containerId, workspaceId } = options;
		this.devices = new DeviceLinks(options.toast);
		this.projectEnv = new EnvLayer({ load: () => appsApi.projectEnv(containerId), save: (entries) => appsApi.putProjectEnv(containerId, workspaceId, entries) });
		this.workspaceEnv = new EnvLayer({ load: () => appsApi.workspaceEnv(workspaceId), save: (entries) => appsApi.putWorkspaceEnv(workspaceId, entries) });
	}

	/** Starts following the project; returns the function that stops it (what an `$effect` returns). */
	start(): () => void {
		const offProject = hub.subscribe(channels.container(this.options.containerId), (event) => {
			if (event.name === "app.status") this.#status(event.payload as { repo: string; name: string; instance: AppInstance | null });
			else if (event.name === "app.log") this.#log(event.payload as { repo: string; name: string; instanceId: string; lines: AppLogLine[] });
		});
		const offWorkspace = hub.subscribe(channels.workspace(this.options.workspaceId), (event) => {
			if (event.name !== "app.config") return;
			const payload = event.payload as { containerId?: string | null } | null;
			// Another project's own layer does not touch this one.
			if (payload?.containerId && payload.containerId !== this.options.containerId) return;
			this.refresh();
			if (this.workspaceEnv.loaded && !this.workspaceEnv.dirty) void this.workspaceEnv.load();
			if (payload?.containerId && this.projectEnv.loaded && !this.projectEnv.dirty) void this.projectEnv.load();
		});
		void this.load();
		return () => {
			offProject();
			offWorkspace();
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = null;
		};
	}

	// ── The list ──────────────────────────────────────────────────────
	get apps(): ResolvedApp[] {
		return this.data?.apps ?? [];
	}

	/** Apps grouped by repository, in the order the API lists them. */
	get groups(): { repo: string; apps: ResolvedApp[] }[] {
		const out: { repo: string; apps: ResolvedApp[] }[] = [];
		for (const app of this.apps) {
			const group = out.find((g) => g.repo === app.repo);
			if (group) group.apps.push(app);
			else out.push({ repo: app.repo, apps: [app] });
		}
		return out;
	}

	get blocked(): string | null {
		return this.data?.blocked ?? null;
	}

	get anyRunning(): boolean {
		return this.apps.some((app) => app.instance && app.instance.state !== "stopped" && app.instance.state !== "error");
	}

	get anyStartable(): boolean {
		return !this.blocked && this.apps.some((app) => !app.missing.length && !(app.noWorktree && app.spec.kind !== "database") && (!app.instance || app.instance.state === "stopped" || app.instance.state === "error"));
	}

	find(ref: AppRef): ResolvedApp | undefined {
		return this.apps.find((app) => app.repo === ref.repo && app.name === ref.name);
	}

	refresh(): void {
		this.#timer ??= setTimeout(() => {
			this.#timer = null;
			void this.load();
		}, REFRESH_MS);
	}

	async load(): Promise<void> {
		const seq = ++this.#seq;
		try {
			const data = await appsApi.list(this.options.containerId);
			if (seq !== this.#seq) return;
			this.#take(data);
			this.error = null;
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
	}

	#take(data: ProjectApps): void {
		this.#seq++;
		this.data = data;
		this.loaded = true;
		// The app in the drawer may be gone (promoted, deleted, hidden).
		const drawer = this.drawer;
		if (drawer && drawer.kind !== "env" && !this.find(drawer)) this.drawer = null;
	}

	#status(payload: { repo: string; name: string; instance: AppInstance | null }): void {
		if (!this.data) return;
		let found = false;
		const apps = this.data.apps.map((app) => {
			if (app.repo !== payload.repo || app.name !== payload.name) return app;
			found = true;
			return { ...app, instance: payload.instance };
		});
		if (found) this.data = { ...this.data, apps };
		else this.refresh();
		const drawer = this.drawer;
		// A reset forgets the logs; a new instance starts its own.
		if (drawer?.kind === "logs" && drawer.repo === payload.repo && drawer.name === payload.name && (payload.instance === null || (this.#logInstance && payload.instance.id !== this.#logInstance))) {
			this.#logInstance = payload.instance?.id ?? null;
			this.#resetLog();
		}
	}

	// ── Actions ───────────────────────────────────────────────────────
	async act(ref: AppRef, action: AppRowAction, keepData?: boolean, renameHost?: boolean): Promise<boolean> {
		const key = appKey(ref);
		if (this.busy.get(key)) return false;
		this.busy.set(key, action);
		try {
			this.#take(await appsApi.action(this.options.containerId, ref.repo, ref.name, action, keepData, renameHost));
			if (action === "reset" && this.drawer?.kind === "logs" && appKey(this.drawer) === key) this.#resetLog();
			return true;
		} catch (err) {
			this.options.toast(`${ref.name}: ${errorText(err)}`, "error");
			return false;
		} finally {
			this.busy.delete(key);
		}
	}

	startApp = (ref: AppRef) => this.act(ref, "start");
	stopApp = (ref: AppRef) => this.act(ref, "stop");
	restartApp = (ref: AppRef) => this.act(ref, "restart");
	/** Restarts under the address the naming rules make (the one it kept spells a domain): the old address stops working. */
	renameApp = (ref: AppRef) => this.act(ref, "restart", undefined, true);
	/** New random addresses for the app's `link` ports; the old ones stop answering. */
	rotateLink = (ref: AppRef) => this.act(ref, "rotate-link");

	async all(action: "start" | "stop" | "reset", keepData?: boolean): Promise<boolean> {
		if (this.allBusy) return false;
		this.allBusy = action;
		try {
			this.#take(await appsApi.actionAll(this.options.containerId, action, keepData));
			if (action === "reset" && this.drawer?.kind === "logs") this.#resetLog();
			return true;
		} catch (err) {
			this.options.toast(errorText(err), "error");
			return false;
		} finally {
			this.allBusy = null;
		}
	}

	startAll = () => this.all("start");
	stopAll = () => this.all("stop");
	resetAll = (keepData: boolean) => this.all("reset", keepData);

	askReset(target: AppRef | "all"): void {
		this.keepData = false;
		this.resetting = target;
	}

	async confirmReset(): Promise<void> {
		const target = this.resetting;
		if (!target) return;
		const ok = target === "all" ? await this.resetAll(this.keepData) : await this.act(target, "reset", this.keepData);
		if (ok) {
			this.resetting = null;
			this.options.toast(target === "all" ? "Apps reset" : `${target.name} reset`);
		}
	}

	async promote(ref: AppRef): Promise<void> {
		const key = appKey(ref);
		if (this.busy.get(key)) return;
		this.busy.set(key, "promote");
		try {
			await appsApi.promote(this.options.containerId, ref.repo, ref.name);
			this.options.toast(`${ref.name} is now a workspace app`);
			await this.load();
		} catch (err) {
			this.options.toast(errorText(err), "error");
		} finally {
			this.busy.delete(key);
		}
	}

	/** Apps of this project's own layer: other projects of the workspace do not see them. */
	get projectOnly(): ResolvedApp[] {
		return this.apps.filter((app) => app.source === "project");
	}

	/** "Promote to workspace" for every app only this project has, one by one; the ones that fail stay, with why. */
	async promoteAll(): Promise<void> {
		if (this.promotingAll) return;
		this.promotingAll = true;
		const failed: Record<string, string> = {};
		let moved = 0;
		try {
			for (const app of this.projectOnly) {
				try {
					await appsApi.promote(this.options.containerId, app.repo, app.name);
					moved++;
				} catch (err) {
					failed[appKey(app)] = errorText(err);
				}
			}
			this.promoteErrors = failed;
			if (moved) this.options.toast(moved === 1 ? "1 app is now a workspace app" : `${moved} apps are now workspace apps`);
			await this.load();
		} finally {
			this.promotingAll = false;
		}
	}

	/** Shows an app that a lower layer hides, by removing the config that hides it. */
	async unhide(hidden: { repo: string; name: string; by: ConfigLayer }): Promise<void> {
		try {
			if (hidden.by === "project") await appsApi.deleteProjectConfig(this.options.containerId, hidden.repo, hidden.name);
			else if (hidden.by === "workspace") await appsApi.deleteWorkspaceConfig(this.options.workspaceId, hidden.repo, hidden.name);
			else return this.options.toast("An org admin can change the org defaults.", "error");
			await this.load();
		} catch (err) {
			this.options.toast(errorText(err), "error");
		}
	}

	async setUpWithAgent(): Promise<void> {
		if (!this.options.ask || this.asking) return;
		this.asking = true;
		try {
			if (await this.options.ask()) this.options.toast("Asked the agent to propose apps, in a project of its own");
		} finally {
			this.asking = false;
		}
	}

	// ── Editing configs ───────────────────────────────────────────────
	/**
	 * Edit an app: a project app is saved in the project, any other in the
	 * workspace (an org default edited here becomes the workspace's own copy).
	 */
	/** An app's settings on its Environment section, from its group in the Environment list. */
	openEnv(repo: string, name: string): void {
		const app = this.apps.find((entry) => entry.repo === repo && entry.name === name);
		if (app) this.edit(app, "env");
	}

	/** `focus`: open on the Environment section (from a row's "N need a value"). */
	edit(app: ResolvedApp, focus?: "env"): void {
		const layer: ConfigLayer = app.source === "project" ? "project" : "workspace";
		const { containerId, workspaceId } = this.options;
		// In a project, a value set on the app is the project's own: it wins over the workspace's there and nowhere else.
		const env = new AppEnvState(
			{ load: () => appsApi.appEnv(containerId, app.repo, app.name), set: (name, value, secret) => appsApi.setAppEnv(containerId, workspaceId, app.repo, app.name, name, value, secret), remove: (name) => appsApi.removeAppEnv(containerId, app.repo, app.name, name) },
			"project",
			this.apps.filter((other) => other.repo === app.repo && other.name !== app.name && other.spec.kind !== "database").map((other) => other.name),
			() => void this.load(),
		);
		this.editor = new ConfigEditor({
			env,
			focus,
			layer,
			repo: app.repo,
			name: app.name,
			spec: app.spec,
			note: layer === "project" ? "Saved for this project only. Promote it to share it with the workspace." : app.source === "org" ? "Saved as this workspace's own copy; the org default stays as it is." : "Saved for every project in this workspace.",
			save: (repo, name, spec) => this.#saveConfig(layer, repo, name, spec),
		});
	}

	/** A new project-layer app in one of the project's repositories. */
	add(repos: string[]): void {
		this.editor = new ConfigEditor({ layer: "project", repo: repos[0] ?? "", name: "", spec: null, repos, note: "Saved for this project only. Promote it to share it with the workspace.", save: (repo, name, spec) => this.#saveConfig("project", repo, name, spec) });
	}

	/** Hides an inherited app in this workspace. */
	async hide(app: ResolvedApp): Promise<void> {
		try {
			await appsApi.putWorkspaceConfig(this.options.workspaceId, app.repo, app.name, { ...app.spec, disabled: true });
			await this.load();
		} catch (err) {
			this.options.toast(errorText(err), "error");
		}
	}

	async #saveConfig(layer: ConfigLayer, repo: string, name: string, spec: AppSpecInput): Promise<void> {
		if (layer === "project") await appsApi.putProjectConfig(this.options.containerId, repo, name, spec);
		else await appsApi.putWorkspaceConfig(this.options.workspaceId, repo, name, spec);
		this.editor = null;
		this.options.toast(`Saved ${name}`);
		await this.load();
	}

	// ── The drawer ────────────────────────────────────────────────────
	isOpen(ref: AppRef, kind: "logs" | "data"): boolean {
		const drawer = this.drawer;
		return !!drawer && drawer.kind === kind && drawer.repo === ref.repo && drawer.name === ref.name;
	}

	toggleLogs(ref: AppRef): void {
		if (this.isOpen(ref, "logs")) return this.close();
		this.drawer = { kind: "logs", ...ref };
		this.#logInstance = this.find(ref)?.instance?.id ?? null;
		this.#resetLog();
		void this.#loadLogs(ref);
	}

	toggleData(ref: AppRef): void {
		if (this.isOpen(ref, "data")) return this.close();
		this.#localLog?.abort();
		this.drawer = { kind: "data", ...ref };
		this.tables = [];
		this.table = null;
		this.rows = null;
		this.offset = 0;
		this.dbError = null;
		void this.#loadTables(ref);
	}

	toggleEnv(): void {
		if (this.drawer?.kind === "env") return this.close();
		this.#localLog?.abort();
		this.drawer = { kind: "env" };
		this.projectEnv.ensure();
		this.workspaceEnv.ensure();
	}

	close(): void {
		this.drawer = null;
		this.#localLog?.abort();
		this.#localLog = null;
	}

	// ── Logs ──────────────────────────────────────────────────────────
	#resetLog(): void {
		this.logLines = [];
		this.#logSeqs = new Set();
		this.logsError = null;
	}

	#append(lines: AppLogLine[]): void {
		const fresh = lines.filter((line) => !this.#logSeqs.has(line.seq));
		if (!fresh.length) return;
		for (const line of fresh) this.#logSeqs.add(line.seq);
		const last = this.logLines.at(-1);
		let next = [...this.logLines, ...fresh];
		// The backlog can arrive after live lines: keep them in order.
		if (last && fresh.some((line) => line.seq < last.seq)) next.sort((a, b) => a.seq - b.seq);
		if (next.length > MAX_LINES) next = next.slice(next.length - MAX_LINES);
		this.logLines = next;
	}

	/** The open log stream from this computer's runner (Yard for desktop), if any. */
	#localLog: AbortController | null = null;

	async #loadLogs(ref: AppRef): Promise<void> {
		this.logsLoading = true;
		this.#localLog?.abort();
		const local = new AbortController();
		this.#localLog = local;
		try {
			// Yard for desktop: backlog and live lines straight from this computer's runner when it hosts the app.
			const streaming = await streamLocalLogs({
				workspaceId: this.options.workspaceId,
				containerId: this.options.containerId,
				app: ref,
				signal: local.signal,
				onLines: (lines) => {
					if (this.isOpen(ref, "logs")) this.#append(lines);
				},
			});
			if (streaming) return;
			const { lines } = await appsApi.logs(this.options.containerId, ref.repo, ref.name, 0);
			if (this.isOpen(ref, "logs")) this.#append(lines);
		} catch (err) {
			if (this.isOpen(ref, "logs")) this.logsError = errorText(err);
		} finally {
			this.logsLoading = false;
		}
	}

	#log(payload: { repo: string; name: string; instanceId: string; lines: AppLogLine[] }): void {
		if (!this.isOpen(payload, "logs")) return;
		if (this.#logInstance && payload.instanceId !== this.#logInstance) {
			this.#resetLog();
		}
		this.#logInstance = payload.instanceId;
		this.#append(payload.lines);
	}

	/** Empties the drawer; the lines seen stay known, so a late backlog does not bring them back. */
	clearLogs(): void {
		this.logLines = [];
	}

	async copyLogs(): Promise<void> {
		const text = this.logLines.map((line) => line.text).join("\n");
		if (await copyText(text)) this.options.toast(`Copied ${this.logLines.length} lines`);
		else this.options.toast("The browser did not allow copying.", "error");
	}

	// ── Data ──────────────────────────────────────────────────────────
	async #loadTables(ref: AppRef): Promise<void> {
		this.dbLoading = true;
		try {
			const { tables } = await appsApi.tables(this.options.containerId, ref.repo, ref.name);
			if (!this.isOpen(ref, "data")) return;
			this.tables = tables;
			const first = tables[0];
			if (first && !this.table) await this.selectTable(first);
		} catch (err) {
			if (this.isOpen(ref, "data")) this.dbError = errorText(err);
		} finally {
			this.dbLoading = false;
		}
	}

	async selectTable(table: DbTable): Promise<void> {
		this.table = `${table.schema}.${table.name}`;
		await this.page(0);
	}

	async page(offset: number): Promise<void> {
		const drawer = this.drawer;
		if (drawer?.kind !== "data" || !this.table) return;
		this.dbLoading = true;
		this.dbError = null;
		try {
			const rows = await appsApi.rows(this.options.containerId, drawer.repo, drawer.name, this.table, offset, this.limit);
			if (!this.isOpen(drawer, "data")) return;
			this.rows = rows;
			this.offset = offset;
		} catch (err) {
			this.dbError = errorText(err);
		} finally {
			this.dbLoading = false;
		}
	}

	async runQuery(): Promise<void> {
		const drawer = this.drawer;
		const sql = this.query.trim();
		if (drawer?.kind !== "data" || !sql || this.queryRunning) return;
		this.queryRunning = true;
		this.dbError = null;
		try {
			const rows = await appsApi.query(this.options.containerId, drawer.repo, drawer.name, sql);
			if (!this.isOpen(drawer, "data")) return;
			this.table = null;
			this.offset = 0;
			this.rows = rows;
		} catch (err) {
			this.dbError = errorText(err);
		} finally {
			this.queryRunning = false;
		}
	}
}
