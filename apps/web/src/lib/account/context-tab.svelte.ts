import { contextDefaults, type ProjectDefault, type WorkspaceDefault } from "#lib/format/default-context.ts";
import { preferences } from "#lib/state/preferences.svelte.ts";

/** Account → Context: what the agent reads by default, kept on the account. */
export class ContextTabView {
	chosen = $derived(contextDefaults(preferences.value));

	load = () => void preferences.load();
	setWorkspace = (workspace: WorkspaceDefault) => preferences.update({ context: { workspace } });
	setProject = (project: ProjectDefault) => preferences.update({ context: { project } });
}
