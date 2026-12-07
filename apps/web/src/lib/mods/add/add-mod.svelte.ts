/**
 * The Add a mod page (prototype "mod-install"), the system behind `AddMod.svelte`: Add from GitHub's search, repo and
 * install (`AddFromGitHubState`), plus what the page shows beside them: the tab, the mod shown on the right, its needs
 * to untick, the `.yard/mods.lock` lines the install would write, and the mods already installed from GitHub with
 * their Update. Made by the page, so it starts empty.
 */
import type { ModSummary, RepoModDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { AddFromGitHubState, isRepo } from "../add-from-github.svelte.ts";

export type AddTab = "published" | "repo" | "folder";

/** Why a mod of the repo cannot be ticked, or null when it can. */
export function blockedBecause(m: RepoModDto): string | null {
	if (m.installed) return `installed ${m.installed}`;
	if (!m.runs) return "needs a newer Yard";
	if (m.missing.length) return `needs ${m.missing.join(", ")}`;
	if (m.problems.length) return "has problems";
	return null;
}

/** The `.yard/mods.lock` line a mod would get, aligned like the file. */
export function lockLine(repo: string, m: Pick<RepoModDto, "id" | "path" | "version">, sha: string): string {
	return `${m.id.padEnd(18)} ${repo.padEnd(28)} ${(m.path || ".").padEnd(18)} v${m.version} ${sha.slice(0, 7)}`;
}

export class AddModState extends AddFromGitHubState {
	tab = $state<AddTab>("published");
	/** The mod shown on the right: its folder (`path`). */
	shown = $state<string | null>(null);
	installed = $state.raw<ModSummary[]>([]);
	updating = $state<string | null>(null);

	/** The mod on the right: the one picked, else the first of the repo. */
	get current(): RepoModDto | null {
		const mods = this.repo?.mods ?? [];
		return mods.find((m) => m.path === this.shown) ?? mods[0] ?? null;
	}

	/** The lock lines of the ticked mods: what the install writes to `.yard/mods.lock`. */
	get lockPreview(): string[] {
		const repo = this.repo;
		if (!repo) return [];
		return repo.mods.filter((m) => this.picked.includes(m.path)).map((m) => lockLine(repo.repo, m, repo.sha));
	}

	/** GitHub's page of the mod's folder at the commit that would be installed. */
	codeUrl(m: RepoModDto): string | null {
		const repo = this.repo;
		if (!repo) return null;
		return `https://github.com/${repo.repo}/tree/${repo.sha}${m.path ? `/${m.path}` : ""}`;
	}

	/** The first search and the mods installed from GitHub. */
	override open(): () => void {
		void this.loadInstalled();
		return super.open();
	}

	setTab(tab: AddTab): void {
		this.tab = tab;
	}

	show(path: string): void {
		this.shown = path;
	}

	/** Opens the repo typed in the From a GitHub repo tab (at the ref typed, if any). */
	async openTyped(): Promise<void> {
		const name = this.query.trim();
		if (isRepo(name)) await this.inspect(name);
	}

	override async inspect(name: string): Promise<void> {
		await super.inspect(name);
		this.shown = this.repo?.mods.find((m) => this.picked.includes(m.path))?.path ?? this.repo?.mods[0]?.path ?? null;
	}

	/** A need ticked (kept) or unticked (left out of the install). */
	keepNeed(need: string, keep: boolean): void {
		this.without = keep ? this.without.filter((n) => n !== need) : [...new Set([...this.without, need])];
	}

	async loadInstalled(): Promise<void> {
		try {
			const out = await unwrap(api.GET("/v1/workspaces/{ws}/mods", { params: { path: { ws: this.workspaceId }, query: {} } }));
			this.installed = out.mods.filter((m) => m.origin);
		} catch {
			this.installed = [];
		}
	}

	/** Looks for a newer version of a mod from GitHub: it comes as a draft to review on the mod's page. */
	async update(mod: Pick<ModSummary, "id" | "name">): Promise<void> {
		this.updating = mod.id;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/update", { params: { path: { ws: this.workspaceId, mod: mod.id } } }));
			toasts.show(`${mod.name}: the newer version is a draft to review on its page.`);
		} catch (err) {
			toasts.show((err as Error).message || "Looking for an update did not work.", "error");
		} finally {
			this.updating = null;
		}
	}
}
