import { api, unwrap } from "@yard/web/lib/api.ts";
import type { WorkspaceSession } from "@yard/web/lib/state/workspace.svelte.ts";

/**
 * Shows an action's own chat in the chat column while its page is open (the agent there changes the action, in the
 * workspace's box), and gives the workspace's chats back when it closes. A viewer keeps the workspace's chats.
 */
export function showActionChat(session: WorkspaceSession, action: { id: string; title: string }): () => void {
	let gone = false;
	if (session.canEdit) {
		void unwrap(api.POST("/v1/actions/{id}/chat", { params: { path: { id: action.id } } }))
			.then(({ chatId }) => {
				if (!gone) session.openActionChat(action.id, chatId, action.title);
			})
			.catch(() => undefined);
	}
	return () => {
		gone = true;
		if (session.blockLog?.kind === "action" && session.blockLog.blockId === action.id) session.closeBlockLog();
	};
}
