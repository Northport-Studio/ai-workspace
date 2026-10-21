import type { WorkRef } from "@yard/shared/ui";
import { homePath } from "#lib/code/roots.ts";
import type { ChatController } from "./chat.svelte.ts";

/** The chip's label length, as for blocks linked from the chat. */
const label = (ref: WorkRef): string => (ref.label || "Untitled").slice(0, 22);

/**
 * Puts what was dropped on a chat composer into the chat's context for the next message: blocks (a prototype is one),
 * docs, canvas tabs, monitors, and files, which go with the message as attachments (a workspace file where it is, a
 * repository's file in the workspace's clone; `repoSlug` names a repository's directory). Returns the refs a chat
 * cannot take (a repository, a project, a file of a repository that is not mounted…), for the caller to say so.
 */
export function dropIntoChat(chat: ChatController, refs: WorkRef[], repoSlug?: (repoId: string) => string | undefined): WorkRef[] {
	const refused: WorkRef[] = [];
	for (const ref of refs) {
		if (ref.kind === "block" || ref.kind === "prototype") chat.addContext([{ id: ref.id, label: label(ref), ...(ref.sheetId !== undefined ? { sheetId: ref.sheetId } : {}) }]);
		else if (ref.kind === "doc") chat.addDropped([{ kind: "doc", id: ref.id, label: label(ref) }]);
		else if (ref.kind === "canvas") chat.addDropped([{ kind: "canvas", id: ref.id, label: label(ref) }]);
		else if (ref.kind === "file") {
			const path = filePath(ref, repoSlug);
			if (path) chat.addPaths([{ name: ref.label || path.split("/").pop() || path, path }]);
			else refused.push(ref);
		} else if (ref.kind === "monitor") chat.monitors = [...chat.monitors.filter((have) => have.id !== ref.id), { id: ref.id, label: label(ref) }];
		else refused.push(ref);
	}
	return refused;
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
