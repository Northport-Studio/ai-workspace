import type { BoardView } from "@yard/shared/ui";
import { viewport } from "#lib/state/viewport.svelte.ts";

const KEY = "yard:board-view";

function readDefault(): BoardView | null {
	try {
		const value = localStorage.getItem("yard:board-view-default");
		return value === "canvas" || value === "list" ? value : null;
	} catch {
		return null;
	}
}
const DEFAULT = typeof localStorage === "undefined" ? null : readDefault();

function read(): Record<string, BoardView> {
	try {
		const value = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
		return value && typeof value === "object" ? (value as Record<string, BoardView>) : {};
	} catch {
		return {};
	}
}

/**
 * Canvas or List, per person per tab, kept in this browser. A tab nobody chose for opens as a list on a narrow
 * window (under 900px) and as the canvas otherwise.
 */
class BoardViews {
	#chosen = $state.raw<Record<string, BoardView>>(typeof localStorage === "undefined" ? {} : read());

	#key(userId: string, docId: string): string {
		return `${userId}:${docId}`;
	}

	of(userId: string, docId: string): BoardView {
		const chosen = this.#chosen[this.#key(userId, docId)];
		if (chosen === "canvas" || chosen === "list") return chosen;
		// This browser's own default, when it has one (`yard:board-view-default`): the screenshot capture keeps its phone shots on the canvas with it.
		if (DEFAULT) return DEFAULT;
		return viewport.narrow ? "list" : "canvas";
	}

	set(userId: string, docId: string, view: BoardView): void {
		this.#chosen = { ...this.#chosen, [this.#key(userId, docId)]: view };
		try {
			localStorage.setItem(KEY, JSON.stringify(this.#chosen));
		} catch {
			// Storage is blocked: the choice holds for this page only.
		}
	}
}

export const boardViews = new BoardViews();
