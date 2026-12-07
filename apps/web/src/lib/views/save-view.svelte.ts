/**
 * "Save to mod" on a view a chat reply drafted: it becomes a draft of a mod, the workspace's existing one or a new one,
 * through the same drafts flow as every other mod change (someone approves it on the Mods page before it shows).
 * docs/public/mods/views.md, "Views in a chat".
 */
import type { ModSummary } from "@yard/shared/contract";
import { slugOf, viewDraftFiles } from "@yard/shared/view";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Picking "a new mod" instead of one of the list. */
export const NEW_MOD = "+new";

export class ViewSaver {
	/** The view being saved; null when the dialog is shut. */
	source = $state.raw<Record<string, unknown> | null>(null);
	/** The workspace's own mods (local folders): the ones a draft can change. */
	mods = $state.raw<ModSummary[]>([]);
	target = $state(NEW_MOD);
	newId = $state("");
	newName = $state("");
	busy = $state(false);
	error = $state<string | null>(null);

	constructor(
		readonly workspaceId: () => string,
		/** Where a saved draft is looked at: the mod's page. */
		readonly modHref: (id: string) => string,
		readonly go: (href: string) => void,
	) {}

	get title(): string {
		return String(this.source?.title ?? "View");
	}

	get valid(): boolean {
		if (this.target !== NEW_MOD) return true;
		return /^[a-z][a-z0-9-]{1,39}$/.test(this.newId) && this.newName.trim().length > 0;
	}

	async open(source: Record<string, unknown>): Promise<void> {
		this.source = source;
		this.error = null;
		this.target = NEW_MOD;
		this.newName = this.title;
		this.newId = slugOf(this.title);
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/mods", { params: { path: { ws: this.workspaceId() } } }));
			this.mods = list.mods.filter((m) => m.source === "local");
		} catch {
			this.mods = [];
		}
	}

	close(): void {
		if (!this.busy) this.source = null;
	}

	async save(): Promise<void> {
		const source = this.source;
		if (!source || !this.valid || this.busy) return;
		this.busy = true;
		this.error = null;
		const ws = this.workspaceId();
		try {
			let id: string;
			if (this.target === NEW_MOD) {
				id = this.newId;
				const files = viewDraftFiles(source, { manifest: null, files: [], id, name: this.newName.trim() });
				await unwrap(api.POST("/v1/workspaces/{ws}/mods", { params: { path: { ws } }, body: { id, name: this.newName.trim(), home: "workspace", files, summary: `New mod with the view ${this.title}` } }));
			} else {
				id = this.target;
				const mod = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}", { params: { path: { ws, mod: id } } }));
				const files = viewDraftFiles(source, { manifest: mod.files["mod.json"] ?? null, files: Object.keys(mod.files), id });
				await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/drafts", { params: { path: { ws, mod: id } }, body: { summary: `Add the view ${this.title}`, files, baseRev: mod.rev } }));
			}
			this.busy = false;
			this.source = null;
			toasts.show(`Draft saved to ${id}. It shows once approved.`, "default", { label: "Review", run: () => this.go(this.modHref(id)) });
		} catch (err) {
			this.busy = false;
			this.error = (err as Error).message || "The draft could not be saved.";
		}
	}
}
