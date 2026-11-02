import { api, unwrap } from "#lib/api.ts";
import type { components } from "@yard/shared/client";
import { errorText } from "#lib/format/nav.ts";

export type OrgGithub = components["schemas"]["OrgGithub"];
export type GithubInstallation = components["schemas"]["GithubInstallation"];
export type GithubIdentity = components["schemas"]["GithubIdentity"];
export type GithubDisconnectRepo = components["schemas"]["GithubDisconnectRepo"];

/** What is in flight, so the right button spins. */
export type GithubAction = "install" | "remove" | "connect" | "token" | "preview" | "disconnect";

/** `GitHub App` / `Token`: how an identity is connected. */
export function githubKindLabel(me: GithubIdentity | null): string | undefined {
	return me?.kind === "app" ? "GitHub App" : me?.kind === "pat" ? "Token" : undefined;
}

/** `?github=` results GitHub's redirects come back with, in plain words. */
export function githubResultText(result: string | null): { text: string; tone: "default" | "error" } | null {
	switch (result) {
		case "installed":
			return { text: "GitHub App installed", tone: "default" };
		case "requested":
			return { text: "Installation requested. A GitHub organization owner has to approve it, then install again.", tone: "default" };
		case "connected":
			return { text: "GitHub account connected", tone: "default" };
		case "taken":
			return { text: "That GitHub installation is already linked to another organization.", tone: "error" };
		case "account_taken":
			return { text: "That GitHub account is already linked to another Yard account.", tone: "error" };
		case "failed":
			return { text: "GitHub did not complete the connection. Try again.", tone: "error" };
		default:
			return null;
	}
}

/**
 * An organization's GitHub App installations and the caller's own GitHub
 * connection. Without an org (the account page) only the `me` half is used.
 * Methods report success as a boolean and leave the reason in `error`.
 */
export class GithubState {
	status = $state<OrgGithub | null>(null);
	me = $state<GithubIdentity | null>(null);
	loading = $state(false);
	busy = $state<GithubAction | null>(null);
	error = $state<string | null>(null);
	/** What disconnecting would take with it, once `previewDisconnect` has asked. */
	disconnectRepos = $state<GithubDisconnectRepo[] | null>(null);
	/** How the last disconnect went: repositories removed, and the ones a project kept. */
	lastDisconnect = $state<{ removed: number; kept: string[] } | null>(null);

	constructor(private readonly orgId: () => string | undefined = () => undefined) {}

	/** False when this Yard instance has no GitHub App: people connect with tokens only. Unknown counts as configured. */
	get configured(): boolean {
		return this.status?.configured ?? true;
	}

	/**
	 * Connected, but the stored token cannot be used any more (it expired, or the server's key changed since it was
	 * sealed): nothing works as this person until they connect again.
	 */
	get needsRenewal(): boolean {
		return !!this.me?.connected && this.me.usable === false;
	}

	/** Connected and the connection works. */
	get usable(): boolean {
		return !!this.me?.connected && this.me.usable !== false;
	}

	get installations(): GithubInstallation[] {
		return this.status?.installations ?? [];
	}

	/** Installations and the caller's connection, for an org. */
	async load(): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.loading = true;
		this.error = null;
		try {
			const status = await unwrap(api.GET("/v1/orgs/{org}/github", { params: { path: { org } } }));
			this.status = status;
			this.me = status.me;
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.loading = false;
		}
	}

	/** The caller's connection only. */
	async loadMe(): Promise<boolean> {
		this.loading = true;
		this.error = null;
		try {
			this.me = await unwrap(api.GET("/v1/github/me"));
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.loading = false;
		}
	}

	/** Sends the browser to GitHub to install the App. It comes back to the org's Repositories page. */
	/** Leaves the app for GitHub. `next` is the path GitHub should send the browser back to (default: the org's Repositories settings). */
	install(next?: string): Promise<boolean> {
		return this.#run("install", async () => {
			const org = this.orgId();
			if (!org) throw new Error("No organization.");
			const { url } = await unwrap(api.POST("/v1/orgs/{org}/github/install-url", { params: { path: { org }, query: next ? { next } : {} } }));
			location.href = url;
		});
	}

	removeInstallation(id: string): Promise<boolean> {
		return this.#run("remove", async () => {
			const org = this.orgId();
			if (!org) throw new Error("No organization.");
			await unwrap(api.DELETE("/v1/orgs/{org}/github/installations/{id}", { params: { path: { org, id } } }));
			if (this.status) this.status = { ...this.status, installations: this.status.installations.filter((i) => i.id !== id) };
		});
	}

	/** Sends the browser to GitHub to connect the caller's account. It comes back to `next` with `?github=connected|failed`. */
	connect(next: string): Promise<boolean> {
		return this.#run("connect", async () => {
			const { url } = await unwrap(api.POST("/v1/github/connect-url", { body: { next } }));
			location.href = url;
		});
	}

	/** Connects with a personal access token instead of the App. */
	setToken(token: string): Promise<boolean> {
		return this.#run("token", async () => {
			this.#setMe(await unwrap(api.PUT("/v1/github/pat", { body: { token: token.trim() } })));
		});
	}

	/** Repositories disconnecting would remove, for the second confirmation. */
	previewDisconnect(): Promise<boolean> {
		return this.#run("preview", async () => {
			this.disconnectRepos = (await unwrap(api.GET("/v1/github/me/disconnect-preview"))).repos;
		});
	}

	disconnect(): Promise<boolean> {
		return this.#run("disconnect", async () => {
			const { removed, kept } = await unwrap(api.DELETE("/v1/github/me"));
			this.lastDisconnect = { removed, kept };
			this.disconnectRepos = null;
			this.#setMe({ connected: false, login: null, name: null, email: null, kind: null, usable: false });
		});
	}

	#setMe(me: GithubIdentity): void {
		this.me = me;
		if (this.status) this.status = { ...this.status, me };
	}

	async #run(action: GithubAction, work: () => Promise<void>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = action;
		this.error = null;
		try {
			await work();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}
