/**
 * The Environments section of the workspace's Apps page (docs/hosting.md, Environments): named sets of the workspace's
 * apps with no project behind them, each from a branch chosen per repository. One is open at a time, its apps listed
 * under its row with the same actions as the workspace's own; its logs, shell and env open over the page.
 *
 * Realtime, on the workspace's channel: `app.environments` reads the list again; `app.status` with an `environmentId`
 * reads the list again (its counts) and, for the open one, its apps.
 */
import type { AppEnvironment, AppEnvironmentApps, ResolvedApp } from "@yard/shared/contract";
import type { AppLogLine } from "@yard/shared/protocol";
import type { AppRowBusy, AppRowUrl, EnvironmentRowSource } from "@yard/shared/ui";
import { SvelteMap } from "svelte/reactivity";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { copyText, errorText } from "@yard/web/lib/format/nav.ts";
import type { WorkspaceSession } from "@yard/web/lib/state/workspace.svelte.ts";
import { AppEnvState } from "@yard/web/lib/apps/app-env.svelte.ts";
import type { AppRef } from "@yard/web/lib/apps/apps.svelte.ts";
import { appsApi, type AppAction } from "@yard/web/lib/apps/client.ts";
import { DeviceLinks } from "@yard/web/lib/apps/device-links.svelte.ts";

const REFRESH_MS = 250;
const LOG_POLL_MS = 2000;
const MAX_LINES = 5000;

/** A repository of the workspace, as the New environment dialog offers it. */
export interface EnvironmentRepo {
	id: string;
	slug: string;
	/** The branch the workspace reads it at: what an environment runs when nothing else is chosen. */
	base: string;
}

/** The New environment (or Change branches) dialog. `branches`: per repository slug, the branch chosen. */
export interface EnvironmentDraft {
	mode: "create" | "edit";
	id: string | null;
	name: string;
	branches: Record<string, string>;
	start: boolean;
	saving: boolean;
	error: string | null;
}

/** An app of an environment, for the logs, the shell and its env: which environment, and which app. */
export interface EnvironmentAppRef extends AppRef {
	env: string;
	envName: string;
}

const linked = (urls: NonNullable<ResolvedApp["instance"]>["urls"]): AppRowUrl[] => urls.map((link) => ({ ...link, href: link.visibility === "team" ? `/open-app?url=${encodeURIComponent(link.url)}` : link.url }));

export class EnvironmentsState {
	list = $state.raw<AppEnvironment[]>([]);
	max = $state(10);
	loaded = $state(false);
	error = $state<string | null>(null);
	repos = $state.raw<EnvironmentRepo[]>([]);

	/** The environment whose apps are listed under its row, and those apps. */
	openId = $state<string | null>(null);
	view = $state.raw<AppEnvironmentApps | null>(null);
	viewError = $state<string | null>(null);
	/** Per environment (`<id>`) or app (`<id>/<repo>/<name>`): what is in flight. */
	readonly busy = new SvelteMap<string, AppRowBusy | "start" | "stop">();

	draft = $state<EnvironmentDraft | null>(null);
	/** Remote branches per repository slug, for the dialog. */
	branchOptions = $state.raw<Record<string, string[]>>({});
	branchesLoading = $state(false);

	deleting = $state.raw<AppEnvironment | null>(null);
	deleteBusy = $state(false);
	renaming = $state<{ env: AppEnvironment; name: string; saving: boolean; error: string | null } | null>(null);

	resetting = $state.raw<EnvironmentAppRef | null>(null);
	keepData = $state(true);
	terminalOf = $state.raw<EnvironmentAppRef | null>(null);
	envOf = $state.raw<{ ref: EnvironmentAppRef; state: AppEnvState } | null>(null);

	logsOf = $state.raw<EnvironmentAppRef | null>(null);
	logLines = $state.raw<AppLogLine[]>([]);
	logsLoading = $state(false);
	logsError = $state<string | null>(null);
	#logTimer: ReturnType<typeof setInterval> | null = null;
	#timer: ReturnType<typeof setTimeout> | null = null;
	#seq = 0;

	/** "Open on a device" for an app of the open environment. */
	readonly devices: DeviceLinks;

	constructor(private readonly session: WorkspaceSession) {
		this.devices = new DeviceLinks((text, tone) => session.toast(text, tone));
	}

