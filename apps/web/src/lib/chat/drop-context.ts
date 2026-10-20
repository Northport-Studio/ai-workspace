import type { WorkRef } from "@yard/shared/ui";
import type { ChatController } from "./chat.svelte.ts";
import { homePath } from "#lib/code/roots.ts";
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
 * message. Nothing is refused: blocks (a prototype is one) and monitors become context, docs and canvas tabs are read
 * whole where the chat can, a project, goal, repository or chat is named as a link, and a workspace file is attached.
 * With the chat's `room`, a ref that is not part of that place is marked as attached from elsewhere (`from`): its chip
 * is drawn dashed and the agent is told it is a link, not the place's own.
 */
export function dropIntoChat(chat: ChatController, refs: WorkRef[], room?: Pick<ChatRoom, "kind" | "id"> | null, has: RoomHas = {}): void {
	for (const ref of refs) {
		const from = room && !inRoom(room, ref, has) ? sectionOf(ref.kind === "block" && ref.blockType ? "block" : ref.kind) : undefined;
		const linked = from ? { from } : {};
		if (ref.kind === "block" || ref.kind === "prototype") chat.addContext([{ id: ref.id, label: label(ref), ...(ref.sheetId !== undefined ? { sheetId: ref.sheetId } : {}), ...(from ? { from: ref.kind === "prototype" ? "Prototypes" : from } : {}) }]);
		else if (ref.kind === "monitor") chat.monitors = [...chat.monitors.filter((have) => have.id !== ref.id), { id: ref.id, label: label(ref) }];
		else if (ref.kind === "file" && ref.path && !ref.repoId) chat.addPaths([{ name: ref.path.split("/").pop() || ref.path, path: homePath({ scope: "workspace" }, ref.path) }]);
		else if (ref.kind === "repo") chat.addDropped([{ kind: "repo", id: ref.repoId ?? ref.id, label: label(ref), ...linked }]);
		else chat.addDropped([{ kind: ref.kind === "file" ? "file" : ref.kind, id: ref.id, label: label(ref), ...linked }]);
	}
}
