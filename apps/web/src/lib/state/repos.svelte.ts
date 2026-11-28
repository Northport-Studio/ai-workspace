import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import type { components } from "@yard/shared/client";
import { errorText } from "#lib/format/nav.ts";

export type Repo = components["schemas"]["Repo"];
export type GithubRepo = components["schemas"]["GithubRepo"];

const SEARCH_DELAY_MS = 250;

/**
 * The repositories connected to an organization, and the ones the caller
 * could connect from GitHub. Methods report success as a boolean and leave
 * the reason in `error`.
 */
export class ReposState {
	repos = $state<Repo[]>([]);
	available = $state<GithubRepo[]>([]);
	query = $state("");
	/** The caller has not connected GitHub, so there is nothing to list. */
	needsGithub = $state(false);
	loading = $state(false);
	/** True once the first `load()` has finished. */
	loaded = $state(false);
	/** True once it is known what the caller can connect (or that they have to connect GitHub first). */
	availableLoaded = $state(false);
	/** The available list is being refreshed for a new query. */
	searching = $state(false);
	/** What is in flight: a repo id (disconnect), a full name (connect) or `"create"`. */
	busy = $state<string | null>(null);
	error = $state<string | null>(null);
	/** Why the available list could not be read (GitHub down, expired token). */
	availableError = $state<string | null>(null);

	#timer: ReturnType<typeof setTimeout> | null = null;
	#searchSeq = 0;

	constructor(private readonly orgId: () => string | undefined) {}

	/**
	 * The organization's connected repositories. What the caller could add is
	 * read separately (`loadAvailable`), because it needs their GitHub
	 * connection: asking without one is a 412 the page can avoid.
	 */
	async load(): Promise<boolean> {
		const org = this.orgId();
		if (!org) return false;
		this.loading = true;
		this.error = null;
		try {
			this.repos = (await unwrap(api.GET("/v1/orgs/{org}/repos", { params: { path: { org } } }))).repos;
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.loading = false;
			this.loaded = true;
		}
	}

	/** Filters the available list. The request waits 250 ms for typing to settle. */
	search(q: string): void {
		this.query = q;
		if (this.needsGithub) return;
		if (this.#timer) clearTimeout(this.#timer);
		this.searching = true;
		this.#timer = setTimeout(() => {
			this.#timer = null;
			void this.loadAvailable();
		}, SEARCH_DELAY_MS);
	}

	/** The caller has no GitHub connection: there is nothing to ask GitHub for. */
	markUnconnected(): void {
		this.#searchSeq++;
		this.available = [];
		this.needsGithub = true;
		this.availableError = null;
		this.searching = false;
		this.availableLoaded = true;
	}

	/** Reads what the caller can connect. Never throws: the outcome lands in `needsGithub` / `availableError`. */
	async loadAvailable(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		const seq = ++this.#searchSeq;
		const q = this.query.trim();
		this.searching = true;
		try {
			const { repos } = await unwrap(api.GET("/v1/orgs/{org}/github/repos", { params: { path: { org }, query: q ? { q } : {} } }));
			if (seq !== this.#searchSeq) return;
			this.available = repos;
			this.needsGithub = false;
			this.availableError = null;
		} catch (err) {
			if (seq !== this.#searchSeq) return;
			this.available = [];
			if (err instanceof ApiRequestError && err.code === "github_not_connected") {
				this.needsGithub = true;
				this.availableError = null;
			} else {
				this.availableError = errorText(err);
			}
		} finally {
			if (seq === this.#searchSeq) {
				this.searching = false;
				this.availableLoaded = true;
			}
		}
	}

	connect(fullName: string): Promise<boolean> {
		return this.#run(fullName, async (org) => {
			const repo = await unwrap(api.POST("/v1/orgs/{org}/repos", { params: { path: { org } }, body: { fullName } }));
			this.#add(repo);
		});
	}

	/** Creates the repository on GitHub and connects it. */
	create(name: string, isPrivate: boolean): Promise<boolean> {
		return this.#run("create", async (org) => {
			const repo = await unwrap(api.POST("/v1/orgs/{org}/repos/new", { params: { path: { org } }, body: { name: name.trim(), private: isPrivate } }));
			this.#add(repo);
			void this.loadAvailable();
		});
	}

	disconnect(id: string): Promise<boolean> {
		return this.#run(id, async (org) => {
			await unwrap(api.DELETE("/v1/orgs/{org}/repos/{id}", { params: { path: { org, id } } }));
			const gone = this.repos.find((r) => r.id === id);
			this.repos = this.repos.filter((r) => r.id !== id);
			if (gone) this.available = this.available.map((r) => (r.fullName === gone.fullName ? { ...r, connected: false } : r));
		});
	}

	/** A fork's pull requests open on the repository it was forked from (`parent`), or on the fork itself. */
	setPullsTo(id: string, parent: boolean): Promise<boolean> {
		return this.#run(id, async (org) => {
			const repo = await unwrap(api.PUT("/v1/orgs/{org}/repos/{id}/pulls-to", { params: { path: { org, id } }, body: { parent } }));
			this.repos = this.repos.map((r) => (r.id === id ? repo : r));
		});
	}

	/** Stops a pending search request (the page is going away). */
	dispose(): void {
		if (this.#timer) clearTimeout(this.#timer);
		this.#timer = null;
		this.#searchSeq++;
	}

	#add(repo: Repo): void {
		this.repos = [...this.repos.filter((r) => r.id !== repo.id), repo].sort((a, b) => a.fullName.localeCompare(b.fullName));
		this.available = this.available.map((r) => (r.fullName === repo.fullName ? { ...r, connected: true } : r));
	}

	async #run(what: string, work: (orgId: string) => Promise<void>): Promise<boolean> {
		const org = this.orgId();
		if (!org || this.busy) return false;
		this.busy = what;
		this.error = null;
		try {
			await work(org);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}
