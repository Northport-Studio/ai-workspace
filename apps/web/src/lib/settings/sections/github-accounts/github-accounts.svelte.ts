/**
 * You → GitHub accounts (O12): every GitHub account linked to this person, one of them the default.
 * Pushes no repository names an account for go out as the default; with none linked, as the org's Yard app.
 */
import type { components } from "@yard/shared/client";
import { goto } from "$app/navigation";
import { page } from "$app/state";
import { api, unwrap } from "#lib/api.ts";
import { githubResultText } from "#lib/format/github.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export type GithubConnection = components["schemas"]["GithubConnection"];
export type GithubConnectionRepo = components["schemas"]["GithubConnectionRepo"];

/** How a connection is called: its label, else its login. */
export const connectionName = (c: GithubConnection) => c.label ?? c.login;

export class GithubAccountsSystem {
	connections = $state<GithubConnection[]>([]);
	manageUrl = $state<string | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** What is running: "link", or `default|rename|unlink|repos:<id>`. */
	busy = $state<string | null>(null);

	/** The dialogs: a rename draft, the repositories an unlink stops, the repositories shown. */
	renaming = $state<{ id: string; label: string } | null>(null);
	unlinking = $state<{ connection: GithubConnection; repos: GithubConnectionRepo[] } | null>(null);
	showing = $state<{ connection: GithubConnection; repos: GithubConnectionRepo[] } | null>(null);

	get defaultConnection(): GithubConnection | null {
		return this.connections.find((c) => c.isDefault) ?? null;
	}

	/** Who pushes go out as when no repository names an account: the plan's O12 wording. */
	get pushNote(): string {
		const d = this.defaultConnection;
		return d ? `Pushes go out as ${connectionName(d)} (@${d.login}) unless a project picks another account.` : "No account linked: pushes go out as your organization's Yard app.";
	}

	mount = () => {
		void this.load();
		// GitHub sends the browser back here with `?github=connected|failed|account_taken`.
		const result = page.url.searchParams.get("github");
		if (!result) return;
		const message = githubResultText(result);
		if (message) toasts.show(message.text, message.tone);
		const url = new URL(page.url.href);
		url.searchParams.delete("github");
		void goto(`${url.pathname}${url.search}${url.hash}`, { replaceState: true });
	};

	async load() {
		try {
			const { connections, manageUrl } = await unwrap(api.GET("/v1/github/connections"));
			this.connections = connections;
			this.manageUrl = manageUrl;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Off to GitHub to link one more account; it comes back to this page. */
	link = () =>
		this.#run("link", async () => {
			const next = `${page.url.pathname}${page.url.search}`;
			const { url } = await unwrap(api.POST("/v1/github/connect-url", { body: { next, makeDefault: this.connections.length === 0 } }));
			window.location.assign(url);
		});

	makeDefault = (c: GithubConnection) =>
		this.#run(`default:${c.id}`, async () => {
			await unwrap(api.PUT("/v1/github/connections/{id}/default", { params: { path: { id: c.id } } }));
			this.connections = this.connections.map((x) => ({ ...x, isDefault: x.id === c.id })).sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
			toasts.show(`${connectionName(c)} is the default now`);
		});

	startRename = (c: GithubConnection) => {
		this.renaming = { id: c.id, label: c.label ?? "" };
	};

	saveRename = () => {
		const draft = this.renaming;
		if (!draft) return;
		return this.#run(`rename:${draft.id}`, async () => {
			const label = draft.label.trim() || null;
			const updated = await unwrap(api.PATCH("/v1/github/connections/{id}", { params: { path: { id: draft.id } }, body: { label } }));
			this.connections = this.connections.map((x) => (x.id === updated.id ? updated : x));
			this.renaming = null;
		});
	};

	showRepos = (c: GithubConnection) =>
		this.#run(`repos:${c.id}`, async () => {
			this.showing = { connection: c, repos: await this.#repos(c) };
		});

	/** First what unlinking stops, then the unlink itself (`confirmUnlink`). */
	startUnlink = (c: GithubConnection) =>
		this.#run(`repos:${c.id}`, async () => {
			this.unlinking = { connection: c, repos: await this.#repos(c) };
		});

	confirmUnlink = () => {
		const target = this.unlinking?.connection;
		if (!target) return;
		return this.#run(`unlink:${target.id}`, async () => {
			const { removed, kept } = await unwrap(api.DELETE("/v1/github/connections/{id}", { params: { path: { id: target.id } } }));
			this.unlinking = null;
			await this.load();
			const extra = removed ? `, ${removed} ${removed === 1 ? "repository" : "repositories"} removed` : kept.length ? `, ${kept.length} kept for their projects` : "";
			toasts.show(`Unlinked ${connectionName(target)}${extra}`);
		});
	};

	async #repos(c: GithubConnection): Promise<GithubConnectionRepo[]> {
		return (await unwrap(api.GET("/v1/github/connections/{id}/repos", { params: { path: { id: c.id } } }))).repos;
	}

	async #run(what: string, work: () => Promise<void>): Promise<void> {
		if (this.busy) return;
		this.busy = what;
		try {
			await work();
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}
}

export const create = () => new GithubAccountsSystem();
