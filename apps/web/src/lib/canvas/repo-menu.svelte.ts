import { REPO_PICKER_CONNECT, REPO_PICKER_CREATE, type RepoPickerItem } from "@yard/shared/ui";
import type { CanvasState } from "./canvas.svelte.ts";
import type { RepoOption } from "./host.ts";

const message = (err: unknown): string => (err instanceof Error ? err.message : "").trim();

/**
 * The repository menu of the canvas toolbar: what the organization has on
 * offer, the search, and "Create repository". Picking or creating puts the
 * repo block straight on the canvas; the runner clones while it is there.
 */
export class RepoMenuState {
	open = $state(false);
	loading = $state(false);
	query = $state("");
	/** The inline name field of "Create repository" is open. */
	creating = $state(false);
	newName = $state("");
	/** The repository being mounted. */
	busyId = $state<string | null>(null);
	createBusy = $state(false);
	error = $state<string | null>(null);
	#active = $state<string | null>(null);
	#repos = $state.raw<RepoOption[]>([]);

	constructor(private readonly canvas: CanvasState) {}

	get canCreate(): boolean {
		return !!this.canvas.host.createRepo && !this.canvas.readOnly;
	}

	/** The page can open its "Connect a repository" dialog. */
	get canConnect(): boolean {
		return !!this.canvas.host.connectRepos && !this.canvas.readOnly;
	}

	/** Repositories that match the search: every word of it somewhere in the name or the description. */
	readonly items = $derived.by((): RepoPickerItem[] => {
		const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
		return this.#repos
			.filter((repo) => {
				const text = `${repo.label} ${repo.about ?? ""}`.toLowerCase();
				return words.every((word) => text.includes(word));
			})
			.map((repo) => ({ id: repo.id, name: repo.label, private: repo.private, description: repo.about, branch: repo.branch, onCanvas: this.canvas.repoBlock(repo.id) !== null }));
	});

	/** The highlighted row: the one chosen with the keys or the pointer while it is still listed, else the first. */
	get activeId(): string | null {
		const stops = [...this.items.map((item) => item.id), ...(this.canCreate ? [REPO_PICKER_CREATE] : []), ...(this.canConnect ? [REPO_PICKER_CONNECT] : [])];
		return this.#active && stops.includes(this.#active) ? this.#active : (stops[0] ?? null);
	}

	setActive(id: string): void {
		this.#active = id;
	}

	setQuery(value: string): void {
		this.query = value;
		// A new search starts at its best match.
		this.#active = null;
		this.error = null;
	}

	toggle(): void {
		if (this.open) this.close();
		else this.show();
	}

	show(): void {
		if (this.canvas.readOnly) return;
		this.open = true;
		this.query = "";
		this.creating = false;
		this.newName = "";
		this.error = null;
		this.#active = null;
		void this.load();
	}

	/** Closing ends a canvas-menu add: the point it was for goes with it. */
	close(): void {
		this.open = false;
		this.canvas.addAt = null;
	}

	async load(): Promise<void> {
		// What was listed last time shows at once; the fresh list replaces it.
		this.loading = true;
		try {
			this.#repos = await this.canvas.host.loadRepos();
		} catch (err) {
			if (this.#repos.length === 0) this.error = `The repositories could not be listed. ${message(err)}`.trim();
		} finally {
			this.loading = false;
		}
	}

	/** Puts the picked repository on the canvas. One that is there already is shown instead. */
	async pick(id: string): Promise<void> {
		const repo = this.#repos.find((option) => option.id === id);
		if (!repo || this.busyId || this.createBusy) return;
		const existing = this.canvas.repoBlock(id);
		if (existing) {
			this.canvas.focusBlock(existing.id);
			this.close();
			return;
		}
		this.busyId = id;
		this.error = null;
		try {
			const mounted = await this.canvas.host.addRepo(id, { wait: false });
			if (this.canvas.addRepo(mounted, this.canvas.addAt ?? undefined)) this.close();
			else this.error = "The canvas is read-only right now.";
		} catch (err) {
			this.error = `${repo.label} could not be added. ${message(err)}`.trim();
		} finally {
			this.busyId = null;
		}
	}

	/** Leaves the menu for the page's connect dialog; once that closes the menu is back with what is connected now. */
	async connect(): Promise<void> {
		const open = this.canvas.host.connectRepos?.bind(this.canvas.host);
		if (!open || this.busyId || this.createBusy) return;
		// The canvas menu's point outlives the detour.
		const at = this.canvas.addAt;
		this.close();
		await open();
		this.canvas.addAt = at;
		this.show();
	}

	openCreate(): void {
		if (!this.canCreate) return;
		this.creating = true;
		this.error = null;
		// A search that found nothing is most likely the name of the repository that is missing.
		if (!this.newName && this.items.length === 0) this.newName = this.query.trim().replace(/\s+/g, "-");
	}

	closeCreate(): void {
		this.creating = false;
		this.error = null;
	}

	/** Creates the repository on GitHub and puts it on the canvas. */
	async create(): Promise<void> {
		const create = this.canvas.host.createRepo?.bind(this.canvas.host);
		const name = this.newName.trim().replace(/\s+/g, "-");
		if (!create || !name || this.createBusy || this.busyId) return;
		this.createBusy = true;
		this.error = null;
		try {
			const mounted = await create(name, { wait: false });
			if (this.canvas.addRepo(mounted, this.canvas.addAt ?? undefined)) {
				this.canvas.host.toast(`Created ${mounted.title}`);
				this.close();
			} else this.error = "The canvas is read-only right now.";
		} catch (err) {
			this.error = `${name} could not be created. ${message(err)}`.trim();
		} finally {
			this.createBusy = false;
		}
	}
}
