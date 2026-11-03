/**
 * View-only links to docs (docs/public/features/sharing-and-roles.md → Share a doc outside the organization): which
 * docs of a workspace have one, for the globe on their rows and the chip on the doc, and one doc's link while its
 * Share dialog is open.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { errorText } from "#lib/format/nav.ts";

export type DocShareInfo = components["schemas"]["DocShareState"];

/** The docs of one workspace that have a live link. One shared copy per workspace, kept fresh while something uses it. */
export class SharedDocs {
	ids = $state.raw<ReadonlySet<string>>(new Set());

	#users = 0;
	#off: (() => void) | null = null;

	constructor(readonly workspaceId: string) {}

	has(docId: string | null | undefined): boolean {
		return !!docId && this.ids.has(docId);
	}

	/** Starts following the workspace; call the returned function when done (it is what an `$effect` returns). */
	use(): () => void {
		if (this.#users++ === 0) {
			this.#off = hub.subscribe(`ws:${this.workspaceId}`, (event) => {
				if (event.name === "doc_shares.changed") void this.load();
			});
			void this.load();
		}
		let released = false;
		return () => {
			if (released) return;
			released = true;
			if (--this.#users > 0) return;
			this.#off?.();
			this.#off = null;
		};
	}

	async load(): Promise<void> {
		try {
			const result = await unwrap(api.GET("/v1/workspaces/{ws}/doc-shares", { params: { path: { ws: this.workspaceId } } }));
			this.ids = new Set(result.docIds);
		} catch {
			// Markers only: without them the rows read as before.
		}
	}
}

const shared = new Map<string, SharedDocs>();

export function sharedDocsOf(workspaceId: string): SharedDocs {
	let found = shared.get(workspaceId);
	if (!found) shared.set(workspaceId, (found = new SharedDocs(workspaceId)));
	return found;
}

/** One doc's link, while its Share dialog is open. */
export class DocShareState {
	info = $state.raw<DocShareInfo | null>(null);
	loading = $state(true);
	/** What is being done: the switch, or a reset. */
	busy = $state<"switch" | "reset" | null>(null);
	error = $state<string | null>(null);

	constructor(
		readonly workspaceId: string,
		readonly docId: string,
	) {}

	get #params() {
		return { params: { path: { ws: this.workspaceId, doc: this.docId } } };
	}

	async load(): Promise<void> {
		try {
			this.info = await unwrap(api.GET("/v1/workspaces/{ws}/docs/{doc}/share", this.#params));
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	/** Turns the link on or off. */
	async setShared(on: boolean): Promise<boolean> {
		return this.#run("switch", () => unwrap(on ? api.PUT("/v1/workspaces/{ws}/docs/{doc}/share", this.#params) : api.DELETE("/v1/workspaces/{ws}/docs/{doc}/share", this.#params)));
	}

	/** Ends the link and makes a new one. */
	async reset(): Promise<boolean> {
		return this.#run("reset", () => unwrap(api.POST("/v1/workspaces/{ws}/docs/{doc}/share/reset", this.#params)));
	}

	async #run(what: "switch" | "reset", call: () => Promise<DocShareInfo>): Promise<boolean> {
		this.busy = what;
		try {
			this.info = await call();
			this.error = null;
			void sharedDocsOf(this.workspaceId).load();
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.busy = null;
		}
	}
}
