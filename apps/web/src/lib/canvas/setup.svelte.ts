import type { SetupOption } from "@horus/shared/ui";
import type { CanvasState, ContextSource } from "./canvas.svelte.ts";
import type { RepoOption } from "./host.ts";

/** What one setup block is showing: the repositories or contexts on offer, and the "create new" field. */
export class SetupState {
	loading = $state(true);
	/** Mounting or creating a repository takes a moment. */
	busy = $state(false);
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
		} catch {
			// Nothing on offer; creating a new one still works.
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
		this.busy = true;
		await this.canvas.setRepo(this.blockId, option);
		this.busy = false;
	}

	async create(): Promise<void> {
		if (this.busy) return;
		if (this.kind === "context") return this.canvas.createContext(this.blockId, this.newValue);
		if (!this.canvas.host.createRepo) return this.canvas.host.toast("Creating a repository is not available here yet.");
		if (!this.newValue.trim()) return;
		this.busy = true;
		await this.canvas.createRepo(this.blockId, this.newValue);
		this.busy = false;
	}

	cancel(): void {
		this.canvas.cancelSetup(this.blockId);
	}
}
