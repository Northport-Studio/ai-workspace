import { goto } from "$app/navigation";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

/** A doc is added to the workspace's docs: they are opened, the doc made, then shown. Resolves to its id, or null. */
export async function newDoc(session: WorkspaceSession, base: string): Promise<string | null> {
	// With a doc asked for, the doc's address keeps the docs open instead of going on to Home; "new" names none.
	await goto(`${base}/docs/new`);
	for (let i = 0; i < 80; i++) {
		const screen = session.library;
		if (screen && !screen.library.readOnly) {
			const made = screen.library.addDoc();
			if (made) screen.library.open(made.id);
			return made?.id ?? null;
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	session.toast("The docs did not open, so the doc was not made.", "error");
	return null;
}
