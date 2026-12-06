import { DEFAULT_RANGE } from "@yard/shared/entity";
import type { WorkRef } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { homePath } from "#lib/code/roots.ts";
import type { ChatController } from "./chat.svelte.ts";
import { inRoom, sectionOf, type ChatRoom } from "./chat-room.ts";

/** The chip's label length, as for blocks linked from the chat. */
const label = (ref: WorkRef): string => (ref.label || "Untitled").slice(0, 22);

/** What a project room holds, to tell its own blocks and repositories from things attached from elsewhere. */
export interface RoomHas {
	blocks?: ReadonlySet<string>;
	repos?: ReadonlySet<string>;
}

/**
 * Puts what was dropped on a chat composer (or picked from its attach menu) into the chat's context for the next
 * message. Blocks (a prototype is one) and monitors become context, docs and canvas tabs are read whole where the chat
 * can, a project, goal, repository or chat is named as a link, and a file goes with the message as an attachment (a
 * workspace file where it is, a repository's file in the workspace's clone; `repoSlug` names a repository's directory).
 * With the chat's `room`, a ref that is not part of that place is marked as attached from elsewhere (`from`): its chip
 * is drawn dashed and the agent is told it is a link, not the place's own. Returns what could not be taken: only a
 * file of a repository that is not mounted, for the caller to say so.
 */
export function dropIntoChat(chat: ChatController, refs: WorkRef[], room?: Pick<ChatRoom, "kind" | "id"> | null, has: RoomHas = {}, repoSlug?: (repoId: string) => string | undefined): WorkRef[] {
	const refused: WorkRef[] = [];
	for (const ref of refs) {
		const from = room && !inRoom(room, ref, has) ? sectionOf(ref.kind === "block" && ref.blockType ? "block" : ref.kind) : undefined;
		const linked = from ? { from } : {};
		if (ref.kind === "block" || ref.kind === "prototype") chat.addContext([{ id: ref.id, label: label(ref), ...(ref.sheetId !== undefined ? { sheetId: ref.sheetId } : {}), ...(from ? { from: ref.kind === "prototype" ? "Prototypes" : from } : {}) }]);
		else if (ref.kind === "monitor") chat.monitors = [...chat.monitors.filter((have) => have.id !== ref.id), { id: ref.id, label: label(ref) }];
		else if (ref.kind === "file") {
			const path = filePath(ref, repoSlug);
			if (path) chat.addPaths([{ name: ref.label || path.split("/").pop() || path, path }]);
			else refused.push(ref);
		} else if (ref.kind === "repo") chat.addDropped([{ kind: "repo", id: ref.repoId ?? ref.id, label: label(ref), ...linked }]);
		// A conversation: its messages, the last 50 until a range is chosen (the composer opens the picker). Dropped again, it is chosen again.
		else if (ref.kind === "conversation") {
			if (chat.dropped.some((have) => have.id === ref.id)) chat.setDroppedRange(ref.id, ref.range ?? DEFAULT_RANGE, chat.dropped.find((have) => have.id === ref.id)?.size ?? 0);
			else chat.addDropped([{ kind: "conversation", id: ref.id, label: ref.label || "Conversation", range: ref.range ?? DEFAULT_RANGE }]);
		} else if (ref.kind === "action") {
			// An action dropped into a chat: its chip goes with the next message, and the chat's agent may call it as a tool from now on.
			chat.addDropped([{ kind: "action", id: ref.id, label: label(ref) }]);
			if (chat.id) void giveAction(ref.id, chat.id);
		}
		else chat.addDropped([{ kind: ref.kind, id: ref.id, label: label(ref), ...linked }]);
	}
	return refused;
}

/** Gives a chat's agent an action as a tool (`POST /actions/{id}/chats`). A failure leaves the chip: the next message still names the action. */
async function giveAction(actionId: string, chatId: string): Promise<void> {
	try {
		await unwrap(api.POST("/v1/actions/{id}/chats", { params: { path: { id: actionId } }, body: { chatId } }));
	} catch (err) {
		console.warn("The action could not be given to the chat:", err);
	}
}

/** Where the agent reads a dropped file: `~/workspace/<path>`, or `~/workspace/repos/<slug>/<path>` for a repository's. */
export function filePath(ref: Pick<WorkRef, "id" | "path" | "repoId">, repoSlug?: (repoId: string) => string | undefined): string | null {
	const path = ref.path ?? (ref.repoId ? undefined : ref.id);
	if (!path) return null;
	if (!ref.repoId) return homePath({ scope: "workspace" }, path);
	const repo = repoSlug?.(ref.repoId);
	return repo ? homePath({ scope: "repo", repo }, path) : null;
}

export const refusedText = (refs: WorkRef[]): string => {
	const kinds = [...new Set(refs.map((ref) => ref.kind))];
	return `Can't add ${kinds.length === 1 ? `a ${kinds[0]}` : "that"} to a chat here.`;
};
