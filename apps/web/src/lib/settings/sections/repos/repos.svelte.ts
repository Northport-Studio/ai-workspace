/**
 * Org → Repos (O17–O18): every repository connected to the org, forks and where their pull requests open,
 * the default apps a project starts with for each, and adding one.
 */
import { untrack } from "svelte";
import { page } from "$app/state";
import { OrgAppsState } from "#lib/apps/org-apps.svelte.ts";
import { GithubState } from "#lib/state/github.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { type Repo, ReposState } from "#lib/state/repos.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import type { SectionContext } from "../../registry.ts";

export type { Repo };

export class ReposSystem {
	readonly github: GithubState;
	readonly repos: ReposState;
	readonly orgApps: OrgAppsState;
	disconnecting = $state<Repo | null>(null);
	query = $state("");

	constructor(readonly orgState: OrgState) {
		const orgId = () => orgState.org?.id;
		this.github = new GithubState(orgId);
		this.repos = new ReposState(orgId);
		this.orgApps = new OrgAppsState(orgId);
	}

	get isAdmin(): boolean {
		return this.orgState.isAdmin;
	}

	get canWrite(): boolean {
		return !!this.orgState.org && this.orgState.org.role !== "viewer" && this.orgState.org.role !== "guest";
	}

	get shown(): Repo[] {
		const q = this.query.trim().toLowerCase();
		return q ? this.repos.repos.filter((r) => r.fullName.toLowerCase().includes(q)) : this.repos.repos;
	}

	/** Loads the lists, then follows them: default apps once repositories are known, what can be added once GitHub is. */
	mount = () => {
		void this.github.load();
		void this.repos.load();
		const stop = $effect.root(() => {
			$effect(() => {
				const slugs = this.repos.loaded ? this.repos.repos.map((r) => r.slug) : [];
				if (slugs.length) untrack(() => void this.orgApps.load(slugs));
			});
			$effect(() => {
				const me = this.github.me;
				if (!me) return;
				untrack(() => (me.connected && me.usable !== false ? void this.repos.loadAvailable() : this.repos.markUnconnected()));
			});
		});
		return () => {
			stop();
			this.repos.dispose();
		};
	};

	reconnect = async () => {
		if (!(await this.github.connect(`${page.url.pathname}${page.url.search}`))) toasts.show(this.github.error ?? "Could not reach GitHub", "error");
	};

	setPullsTo = async (repo: Repo, parent: boolean) => {
		if (await this.repos.setPullsTo(repo.id, parent)) toasts.show(parent ? `Pull requests from ${repo.fullName} now open on ${repo.parent}` : `Pull requests from ${repo.fullName} now stay on it`);
		else toasts.show(this.repos.error ?? "Could not change where pull requests open", "error");
	};

	confirmDisconnect = async () => {
		const repo = this.disconnecting;
		if (!repo) return;
		const ok = await this.repos.disconnect(repo.id);
		this.disconnecting = null;
		// Most often it fails because a project still mounts it; the API says so in plain words.
		if (ok) toasts.show(`Disconnected ${repo.fullName}`);
		else toasts.show(this.repos.error ?? "Could not disconnect the repository", "error");
	};
}

export const create = (ctx: SectionContext) => new ReposSystem(ctx.orgState);
