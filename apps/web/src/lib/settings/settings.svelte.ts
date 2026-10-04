import { WorkspaceAppsState } from "#lib/apps/workspace-apps.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { SettingsForm } from "./form.svelte.ts";
import { ProcessesState } from "./processes.svelte.ts";
import { ProjectsSettings } from "./projects.svelte.ts";
import { ResourcesState } from "./resources.svelte.ts";
import { RunnerSettings } from "./runner.svelte.ts";

/** Everything the settings dialog of one workspace holds while it is open: one model per tab, kept while another tab shows. */
export class WorkspaceSettings {
	readonly form: SettingsForm;
	readonly runner: RunnerSettings;
	readonly resources: ResourcesState;
	readonly processes: ProcessesState;
	readonly projects: ProjectsSettings;
	readonly apps: WorkspaceAppsState;

	constructor(readonly session: WorkspaceSession) {
		this.form = new SettingsForm(session);
		this.runner = new RunnerSettings(session);
		this.resources = new ResourcesState(session, this.runner);
		this.processes = new ProcessesState(session);
		this.projects = new ProjectsSettings(session, this.resources);
		this.apps = new WorkspaceAppsState(session);
	}
}