	get #ws(): string {
		return this.session.workspace?.id ?? "";
	}

	get canEdit(): boolean {
		return this.session.workspace?.role !== "viewer";
	}

	get full(): boolean {
		return this.list.length >= this.max;
	}

	/** An app status or an environments event on the workspace's channel. */
	onEvent(name: string, payload: { environmentId?: string | null }): void {
		if (name === "app.environments" || (name === "app.status" && payload.environmentId)) this.refresh();
	}

	stop(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.closeLogs();
	}

	async load(): Promise<void> {
		const ws = this.#ws;
		if (!ws) return;
		const seq = ++this.#seq;
		try {
			const [answer, repos] = await Promise.all([appsApi.environments(ws), this.repos.length ? Promise.resolve(null) : this.#readRepos(ws)]);
			if (seq !== this.#seq) return;
			this.list = answer.environments;
			this.max = answer.max;
			if (repos) this.repos = repos;
			this.error = null;
			if (this.openId && !this.list.some((e) => e.id === this.openId)) this.#close();
			else if (this.openId) await this.#readView(this.openId);
		} catch (err) {
			if (seq === this.#seq) this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
	}

	async #readRepos(ws: string): Promise<EnvironmentRepo[]> {
		const answer = await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws } } }));
		return answer.repos.filter((m) => !m.readOnly).map((m) => ({ id: m.repo.id, slug: m.repo.slug, base: m.branch }));
	}

	refresh(): void {
		if (this.#timer) return;
		this.#timer = setTimeout(() => {
			this.#timer = null;
			void this.load();
		}, REFRESH_MS);
	}

	/** How the row names the branch of each repository. */
	sources(env: AppEnvironment): EnvironmentRowSource[] {
		return env.sources.map((s) => ({ repo: s.repo, branch: s.branch ?? s.baseBranch ?? "base branch", base: !s.branch, gone: s.gone }));
	}

	// ── The open environment ──────────────────────────────────────────
	async toggle(env: AppEnvironment): Promise<void> {
		if (this.openId === env.id) return this.#close();
		this.openId = env.id;
		this.view = null;
		this.viewError = null;
		await this.#readView(env.id);
	}

	#close(): void {
		this.openId = null;
		this.view = null;
		this.viewError = null;
	}

	async #readView(id: string): Promise<void> {
		try {
			const view = (await appsApi.environmentView(this.#ws, id)) as AppEnvironmentApps;
			if (this.openId === id) this.view = view;
		} catch (err) {
			if (this.openId === id) this.viewError = errorText(err);
		}
	}

	get apps(): ResolvedApp[] {
		return this.view?.apps ?? [];
	}

	urls(app: ResolvedApp): AppRowUrl[] {
		return linked(app.instance?.urls ?? []);
	}

	appBusy(app: AppRef): AppRowBusy | null {
		return (this.openId ? this.busy.get(`${this.openId}/${app.repo}/${app.name}`) : undefined) ?? null;
	}

	envBusy(env: AppEnvironment): "start" | "stop" | null {
		const value = this.busy.get(env.id);
		return value === "start" || value === "stop" ? value : null;
	}

	#ref(app: AppRef): EnvironmentAppRef | null {
		const env = this.list.find((e) => e.id === this.openId);
		return env ? { env: env.id, envName: env.name, repo: app.repo, name: app.name } : null;
	}

	// ── Lifecycle ─────────────────────────────────────────────────────
	async all(env: AppEnvironment, kind: "start" | "stop"): Promise<void> {
		if (this.busy.get(env.id)) return;
		this.busy.set(env.id, kind);
		try {
			const view = (await appsApi.environmentAll(this.#ws, env.id, kind)) as AppEnvironmentApps;
			if (this.openId === env.id) this.view = view;
			this.list = this.list.map((e) => (e.id === env.id ? view.environment : e));
		} catch (err) {
			this.session.toast(errorText(err), "error");
			this.refresh();
		} finally {
			this.busy.delete(env.id);
		}
	}

	async act(app: AppRef, kind: AppAction, keepData?: boolean): Promise<boolean> {
		const id = this.openId;
		if (!id) return false;
		const key = `${id}/${app.repo}/${app.name}`;
		if (this.busy.get(key)) return false;
		this.busy.set(key, kind);
		try {
			const view = (await appsApi.environmentAction(this.#ws, id, app.repo, app.name, kind, keepData)) as AppEnvironmentApps;
			if (this.openId === id) this.view = view;
			this.list = this.list.map((e) => (e.id === id ? view.environment : e));
			return true;
		} catch (err) {
			this.session.toast(errorText(err), "error");
			this.refresh();
			return false;
		} finally {
			this.busy.delete(key);
		}
	}

	askReset(app: AppRef): void {
		this.keepData = true;
		this.resetting = this.#ref(app);
	}

	async confirmReset(): Promise<void> {
		const ref = this.resetting;
		if (ref && (await this.act(ref, "reset", this.keepData))) this.resetting = null;
	}

	// ── New environment, branches, rename, delete ─────────────────────
	create(): void {
		this.draft = { mode: "create", id: null, name: "", branches: Object.fromEntries(this.repos.map((r) => [r.slug, r.base])), start: true, saving: false, error: null };
		void this.#readBranches();
	}

	changeBranches(env: AppEnvironment): void {
		this.draft = { mode: "edit", id: env.id, name: env.name, branches: Object.fromEntries(env.sources.map((s) => [s.repo, s.branch ?? s.baseBranch ?? ""])), start: false, saving: false, error: null };
		void this.#readBranches();
	}

	/** Each repository's remote branches; the base branch first. A repository that cannot say offers its base branch only. */
	async #readBranches(): Promise<void> {
		this.branchesLoading = true;
		const ws = this.#ws;
		const out: Record<string, string[]> = {};
		await Promise.all(
			this.repos.map(async (r) => {
				const answer = await appsApi.repoBranches(ws, r.id).catch(() => null);
				const names = answer?.details?.length ? answer.details.map((d) => d.name) : (answer?.branches ?? []);
				out[r.slug] = [r.base, ...names.filter((n) => n !== r.base)];
			}),
		);
		this.branchOptions = out;
		this.branchesLoading = false;
	}

	async saveDraft(): Promise<void> {
		const draft = this.draft;
		if (!draft || draft.saving) return;
		const name = draft.name.trim();
		if (draft.mode === "create" && !name) {
			draft.error = "Give the environment a name.";
			return;
		}
		const sources = this.repos.map((r) => ({ repo: r.slug, branch: draft.branches[r.slug] && draft.branches[r.slug] !== r.base ? draft.branches[r.slug]! : null }));
		draft.saving = true;
		draft.error = null;
		try {
			const ws = this.#ws;
			const saved = draft.mode === "create" ? await appsApi.createEnvironment(ws, { name, sources, start: draft.start }) : await appsApi.patchEnvironment(ws, draft.id!, { sources });
			this.draft = null;
			this.session.toast(draft.mode === "create" ? (draft.start ? `Made ${saved.name}; its apps are starting` : `Made ${saved.name}`) : `${saved.name} runs the new branches from its next start; running apps restart now`);
			await this.load();
			if (draft.mode === "create" && this.openId !== saved.id) await this.toggle(saved);
		} catch (err) {
			if (this.draft === draft) {
				draft.saving = false;
				draft.error = errorText(err);
			}
		}
	}

	rename(env: AppEnvironment): void {
		this.renaming = { env, name: env.name, saving: false, error: null };
	}

	async saveRename(): Promise<void> {
		const r = this.renaming;
		if (!r || r.saving) return;
		const name = r.name.trim();
		if (!name) {
			r.error = "Give the environment a name.";
			return;
		}
		r.saving = true;
		try {
			await appsApi.patchEnvironment(this.#ws, r.env.id, { name });
			this.renaming = null;
			await this.load();
		} catch (err) {
			r.saving = false;
			r.error = errorText(err);
		}
	}

	async confirmDelete(): Promise<void> {
		const env = this.deleting;
		if (!env || this.deleteBusy) return;
		this.deleteBusy = true;
		try {
			await appsApi.deleteEnvironment(this.#ws, env.id);
			this.deleting = null;
			this.session.toast(`Deleted ${env.name}`);
			if (this.openId === env.id) this.#close();
			await this.load();
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.deleteBusy = false;
		}
	}

	// ── An app's env in the environment ───────────────────────────────
	openEnv(app: ResolvedApp): void {
		const ref = this.#ref(app);
		if (!ref) return;
		const ws = this.#ws;
		const state = new AppEnvState(
			{
				load: () => appsApi.environmentAppEnv(ws, ref.env, app.repo, app.name),
				set: (name, value, secret) => appsApi.setEnvironmentAppEnv(ws, ref.env, app.repo, app.name, name, value, secret),
				remove: (name) => appsApi.removeEnvironmentAppEnv(ws, ref.env, app.repo, app.name, name),
			},
			"environment",
			this.apps.filter((other) => other.repo === app.repo && other.name !== app.name && other.spec.kind !== "database").map((other) => other.name),
			() => this.refresh(),
		);
		this.envOf = { ref, state };
		void state.load();
	}

	// ── Terminal ──────────────────────────────────────────────────────
	openTerminal(app: AppRef): void {
		this.terminalOf = this.#ref(app);
	}

	async terminalId(ref: EnvironmentAppRef): Promise<string> {
		return (await appsApi.environmentTerminal(this.#ws, ref.env, ref.repo, ref.name)).id;
	}

	// ── Logs ──────────────────────────────────────────────────────────
	openLogs(app: AppRef): void {
		const ref = this.#ref(app);
		if (!ref) return;
		this.closeLogs();
		this.logsOf = ref;
		this.logLines = [];
		this.logsError = null;
		this.logsLoading = true;
		void this.#readLogs(ref);
		this.#logTimer = setInterval(() => void this.#readLogs(ref), LOG_POLL_MS);
	}

	closeLogs(): void {
		if (this.#logTimer) clearInterval(this.#logTimer);
		this.#logTimer = null;
		this.logsOf = null;
	}

	async #readLogs(ref: EnvironmentAppRef): Promise<void> {
		try {
			const since = this.logLines.at(-1)?.seq ?? 0;
			const { lines } = await appsApi.environmentLogs(this.#ws, ref.env, ref.repo, ref.name, since);
			if (this.logsOf !== ref) return;
			const fresh = lines.filter((line) => line.seq > since);
			if (fresh.length) this.logLines = [...this.logLines, ...fresh].slice(-MAX_LINES);
			this.logsError = null;
		} catch (err) {
			if (this.logsOf === ref) this.logsError = errorText(err);
		} finally {
			if (this.logsOf === ref) this.logsLoading = false;
		}
	}

	async copyLogs(): Promise<void> {
		if (await copyText(this.logLines.map((line) => line.text).join("\n"))) this.session.toast("Copied the log");
	}
}
