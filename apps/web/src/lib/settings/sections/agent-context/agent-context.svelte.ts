/** You → Agent context (O10): what the agent reads when a message is sent with nothing selected. Kept on the account. */
import type { RadioOption } from "@yard/shared/ui";
import { contextDefaults, PROJECT_CHOICES, WORKSPACE_CHOICES, type ProjectDefault, type WorkspaceDefault } from "#lib/format/default-context.ts";
import { preferences } from "#lib/state/preferences.svelte.ts";

export const WORKSPACE_OPTIONS: RadioOption[] = WORKSPACE_CHOICES.map((c) => ({ value: c.value, label: c.label, sub: c.description }));
export const PROJECT_OPTIONS: RadioOption[] = PROJECT_CHOICES.map((c) => ({ value: c.value, label: c.label, sub: c.description }));

export class AgentContextSystem {
	readonly chosen = $derived(contextDefaults(preferences.value));

	mount = () => {
		void preferences.load();
	};

	setWorkspace = (value: string) => preferences.update({ context: { workspace: value as WorkspaceDefault } });
	setProject = (value: string) => preferences.update({ context: { project: value as ProjectDefault } });
}

export const create = () => new AgentContextSystem();
