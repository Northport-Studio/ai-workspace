import type { SetupOption } from "@yard/shared/ui";
import type { CanvasState } from "./canvas.svelte.ts";
import type { RepoOption } from "./host.ts";

/** What one repository placeholder (older canvases hold them) is showing: the repositories on offer, and the "create new" field. */
export class SetupState {
	loading = $state(true);
	/** The repository is being handed to the runner: a moment, not the whole clone. */
	busy = $state(false);
	/** Why the last pick or create did not go through. It stays on the block until the next try. */
	error = $state<string | null>(null);
	newValue = $state("");
	#repos = $state.raw<RepoOption[]>([]);

	constructor(
		private readonly canvas: CanvasState,
		private readonly blockId: string,
	) {}

	get options(): SetupOption[] {
		return this.#repos;
	}

	async load(): Promise<void> {
		this.loading = true;
		try {
			this.#repos = await this.canvas.host.loadRepos();
		} catch (err) {
			// Nothing on offer; creating a new one still works.
			this.error = `The repositories could not be listed. ${err instanceof Error ? err.message : ""}`.trim();
		} finally {
			this.loading = false;
		}
	}

	async pick(id: string): Promise<void> {
		if (this.busy) return;
		const option = this.#repos.find((r) => r.id === id);
		if (!option) return;
		await this.#mount(() => this.canvas.setRepo(this.blockId, option));
	}

	async create(): Promise<void> {
		if (this.busy) return;
		await this.#mount(() => this.canvas.createRepo(this.blockId, this.newValue));
	}

	/** On success the block is the repo block by the time this returns, and this state is gone with the placeholder. */
	async #mount(run: () => Promise<string | null>): Promise<void> {
		this.busy = true;
		this.error = null;
		try {
			this.error = await run();
		} finally {
			this.busy = false;
		}
	}

	cancel(): void {
		this.canvas.cancelSetup(this.blockId);
	}
}
