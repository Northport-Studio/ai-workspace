import type { Preferences } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui";

/**
 * What the agent reads when a message is sent with nothing selected (`Preferences.context`): chosen in the first
 * steps of a new account and under Account settings → Agent context. The API reads the same setting when it
 * builds the turn (`defaultContext` in `apps/api/src/lib/chat/context.ts`), so what is said here is what is sent.
 */
export type WorkspaceDefault = "workspace" | "selected";
export type ProjectDefault = "project" | "selected";

export interface ContextDefaults {
	workspace: WorkspaceDefault;
	project: ProjectDefault;
}

/** An account that never chose: nothing but the message in a workspace, everything linked in a project. */
export const CONTEXT_DEFAULTS: ContextDefaults = { workspace: "selected", project: "project" };

export const contextDefaults = (prefs: Preferences): ContextDefaults => ({ ...CONTEXT_DEFAULTS, ...prefs.context });

/**
 * What a message in a project's chat reads with nothing selected. The account's setting is for a plain chat turn; a
 * message sent while the spec is being written or carried out continues that job, which always reads everything
 * linked (`modeFor` in `apps/api/src/lib/containers.ts`). An answer to a question in a ready project is taken to
 * continue the work: the page is not told which kind of turn asked.
 */
export function projectChatReads(chosen: ProjectDefault, project: { unstarted: boolean; status: string; agentState: string } | null | undefined): ProjectDefault {
	if (!project) return chosen;
	if (project.unstarted || project.status === "creating") return "project";
	if (project.status === "ready" && project.agentState === "awaiting_input") return "project";
	return chosen;
}

interface Choice<T extends string> {
	value: T;
	label: string;
	description: string;
	icon: IconName;
}

export const WORKSPACE_CHOICES: Choice<WorkspaceDefault>[] = [
	{ value: "workspace", label: "The whole workspace", description: "Every doc, every block on its canvases and every repository connected to it.", icon: "frame" },
	{ value: "selected", label: "Only what I select", description: "Nothing but your message until you select blocks, docs or repositories.", icon: "mouse-pointer-2" },
];

export const PROJECT_CHOICES: Choice<ProjectDefault>[] = [
	{ value: "project", label: "The whole project", description: "The spec, the linked blocks and the project's files.", icon: "layers" },
	{ value: "selected", label: "Only the spec and what I select", description: "The project's spec, and nothing else until you select more.", icon: "mouse-pointer-2" },
];
