import type { SetupOption } from "@yard/shared/ui";
import type { CanvasState, ContextSource } from "./canvas.svelte.ts";
import type { RepoOption } from "./host.ts";

/** What one setup block is showing: the repositories or groups on offer, and the "create new" field. */
export class SetupState {
	loading = $state(true);
	/** The repository is being handed to the runner: a moment, not the whole clone. */
	busy = $state(false);
	/** Why the last pick or create did not go through. It stays on the block until the next try. */
	error = $state<string | null>(null);
	newValue = $state("");
	#contexts = $state.raw<ContextSource[]>([]);
	#repos = $state.raw<RepoOption[]>([]);

	constructor(
		private readonly canvas: CanvasState,
		private readonly blockId: string,
		private readonly kind: "repo" | "context",
	) {}

	get options(): SetupOption[] {
		if (this.kind === "repo") return this.#repos;
		return this.#contexts.map((source) => ({
			id: `${source.workspaceName}:${source.blockId}`,
			label: source.title,
			description: `from ${source.workspaceName} · ${source.blocks.length} block${source.blocks.length === 1 ? "" : "s"}`,
		}));
	}

	async load(): Promise<void> {
		this.loading = true;
		try {
			if (this.kind === "repo") this.#repos = await this.canvas.host.loadRepos();
			else this.#contexts = await this.canvas.host.loadContexts();
		} catch (err) {
			// Nothing on offer; creating a new one still works.
			if (this.kind === "repo") this.error = `The repositories could not be listed. ${err instanceof Error ? err.message : ""}`.trim();
		} finally {
			this.loading = false;
		}
	}

	async pick(id: string): Promise<void> {
		if (this.busy) return;
		if (this.kind === "context") {
			const source = this.#contexts.find((s) => `${s.workspaceName}:${s.blockId}` === id);
			if (source) this.canvas.setContext(this.blockId, source);
			return;
		}
		const option = this.#repos.find((r) => r.id === id);
		if (!option) return;
		await this.#mount(() => this.canvas.setRepo(this.blockId, option));
	}

	async create(): Promise<void> {
		if (this.busy) return;
		if (this.kind === "context") return this.canvas.createContext(this.blockId, this.newValue);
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
