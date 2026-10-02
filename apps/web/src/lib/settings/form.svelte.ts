import type { CatalogAgent } from "#lib/state/agent-accounts.svelte.ts";
import { effortOptions, loadAgentCatalog, modelOptions, modelValue, pickModel, type AgentDefaults } from "#lib/state/agent-defaults.ts";
import { errorText } from "#lib/state/nav.ts";
import type { WorkspaceDto, WorkspacePatch, WorkspaceSession } from "#lib/state/workspace.svelte.ts";

/**
 * What the General and Runner tabs edit before "Save": the name, the default model, and the two switches.
 * One draft for the dialog, so a change made on one tab is still there after looking at another.
 */
export class SettingsForm {
	name = $state("");
	deleteWorktrees = $state(false);
	useGpu = $state(false);
	/** The agent that project agents and chats start with when a person has not picked one. */
	agentDefaults = $state.raw<AgentDefaults>({ defaultAgent: null, defaultModel: null, defaultEffort: null });
	catalog = $state.raw<CatalogAgent[]>([]);
	saving = $state(false);
	error = $state<string | null>(null);
	/** "Archive" was pressed: the confirm is open. */
	confirmingArchive = $state(false);
	archiving = $state(false);

	constructor(private readonly session: WorkspaceSession) {
		const workspace = session.workspace!;
		this.name = workspace.name;
		this.deleteWorktrees = workspace.deleteWorktreesWhenDone;
		this.useGpu = workspace.useGpu;
		this.agentDefaults = { defaultAgent: workspace.defaultAgent, defaultModel: workspace.defaultModel, defaultEffort: workspace.defaultEffort };
		void loadAgentCatalog().then(
			(agents) => (this.catalog = agents),
			() => {},
		);
	}

	get modelChoices() {
		return modelOptions(this.catalog, "No default · each person picks", this.agentDefaults);
	}

	get effortChoices() {
		return effortOptions(this.catalog, this.agentDefaults.defaultAgent);
	}

	get modelValue(): string {
		return modelValue(this.agentDefaults);
	}

	pickModel(value: string): void {
		this.agentDefaults = pickModel(this.catalog, value, this.agentDefaults.defaultEffort);
	}

	pickEffort(value: string): void {
		this.agentDefaults = { ...this.agentDefaults, defaultEffort: value || null };
	}

	/** What differs from the workspace as it is. */
	get patch(): WorkspacePatch {
		const workspace = this.session.workspace;
		const patch: WorkspacePatch = {};
		if (!workspace) return patch;
		const trimmed = this.name.trim();
		if (trimmed && trimmed !== workspace.name) patch.name = trimmed;
		if (this.deleteWorktrees !== workspace.deleteWorktreesWhenDone) patch.deleteWorktreesWhenDone = this.deleteWorktrees;
		if (this.useGpu !== workspace.useGpu) patch.useGpu = this.useGpu;
		const defaults = this.agentDefaults;
		if (defaults.defaultAgent !== workspace.defaultAgent || defaults.defaultModel !== workspace.defaultModel || defaults.defaultEffort !== workspace.defaultEffort) Object.assign(patch, defaults);
		return patch;
	}

	get dirty(): boolean {
		return this.session.isOwner && Object.keys(this.patch).length > 0;
	}

	/** Saves what changed. Resolves to the workspace as it is afterwards, or null with `error` set. */
	async save(): Promise<WorkspaceDto | null> {
		const patch = this.patch;
		this.saving = true;
		this.error = null;
		try {
			return await this.session.update(patch);
		} catch (err) {
			this.error = errorText(err);
			return null;
		} finally {
			this.saving = false;
		}
	}

	/** Archives the workspace. True when it went through; otherwise `error` says why. */
	async archive(): Promise<boolean> {
		this.archiving = true;
		try {
			await this.session.archive();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.archiving = false;
			this.confirmingArchive = false;
		}
	}
}
