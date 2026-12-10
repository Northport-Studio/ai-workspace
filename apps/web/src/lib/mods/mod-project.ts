/**
 * Working on a mod as a project rather than in the mod editor's chat: a project of its own, titled "Mod: <id>" so the
 * editor shows its chat, that starts by writing a spec from what was asked (its instructions) and sends every change
 * as a draft (`yard mod draft`), which arrives in the editor for review.
 */
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { modChatTitle } from "./make-mod.ts";

export async function startModProject(session: WorkspaceSession, modId: string, instructions: string): Promise<boolean> {
	const made = await session.containerState?.create({ instructions, title: modChatTitle(modId), start: true, flow: "spec", blockIds: [], repos: [], attachments: [] });
	if (!made) {
		session.toast(session.containerState?.error ?? "The project could not be made.", "error");
		return false;
	}
	session.openContainer(made.id, made.slug);
	return true;
}
