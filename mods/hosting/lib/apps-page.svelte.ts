/**
 * The workspace's Apps page (docs/hosting.md): its own apps per repository
 * (run from the workspace's copy of each, on the base branch) on the runner
 * that hosts them, the domain their addresses are under, and the previews of
 * its open projects.
 *
 * Realtime, on the workspace's channel (`ws:<id>`): `app.status` without a
 * project updates one of the workspace's apps in place, with one the previews
 * are read again; `app.config` means a config, the runner or a domain
 * changed, so everything is read again. An environment's (`environmentId`)
 * and `app.environments` go to the Environments section.
 */
import type { AppInstance, ProjectPreview, ResolvedApp, WorkspaceApps, WorkspaceAppsDomain, WorkspaceAppsSettings } from "@yard/shared/contract";
import { type AppLogLine, channels, DB_ENGINES } from "@yard/shared/protocol";
import type { AppRowBusy, AppRowState, AppRowUrl } from "@yard/shared/ui";
import { SvelteMap } from "svelte/reactivity";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { hub } from "@yard/web/lib/realtime/hub.ts";
import { copyText, errorText } from "@yard/web/lib/format/nav.ts";
import type { WorkspaceSession } from "@yard/web/lib/state/workspace.svelte.ts";
import { type AppRef, appKey } from "@yard/web/lib/apps/apps.svelte.ts";
import { appsApi, type AppAction, type AppRowAction } from "@yard/web/lib/apps/client.ts";
import { DeviceLinks } from "@yard/web/lib/apps/device-links.svelte.ts";
import { AppEnvState } from "@yard/web/lib/apps/app-env.svelte.ts";
import { ConfigEditor } from "@yard/web/lib/apps/config-editor.svelte.ts";
import { EnvLayer } from "@yard/web/lib/apps/env.svelte.ts";
import { EnvironmentsState } from "./environments.svelte.ts";
import { askToSetUpApps } from "@yard/web/lib/apps/setup.ts";

const REFRESH_MS = 250;
const LOG_POLL_MS = 2000;
const MAX_LINES = 5000;

/** One project's preview: its apps that are not stopped, as one row. */
export interface PreviewRow {
	containerId: string;
	slug: string;
	title: string;
	/** "Its branch, web only" or "Its branch, web and api". */
	summary: string;
	urls: AppRowUrl[];
	state: AppRowState;
	error: string | null;
}

const KIND: Record<string, string> = { service: "Service", static: "Static site", dockerfile: "Dockerfile", database: "Database" };
const ENGINE: Record<string, string> = { postgres: "Postgres", mysql: "MySQL", redis: "Redis" };
/** The state a project's row shows for several apps: what needs a look first. */
const RANK: AppRowState[] = ["error", "pending", "fetching", "building", "starting", "running", "sleeping", "stopped"];

/** A team app is opened through Yard, which signs the visitor in to its host first. */
const linked = (urls: AppInstance["urls"]): AppRowUrl[] => urls.map((link) => ({ ...link, href: link.visibility === "team" ? `/open-app?url=${encodeURIComponent(link.url)}` : link.url }));

/** "Service, port 5173", "Database, Postgres 16": what an app is, under its name. */
export function appSummary(app: Pick<ResolvedApp, "spec">): string {
	const spec = app.spec;
	if (spec.kind === "database") return spec.engine ? `Database, ${ENGINE[spec.engine]} ${spec.version ?? DB_ENGINES[spec.engine].version}` : "Database";
	const ports = spec.ports.map((port) => port.port);
	return [KIND[spec.kind] ?? spec.kind, ports.length ? `${ports.length === 1 ? "port" : "ports"} ${ports.join(", ")}` : null].filter(Boolean).join(", ");
}

