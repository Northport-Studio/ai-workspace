/**
 * "Delete doc?", "Delete prototype?" and "Delete canvas?", from wherever they were asked (a row's menu, a doc's own, an
 * overview card, a prototype's page). What the workspace layout's one `ConfirmDialog` asks, or null when nothing is.
 */
import { goto } from "$app/navigation";
import { page } from "$app/state";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

export interface DeleteConfirm {
	title: string;
	body: string;
	confirmLabel: string;
	busy: boolean;
	confirm: () => void;
	cancel: () => void;
}

const PROTOTYPE_BODY = "It goes for everyone, with its rounds and comments. A doc that placed it will show a missing block. The files it was made from are not touched.";

export class DeleteConfirms {
	#session: WorkspaceSession;
	#removing = $state(false);

	constructor(session: WorkspaceSession) {
		this.#session = session;
	}

	async #removeCanvas(id: string, title: string) {
		this.#removing = true;
		try {
			await this.#session.sheets?.remove(id);
			this.#session.toast(`Deleted "${title}"`);
			this.#session.canvasDelete = null;
		} catch (err) {
			this.#session.toast(err instanceof Error ? err.message : "The canvas could not be deleted", "error");
		} finally {
			this.#removing = false;
		}
	}

	/** A prototype deleted from its own page leaves it for the list, so Back does not land on a page that is gone. */
	#removePrototype(id: string) {
		const library = this.#session.library?.library;
		if (!library) return;
		const onPage = page.url.pathname.includes(`/prototypes/${encodeURIComponent(id)}`) && !page.url.pathname.endsWith("/prototypes");
		library.removePrototype(id);
		this.#session.sheets?.forgetPrototype(id);
		if (onPage) void goto(`/${page.params.org}/w/${page.params.workspace}/prototypes`, { replaceState: true });
	}

	get current(): DeleteConfirm | null {
		const session = this.#session;
		const library = session.library?.library ?? null;
		const canvas = session.canvasDelete;
		if (canvas) {
			return { title: `Delete "${canvas.title}"?`, body: "It is deleted for everyone, with every block on it.", confirmLabel: "Delete canvas", busy: this.#removing, confirm: () => void this.#removeCanvas(canvas.id, canvas.title), cancel: () => (session.canvasDelete = null) };
		}
		const away = session.awayPrototypeDelete;
		if (away && !library?.deletingPrototype) {
			return {
				title: `Delete "${away.title}"?`,
				body: PROTOTYPE_BODY,
				confirmLabel: "Delete prototype",
				busy: false,
				confirm: () => {
					const { confirm } = away;
					session.awayPrototypeDelete = null;
					confirm();
				},
				cancel: () => (session.awayPrototypeDelete = null),
			};
		}
		const doc = library?.deleting;
		if (library && doc) {
			return { title: `Delete "${doc.title || "Untitled"}"?`, body: "It goes for everyone, with its page. The files placed in it stay in the library, and the doc stays in the workspace history. To keep it out of the way instead, archive it.", confirmLabel: "Delete doc", busy: false, confirm: () => library.remove(doc.id), cancel: () => (library.deleting = null) };
		}
		const prototype = library?.deletingPrototype;
		if (library && prototype) {
			return { title: `Delete "${prototype.title}"?`, body: PROTOTYPE_BODY, confirmLabel: "Delete prototype", busy: false, confirm: () => this.#removePrototype(prototype.id), cancel: () => (library.deletingPrototype = null) };
		}
		return null;
	}
}
