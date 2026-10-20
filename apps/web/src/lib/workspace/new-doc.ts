import { goto } from "$app/navigation";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

/** A doc is added to the workspace's docs: they are opened, the doc made, then shown. */
export async function newDoc(session: WorkspaceSession, base: string): Promise<void> {
	// With a doc asked for, the workspace's address keeps its docs open instead of going on to Home; "new" names none.
	await goto(`${base}?doc=new`);
	for (let i = 0; i < 80; i++) {
		const screen = session.library;
		if (screen && !screen.library.readOnly) {
			const made = screen.library.addDoc();
			if (made) screen.library.open(made.id);
			return;
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	session.toast("The docs did not open, so the doc was not made.", "error");
}
