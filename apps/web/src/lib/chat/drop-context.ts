import type { WorkRef } from "@yard/shared/ui";
import type { ChatController } from "./chat.svelte.ts";

/** The chip's label length, as for blocks linked from the chat. */
const label = (ref: WorkRef): string => (ref.label || "Untitled").slice(0, 22);

/**
 * Puts what was dropped on a chat composer into the chat's context for the next message: blocks (a prototype is one),
 * docs, canvas tabs and monitors. Returns the refs a chat cannot take (a repository, a project…), for the caller to say so.
 */
export function dropIntoChat(chat: ChatController, refs: WorkRef[]): WorkRef[] {
	const refused: WorkRef[] = [];
	for (const ref of refs) {
		if (ref.kind === "block" || ref.kind === "prototype") chat.addContext([{ id: ref.id, label: label(ref), ...(ref.sheetId !== undefined ? { sheetId: ref.sheetId } : {}) }]);
		else if (ref.kind === "doc") chat.addDropped([{ kind: "doc", id: ref.id, label: label(ref) }]);
		else if (ref.kind === "canvas") chat.addDropped([{ kind: "canvas", id: ref.id, label: label(ref) }]);
		else if (ref.kind === "monitor") chat.monitors = [...chat.monitors.filter((have) => have.id !== ref.id), { id: ref.id, label: label(ref) }];
		else refused.push(ref);
	}
	return refused;
}

export const refusedText = (refs: WorkRef[]): string => {
	const kinds = [...new Set(refs.map((ref) => ref.kind))];
	return `Can't add ${kinds.length === 1 ? `a ${kinds[0]}` : "that"} to a chat here.`;
};
