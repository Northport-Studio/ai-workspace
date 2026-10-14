import { goto } from "$app/navigation";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

/** A doc is added on the first board: it is opened, the doc made, then shown. */
export async function newDocOnFirstBoard(session: WorkspaceSession, base: string): Promise<void> {
	const first = session.sheets?.firstBoard;
	const tab = first ? session.sheets?.tabsOf(first.id)[0] : undefined;
	await goto(tab?.id ? `${base}?sheet=${encodeURIComponent(tab.id)}` : base);
	for (let i = 0; i < 80; i++) {
		const screen = session.board;
		if (screen && !screen.board.readOnly) {
			const made = screen.board.addDoc();
			if (made) screen.board.open(made.id);
			return;
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	session.toast("The board did not open, so the doc was not made.", "error");
}
