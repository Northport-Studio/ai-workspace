/**
 * An item's own repositories: which of the project's repositories its box checks out as worktrees when work
 * starts (`item.repoIds`, `PATCH /items/{id}`), or a new repository made on GitHub, mounted in the project and
 * picked at once. Once the box is made (`containerId`) the choice is fixed: the API answers 409 `item_started`.
 */
import type { Item } from "@yard/shared/contract";

/** A repository the project has mounted: one the item can pick. */
export interface RepoChoice {
	id: string;
	fullName: string;
	slug: string;
}

/** What it reads and calls: the API in the app (`items-api.ts`), fakes in tests. */
export interface ItemReposDeps {
	/** The repositories mounted in the project. */
	mounted(project: string): Promise<RepoChoice[]>;
	/** Makes a repository on GitHub, connects it to the org and mounts it in the project. */
	create(org: string, project: string, name: string): Promise<RepoChoice>;
	/** Saves the item's choice; answers the item. */
	save(itemId: string, repoIds: string[]): Promise<Item>;
	toast?: (text: string, tone?: "default" | "error") => void;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));

export class ItemRepos {
	choices = $state.raw<RepoChoice[]>([]);
	loaded = $state(false);
	busy = $state<"save" | "create" | null>(null);
	error = $state<string | null>(null);

	constructor(
		readonly deps: ItemReposDeps,
		/** The item as the page has it now. */
		readonly item: () => Item | null,
		/** The saved item, for the page to take. */
		readonly onsaved: (item: Item) => void = () => {},
	) {}

	/** The ids picked, in the order picked. */
	get picked(): string[] {
		return this.item()?.repoIds ?? [];
	}
	/** The box is made: the repositories it has are the ones it keeps. */
	get fixed(): boolean {
		return !!this.item()?.containerId;
	}
	/** The picked ones by name (an id the project no longer mounts shows as itself). */
	get pickedNames(): string[] {
		return this.picked.map((id) => this.choices.find((c) => c.id === id)?.fullName ?? id);
	}
	get label(): string {
		return this.picked.length === 0 ? "No repository" : this.picked.length === 1 ? this.pickedNames[0]! : `${this.picked.length} repositories`;
	}

	async load(): Promise<void> {
		const item = this.item();
		if (!item) return;
		try {
			this.choices = await this.deps.mounted(item.projectId);
			this.error = null;
		} catch (err) {
			this.error = message(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Picks a repository, or puts it back. */
	async toggle(repoId: string): Promise<boolean> {
		const next = this.picked.includes(repoId) ? this.picked.filter((id) => id !== repoId) : [...this.picked, repoId];
		return this.#save(next, "save");
	}

	/** Makes a new repository, mounts it in the project and picks it. */
	async create(org: string, name: string): Promise<boolean> {
		const item = this.item();
		const trimmed = name.trim();
		if (!item || !trimmed || this.fixed || this.busy) return false;
		this.busy = "create";
		try {
			const repo = await this.deps.create(org, item.projectId, trimmed);
			if (!this.choices.some((c) => c.id === repo.id)) this.choices = [...this.choices, repo];
			this.busy = null;
			return await this.#save([...this.picked.filter((id) => id !== repo.id), repo.id], "create");
		} catch (err) {
			this.error = message(err);
			this.deps.toast?.(`Could not make the repository: ${message(err)}`, "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	async #save(repoIds: string[], busy: "save" | "create"): Promise<boolean> {
		const item = this.item();
		if (!item || this.fixed || (this.busy && this.busy !== busy)) return false;
		this.busy = busy;
		try {
			this.onsaved(await this.deps.save(item.id, repoIds));
			this.error = null;
			return true;
		} catch (err) {
			const code = (err as { code?: string } | null)?.code;
			this.error = code === "item_started" ? "Its box is made already: the repositories it has stay." : message(err);
			this.deps.toast?.(`Could not change the repositories: ${this.error}`, "error");
			return false;
		} finally {
			this.busy = null;
		}
	}
}
