import { CrewState } from "#lib/crew/crew.svelte.ts";
import { AgentAccountsState } from "#lib/state/agent-accounts.svelte.ts";
import { ChatActionsState } from "./chat-actions.svelte.ts";
import { chatActionsHost, type PanelOrg } from "./chat-panel.ts";
import type { WorkspaceSession } from "./panel-env.ts";
import { Together } from "./together.svelte.ts";

/**
 * What every chat panel of a workspace shares: the cards under agent replies, the crew, agents working together, and
 * the person's agent accounts that the cards and each panel's model picker read. Their state is keyed by message and
 * chat, so the sidebar chat and a doc's chat showing the same chat agree. Each panel still loads and follows the
 * accounts while it is mounted, and keeps its own pick of agent and model.
 */
export interface ChatPanelStates {
	actions: ChatActionsState;
	crew: CrewState;
	together: Together;
	accounts: AgentAccountsState;
}

const made = new WeakMap<WorkspaceSession, { workspaceId: string; states: ChatPanelStates }>();

/** The chat panels' states of the session's workspace: one set per session and workspace, whichever panel draws them. */
export function chatPanelStatesOf(session: WorkspaceSession, org?: PanelOrg): ChatPanelStates {
	const workspaceId = session.workspace!.id;
	const found = made.get(session);
	if (found?.workspaceId === workspaceId) return found.states;
	const toast = (text: string, tone?: "default" | "error") => session.toast(text, tone);
	const accounts = new AgentAccountsState(workspaceId);
	const states = { actions: new ChatActionsState(chatActionsHost(session, accounts, org)), crew: new CrewState({ workspaceId, toast }), together: new Together(toast), accounts };
	made.set(session, { workspaceId, states });
	return states;
}