/** "apps/web, bun run dev", "postgres 16": where an app runs from. */
export function appRunsFrom(app: Pick<ResolvedApp, "spec">): string {
	const spec = app.spec;
	if (spec.kind === "database") return spec.engine ? `${DB_ENGINES[spec.engine].image} ${spec.version ?? DB_ENGINES[spec.engine].version}` : "";
	const what = spec.kind === "static" ? (spec.publishDir ? `publishes ${spec.publishDir}` : spec.build) : spec.kind === "dockerfile" ? (spec.file ?? "Dockerfile") : spec.start;
	return [spec.workdir?.replace(/\/+$/, "") || null, what].filter(Boolean).join(", ");
}

/**
 * The page's lead: "Apps from atlas, on main, hosted by northport-gpu-01. Each project gets its own copy on its branch."
 * Several repositories on different base branches each name theirs; without a runner that hosts, it says so.
 */
export function appsLead(repos: { slug: string; base?: string | null }[], runner: string | null): string {
	const list = (items: string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
	const bases = new Set(repos.map((r) => r.base).filter(Boolean));
	const from =
		bases.size === 1 ? `${list(repos.map((r) => r.slug))}, on ${[...bases][0]}` : bases.size > 1 ? list(repos.map((r) => (r.base ? `${r.slug} on ${r.base}` : r.slug))) : list(repos.map((r) => r.slug));
	const where = runner ? `hosted by ${runner}` : "with no computer hosting them yet";
	return `Apps from ${from}, ${where}. Each project gets its own copy on its branch.`;
}

export class AppsPage {
	data = $state.raw<WorkspaceApps | null>(null);
	settings = $state.raw<WorkspaceAppsSettings | null>(null);
	/** The workspace's repositories: slug and `owner/name`. */
	repos = $state.raw<{ slug: string; fullName: string }[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** Per app (`repo/name`): what is in flight. */
	readonly busy = new SvelteMap<string, AppRowBusy>();
	/** Which setting is being saved. */
	saving = $state<"runner" | "domain" | "visibility" | null>(null);
	/** A repository whose apps are being saved as the org default. */
	savingDefault = $state<string | null>(null);
	asking = $state(false);

	editor = $state.raw<ConfigEditor | null>(null);
	/** Reset asked for one app. */
	resetting = $state.raw<AppRef | null>(null);
	keepData = $state(true);
	/** Remove asked for one app. */
	removing = $state.raw<ResolvedApp | null>(null);

	// ── Logs of one app, read again every two seconds while they are open ──
	logsOf = $state.raw<AppRef | null>(null);
	/** The app whose container shell is open. */
	terminalOf = $state.raw<AppRef | null>(null);
	logLines = $state.raw<AppLogLine[]>([]);
	logsLoading = $state(false);
	logsError = $state<string | null>(null);
	#logTimer: ReturnType<typeof setInterval> | null = null;

	readonly env: EnvLayer;
	/** The workspace's environments: its apps again, from a branch per repository, with no project. */
	readonly environments: EnvironmentsState;
	#timer: ReturnType<typeof setTimeout> | null = null;
	#seq = 0;

	/** "Open on a device": the dialog with an app's device links. */
	readonly devices: DeviceLinks;

	constructor(private readonly session: WorkspaceSession) {
		this.devices = new DeviceLinks((text, tone) => session.toast(text, tone));
		this.environments = new EnvironmentsState(session);
		this.env = new EnvLayer({ load: () => appsApi.workspaceEnv(this.#ws), save: (entries) => appsApi.putWorkspaceEnv(this.#ws, entries) });
	}

	get #ws(): string {
		return this.session.workspace?.id ?? "";
	}

	get canEdit(): boolean {
		return this.session.workspace?.role !== "viewer";
	}

	/** Starts following the workspace; returns the function that stops it (what an `$effect` returns). */
	start(): () => void {
		const off = hub.subscribe(channels.workspace(this.#ws), (event) => {
			if (event.name === "app.status") {
				const payload = event.payload as { containerId: string | null; environmentId?: string | null; repo: string; name: string; instance: AppInstance | null };
				if (payload.environmentId) this.environments.onEvent(event.name, payload);
				else if (payload.containerId) this.refresh();
				else this.#status(payload);
			} else if (event.name === "app.environments") {
				this.environments.onEvent(event.name, {});
			} else if (event.name === "app.config") {
				this.refresh();
				if (this.env.loaded && !this.env.dirty) void this.env.load();
			}
		});
		void this.load();
		void this.environments.load();
		return () => {
			off();
			this.environments.stop();
			if (this.#timer) clearTimeout(this.#timer);
			this.#timer = null;
			this.closeLogs();
		};
	}

	async load(): Promise<void> {
		const ws = this.#ws;
		if (!ws) return;
		const seq = ++this.#seq;
		const [view, settings, repos] = await Promise.allSettled([appsApi.workspaceView(ws), appsApi.settings(ws), unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws } } }))]);
		if (seq !== this.#seq) return;
		// The generated client types a named schema used as nullable elsewhere (`AppInstance`) as nullable everywhere: a preview always has one.
		if (view.status === "fulfilled") this.data = view.value as WorkspaceApps;
		if (settings.status === "fulfilled") this.settings = settings.value;
		if (repos.status === "fulfilled") this.repos = repos.value.repos.map((mounted) => ({ slug: mounted.repo.slug, fullName: mounted.repo.fullName }));
		const failed = [view, settings].find((result) => result.status === "rejected");
		this.error = failed ? errorText((failed as PromiseRejectedResult).reason) : null;
		this.loaded = true;
		if (this.apps.length && !this.env.loaded) this.env.ensure();
	}

	/** Reads everything again soon: several events in a burst make one request. */
	refresh(): void {
		if (this.#timer) return;
		this.#timer = setTimeout(() => {
			this.#timer = null;
			void this.load();
		}, REFRESH_MS);
	}

	#status(payload: { repo: string; name: string; instance: AppInstance | null }): void {
		if (!this.data) return;
		this.data = { ...this.data, apps: this.data.apps.map((app) => (app.repo === payload.repo && app.name === payload.name ? { ...app, instance: payload.instance } : app)) };
	}

	// ── What the page lists ───────────────────────────────────────────
	get apps(): ResolvedApp[] {
		return this.data?.apps ?? [];
	}

	/** Apps grouped by repository, each with the repository's `owner/name`. */
	get groups(): { repo: string; title: string; apps: ResolvedApp[] }[] {
		const out: { repo: string; title: string; apps: ResolvedApp[] }[] = [];
		for (const app of this.apps) {
			const group = out.find((g) => g.repo === app.repo);
			if (group) group.apps.push(app);
			else out.push({ repo: app.repo, title: this.repos.find((r) => r.slug === app.repo)?.fullName ?? app.repo, apps: [app] });
		}
		return out;
	}

	find(ref: AppRef): ResolvedApp | undefined {
		return this.apps.find((app) => app.repo === ref.repo && app.name === ref.name);
	}

	urls(app: ResolvedApp): AppRowUrl[] {
		return linked(app.instance?.urls ?? []);
	}

	/** One row per project that runs something: its apps by name, the first address, and the state that needs a look first. */
	get previews(): PreviewRow[] {
		const out = new Map<string, { first: ProjectPreview; all: ProjectPreview[] }>();
		for (const preview of this.data?.previews ?? []) {
			const group = out.get(preview.containerId);
			if (group) group.all.push(preview);
			else out.set(preview.containerId, { first: preview, all: [preview] });
		}
		return [...out.values()].map(({ first, all }) => {
			const names = all.map((p) => p.name);
			const worst = [...all].sort((a, b) => RANK.indexOf(a.instance.state) - RANK.indexOf(b.instance.state))[0]!;
			const withAddress = all.find((p) => p.instance.urls.length) ?? first;
			return {
				containerId: first.containerId,
				slug: first.slug,
				title: first.title,
				summary: names.length === 1 ? `Its branch, ${names[0]} only` : `Its branch, ${names.slice(0, -1).join(", ")} and ${names.at(-1)}`,
				urls: linked(withAddress.instance.urls),
				state: worst.instance.state,
				error: worst.instance.error,
			};
		});
	}

	get blocked(): string | null {
		return this.data?.blocked ?? null;
	}

	/** The runner the apps run on right now. */
	get hostedOn(): { id: string; name: string } | null {
		return this.settings?.hostedOn ?? (this.data?.runsOn ? { id: this.data.runsOn.id, name: this.data.runsOn.name } : null);
	}

	get domains(): WorkspaceAppsDomain[] {
		return this.settings?.domains ?? [];
	}

	/** The domain in use belongs to another runner than the one hosting: that runner passes every request on. */
	get proxied(): WorkspaceAppsDomain | null {
		const chosen = this.domains.find((option) => option.domain === this.settings?.domain);
		return chosen?.proxiedBy ? chosen : null;
	}

	// ── Settings ──────────────────────────────────────────────────────
	async #put(what: NonNullable<AppsPage["saving"]>, patch: Parameters<typeof appsApi.putSettings>[1]): Promise<void> {
		if (this.saving) return;
		this.saving = what;
		try {
			this.settings = await appsApi.putSettings(this.#ws, patch);
			this.refresh();
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.saving = null;
		}
	}

	setRunner(runnerId: string | null): Promise<void> {
		return this.#put("runner", { runnerId });
	}

	async setDomain(domain: string): Promise<void> {
		if (domain === this.settings?.domain) return;
		await this.#put("domain", { domain });
		if (this.settings?.domain === domain && this.apps.some((app) => app.instance && app.instance.state !== "stopped")) this.session.toast("Running apps move to the new domain when they restart");
	}

	setPreviewVisibility(value: "team" | "public"): Promise<void> {
		return this.#put("visibility", { previewVisibility: value });
	}

	// ── Lifecycle ─────────────────────────────────────────────────────
	async #act(ref: AppRef, kind: AppRowAction, keepData?: boolean, renameHost?: boolean): Promise<boolean> {
		const key = appKey(ref);
		if (this.busy.get(key)) return false;
		this.busy.set(key, kind);
		try {
			this.data = (await appsApi.workspaceAction(this.#ws, ref.repo, ref.name, kind, keepData, renameHost)) as WorkspaceApps;
			return true;
		} catch (err) {
			this.session.toast(errorText(err), "error");
			this.refresh();
			return false;
		} finally {
			this.busy.delete(key);
		}
	}

	startApp = (ref: AppRef) => this.#act(ref, "start");
	stopApp = (ref: AppRef) => this.#act(ref, "stop");
	restartApp = (ref: AppRef) => this.#act(ref, "restart");
	/** Restarts under the address the naming rules make (the one it kept spells a domain): the old address stops working. */
	renameApp = (ref: AppRef) => this.#act(ref, "restart", undefined, true);
	/** New random addresses for the app's `link` ports; the old ones stop answering. */
	rotateLink = (ref: AppRef) => this.#act(ref, "rotate-link");

	askReset(ref: AppRef): void {
		this.keepData = true;
		this.resetting = ref;
	}

	async confirmReset(): Promise<void> {
		const ref = this.resetting;
		if (!ref) return;
		if (await this.#act(ref, "reset", this.keepData)) this.resetting = null;
	}

	// ── Configs ───────────────────────────────────────────────────────
	add(repo?: string): void {
		const repos = this.repos.map((r) => r.slug);
		this.editor = new ConfigEditor({ layer: "workspace", repo: repo ?? repos[0] ?? "", name: "", spec: null, repos, note: "Saved for this workspace and every project in it.", save: (r, name, spec) => this.#save(r, name, spec) });
	}

	/** An app's settings on its Environment section, from its group in the Environment list. */
	openEnv(repo: string, name: string): void {
		const app = this.apps.find((entry) => entry.repo === repo && entry.name === name);
		if (app) this.edit(app, "env");
	}

	/** `focus`: open on the Environment section (from a row's "N need a value"). */
	edit(app: ResolvedApp, focus?: "env"): void {
		const ws = this.#ws;
		const env = new AppEnvState(
			{ load: () => appsApi.workspaceAppEnv(ws, app.repo, app.name), set: (name, value, secret) => appsApi.setWorkspaceAppEnv(ws, app.repo, app.name, name, value, secret), remove: (name) => appsApi.removeWorkspaceAppEnv(ws, app.repo, app.name, name) },
			"workspace",
			this.apps.filter((other) => other.repo === app.repo && other.name !== app.name && other.spec.kind !== "database").map((other) => other.name),
			() => void Promise.all([this.load(), this.env.load()]),
		);
		this.editor = new ConfigEditor({
			env,
			focus,
			layer: "workspace",
			repo: app.repo,
			name: app.name,
			spec: app.spec,
			note: app.source === "org" ? "Saved as this workspace's own copy; the org default stays as it is." : "Saved for this workspace and every project in it. A running app takes it at its next restart.",
			save: (r, name, spec) => this.#save(r, name, spec),
		});
	}

	async #save(repo: string, name: string, spec: Parameters<typeof appsApi.putWorkspaceConfig>[3]): Promise<void> {
		await appsApi.putWorkspaceConfig(this.#ws, repo, name, spec);
		this.editor = null;
		this.session.toast(`Saved ${name}`);
		await this.load();
	}

	/** Takes an app out of the workspace: its own config goes; an org default is hidden here. Its instance is reset first. */
	async confirmRemove(): Promise<void> {
		const app = this.removing;
		if (!app) return;
		const key = appKey(app);
		this.busy.set(key, "reset");
		try {
			if (app.instance) await appsApi.workspaceAction(this.#ws, app.repo, app.name, "reset", false);
			if (app.source === "org") await appsApi.putWorkspaceConfig(this.#ws, app.repo, app.name, { ...app.spec, disabled: true });
			else await appsApi.deleteWorkspaceConfig(this.#ws, app.repo, app.name);
			this.removing = null;
			await this.load();
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.busy.delete(key);
		}
	}

	/** Shows an org default again that this workspace had hidden. */
	async unhide(hidden: AppRef): Promise<void> {
		try {
			await appsApi.deleteWorkspaceConfig(this.#ws, hidden.repo, hidden.name);
			await this.load();
		} catch (err) {
			this.session.toast(errorText(err), "error");
		}
	}

	async saveAsDefault(repo: string): Promise<void> {
		this.savingDefault = repo;
		try {
			const { configs } = await appsApi.saveAsDefault(this.#ws, repo);
			this.session.toast(`Saved ${configs.length === 1 ? "1 app" : `${configs.length} apps`} as the org default for ${repo}`);
		} catch (err) {
			this.session.toast((err as { status?: number }).status === 403 ? "Only org admins can save org defaults." : errorText(err), "error");
		} finally {
			this.savingDefault = null;
		}
	}

	/** Asks the agent, in a project of its own, to propose the apps, as cards. */
	async setUpWithAgent(): Promise<void> {
		if (this.asking) return;
		this.asking = true;
		try {
			if (await askToSetUpApps(this.session)) this.session.toast("Asked the agent to propose apps, in a project of its own");
		} finally {
			this.asking = false;
		}
	}

	// ── Terminal ──────────────────────────────────────────────────────
	openTerminal(ref: AppRef): void {
		this.terminalOf = ref;
	}

	closeTerminal(): void {
		this.terminalOf = null;
	}

	/** The id of the shell in this app's container, opened (or the one already open). */
	async terminalId(ref: AppRef): Promise<string> {
		return (await appsApi.workspaceTerminal(this.#ws, ref.repo, ref.name)).id;
	}

	// ── Logs ──────────────────────────────────────────────────────────
	openLogs(ref: AppRef): void {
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

	async #readLogs(ref: AppRef): Promise<void> {
		try {
			const since = this.logLines.at(-1)?.seq ?? 0;
			const { lines } = await appsApi.workspaceLogs(this.#ws, ref.repo, ref.name, since);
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
