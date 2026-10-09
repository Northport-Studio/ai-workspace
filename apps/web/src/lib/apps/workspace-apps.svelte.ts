/**
 * The Apps tab of the workspace settings: which runner the workspace's apps
 * run on (one with hosting on), the workspace layer of app configs per repository (with the org
 * defaults it inherits, which it can hide), workspace env, and "Save as org
 * default".
 */
import type { AppConfig } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/state/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { appsApi, type WorkspaceAppsSettingsDto } from "./client.ts";
import { ConfigEditor } from "./config-editor.svelte.ts";
import { EnvLayer } from "./env.svelte.ts";
import { closeSettings } from "#lib/settings/tabs.ts";
import { askToSetUpApps } from "./setup.ts";

export interface RepoApps {
	repo: string;
	/** This workspace's own configs (a disabled one hides an org default). */
	configs: AppConfig[];
	/** Org defaults not replaced or hidden here. */
	inherited: AppConfig[];
}

export class WorkspaceAppsState {
	settings = $state.raw<WorkspaceAppsSettingsDto | null>(null);
	repos = $state.raw<string[]>([]);
	configs = $state.raw<AppConfig[]>([]);
	orgDefaults = $state.raw<AppConfig[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** What is in flight: "runner", a repository (save as default) or a config id. */
	busy = $state<string | null>(null);
	/** Per repository: what "Save as org default" answered. */
	notices = $state.raw<Record<string, { tone: "info" | "red"; text: string }>>({});
	editor = $state.raw<ConfigEditor | null>(null);
	/** "Set up with the agent" is on its way to the workspace chat. */
	asking = $state(false);
	readonly env: EnvLayer;

	constructor(private readonly session: WorkspaceSession) {
		this.env = new EnvLayer({ load: () => appsApi.workspaceEnv(this.#ws), save: (entries) => appsApi.putWorkspaceEnv(this.#ws, entries) });
	}

	get #ws(): string {
		return this.session.workspace?.id ?? "";
	}

	get canEdit(): boolean {
		return this.session.workspace?.role !== "viewer";
	}

	get byRepo(): RepoApps[] {
		return this.repos.map((repo) => {
			const configs = this.configs.filter((config) => config.repo === repo);
			const own = new Set(configs.map((config) => config.name));
			return { repo, configs, inherited: this.orgDefaults.filter((config) => config.repo === repo && !own.has(config.name)) };
		});
	}

	async load(): Promise<void> {
		const ws = this.#ws;
		if (!ws) return;
		this.error = null;
		const org = this.session.workspace?.orgId;
		const [settings, configs, repos] = await Promise.allSettled([appsApi.settings(ws), appsApi.workspaceConfigs(ws), unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws } } }))]);
		if (settings.status === "fulfilled") this.settings = settings.value;
		if (configs.status === "fulfilled") this.configs = configs.value.configs;
		if (repos.status === "fulfilled") this.repos = repos.value.repos.map((mounted) => mounted.repo.slug);
		const failed = [settings, configs, repos].find((result) => result.status === "rejected");
		if (failed) this.error = errorText((failed as PromiseRejectedResult).reason);
		// The org defaults are read per repository; one that cannot be read just shows nothing inherited.
		if (org) {
			const defaults = await Promise.allSettled(this.repos.map((repo) => appsApi.orgConfigs(org, repo)));
			this.orgDefaults = defaults.flatMap((result) => (result.status === "fulfilled" ? result.value.configs : []));
		}
		this.loaded = true;
		this.env.ensure();
	}

	/** Closes the settings and asks the agent in this person's workspace chat to propose the apps, as cards. */
	async setUpWithAgent(): Promise<void> {
		if (this.asking) return;
		this.asking = true;
		try {
			await closeSettings();
			if (await askToSetUpApps(this.session)) this.session.toast("Asked the agent in the workspace chat to propose apps");
		} finally {
			this.asking = false;
		}
	}

	async setRunner(runnerId: string | null): Promise<void> {
		this.busy = "runner";
		try {
			this.settings = await appsApi.putSettings(this.#ws, runnerId);
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	edit(config: AppConfig): void {
		this.editor = new ConfigEditor({
			layer: "workspace",
			repo: config.repo,
			name: config.name,
			spec: config.spec,
			note: config.layer === "org" ? "Saved as this workspace's own copy; the org default stays as it is." : "Saved for every project in this workspace.",
			save: (repo, name, spec) => this.#save(repo, name, spec),
		});
	}

	add(repo: string): void {
		this.editor = new ConfigEditor({ layer: "workspace", repo, name: "", spec: null, repos: this.repos, note: "Saved for every project in this workspace.", save: (repo, name, spec) => this.#save(repo, name, spec) });
	}

	async #save(repo: string, name: string, spec: Parameters<typeof appsApi.putWorkspaceConfig>[3]): Promise<void> {
		await appsApi.putWorkspaceConfig(this.#ws, repo, name, spec);
		this.editor = null;
		this.session.toast(`Saved ${name}`);
		await this.load();
	}

	async remove(config: AppConfig): Promise<void> {
		this.busy = config.id;
		try {
			await appsApi.deleteWorkspaceConfig(this.#ws, config.repo, config.name);
			await this.load();
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	/** Hides an org default in this workspace (a disabled copy), or shows it again. */
	async setHidden(config: AppConfig, hidden: boolean): Promise<void> {
		this.busy = config.id;
		try {
			if (!hidden && config.layer === "workspace") await appsApi.deleteWorkspaceConfig(this.#ws, config.repo, config.name);
			else await appsApi.putWorkspaceConfig(this.#ws, config.repo, config.name, { ...config.spec, disabled: true });
			await this.load();
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	async saveAsDefault(repo: string): Promise<void> {
		this.busy = repo;
		try {
			const { configs } = await appsApi.saveAsDefault(this.#ws, repo);
			this.notices = { ...this.notices, [repo]: { tone: "info", text: `Saved ${configs.length} app(s) as the org default for ${repo}. New workspaces that add it start with them.` } };
			await this.load();
		} catch (err) {
			const status = (err as { status?: number }).status;
			this.notices = { ...this.notices, [repo]: { tone: "red", text: status === 403 ? "Only org admins can save org defaults." : errorText(err) } };
		} finally {
			this.busy = null;
		}
	}
}
