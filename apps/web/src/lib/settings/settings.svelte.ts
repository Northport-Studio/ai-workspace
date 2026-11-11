import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { SettingsForm } from "./form.svelte.ts";
import { ProcessesState } from "./processes.svelte.ts";
import { ProjectsSettings } from "./projects.svelte.ts";
import { ResourcesState } from "./resources.svelte.ts";
import { RunnerSettings } from "./runner.svelte.ts";
import { RunnerQueueState } from "#lib/runners/load.svelte.ts";
import { ActionsSettingsState } from "./actions.svelte.ts";

/** Everything the settings dialog of one workspace holds while it is open: one model per tab, kept while another tab shows. */
export class WorkspaceSettings {
	readonly form: SettingsForm;
	readonly runner: RunnerSettings;
	readonly resources: ResourcesState;
	readonly processes: ProcessesState;
	readonly projects: ProjectsSettings;
	readonly actions: ActionsSettingsState;
	/** This workspace's agent turns on its runner: running, waiting, held for AI usage, failed. */
	readonly queue: RunnerQueueState | null;

	constructor(readonly session: WorkspaceSession) {
		this.form = new SettingsForm(session);
		this.runner = new RunnerSettings(session);
		this.resources = new ResourcesState(session, this.runner);
		this.processes = new ProcessesState(session);
		this.projects = new ProjectsSettings(session, this.resources);
		this.actions = new ActionsSettingsState(session, this.runner);
		const ws = session.workspace?.id;
		this.queue = ws ? new RunnerQueueState({ kind: "workspace", ws }) : null;
	}
}
