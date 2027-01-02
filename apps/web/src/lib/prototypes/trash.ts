/** Moves a prototype to the project's trash and says so, with Undo. True when it went. */
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export async function trashPrototype(id: string, title: string, onrestored: () => void): Promise<boolean> {
	const params = { path: { id } };
	const undo = async () => {
		try {
			await unwrap(api.POST("/v1/objects/{id}/restore", { params }));
			onrestored();
		} catch (err) {
			toasts.show(`“${title}” could not be restored: ${errorText(err)}`, "error");
		}
	};
	try {
		await unwrap(api.POST("/v1/objects/{id}/trash", { params }));
		toasts.show(`“${title}” is in the Trash`, "default", { label: "Undo", run: () => void undo() });
		return true;
	} catch (err) {
		toasts.show(`“${title}” could not be moved to the Trash: ${errorText(err)}`, "error");
		return false;
	}
}
