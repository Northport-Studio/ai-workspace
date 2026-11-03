/**
 * Org settings → Repositories: the org default apps of each repository. A
 * workspace that adds the repository starts with them; org admins edit them.
 */
import type { AppConfig } from "@yard/shared/contract";
import { SvelteMap } from "svelte/reactivity";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { appsApi } from "./client.ts";
import { ConfigEditor } from "./config-editor.svelte.ts";

export class OrgAppsState {
	/** Per repository slug; missing until read. */
	readonly configs = new SvelteMap<string, AppConfig[]>();
	error = $state<string | null>(null);
	busy = $state<string | null>(null);
	editor = $state.raw<ConfigEditor | null>(null);

	constructor(private readonly orgId: () => string | undefined) {}

	async load(repos: string[]): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		this.error = null;
		const results = await Promise.allSettled(repos.map((repo) => appsApi.orgConfigs(org, repo)));
		results.forEach((result, i) => {
			if (result.status === "fulfilled") this.configs.set(repos[i]!, result.value.configs);
			else this.error = errorText(result.reason);
		});
	}

	edit(config: AppConfig): void {
		this.editor = new ConfigEditor({ layer: "org", repo: config.repo, name: config.name, spec: config.spec, note: "The org default: workspaces that add this repository from now on start with it. Workspaces that already have it keep their own copy.", save: (repo, name, spec) => this.#save(repo, name, spec) });
	}

	add(repo: string): void {
		this.editor = new ConfigEditor({ layer: "org", repo, name: "", spec: null, note: "The org default: workspaces that add this repository from now on start with it.", save: (repo, name, spec) => this.#save(repo, name, spec) });
	}

	async #save(repo: string, name: string, spec: Parameters<typeof appsApi.putOrgConfig>[3]): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		await appsApi.putOrgConfig(org, repo, name, spec);
		this.editor = null;
		toasts.show(`Saved ${name}`);
		await this.load([repo]);
	}

	async remove(config: AppConfig): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		this.busy = config.id;
		try {
			await appsApi.deleteOrgConfig(org, config.repo, config.name);
			await this.load([config.repo]);
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}
}
