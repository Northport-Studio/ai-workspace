/**
 * The mod editor (`/mods/<id>/edit`), the system behind `ModEditor.svelte`: the mod's files with its newest open draft
 * on top, edited by hand and saved as a new draft that replaces that one; the drafts to review (Approve, Refine with a
 * note, Reject); and, once approved, turning it on for me or the workspace. A mod being made (`pending`) has only its
 * draft. A draft that arrives while there are unsaved edits does not overwrite them: `newer` says one came.
 */
import type { ModDetail, ModDraftDto, ModFiles } from "@yard/shared/contract";
import { applyModChanges } from "@yard/shared/mod";
import { api, unwrap } from "#lib/api.ts";

export interface ModEditorOptions {
	workspaceId: string;
	modId: string;
	toast: (text: string, tone?: "error") => void;
}

const OPEN = new Set(["open", "refining"]);

/** What changed from `before` to `after`: new text by path, null for a file that went. */
export function changesBetween(before: ModFiles, after: ModFiles): Record<string, string | null> {
	const out: Record<string, string | null> = {};
	for (const [path, text] of Object.entries(after)) if (before[path] !== text) out[path] = text;
	for (const path of Object.keys(before)) if (!(path in after)) out[path] = null;
	return out;
}

/** A file's path in a mod: relative, no `..`, no leading slash. */
export function validPath(path: string): boolean {
	const p = path.trim();
	return p.length > 0 && p.length <= 200 && !p.startsWith("/") && !p.split("/").some((part) => part === "" || part === "." || part === "..") && /^[\w./ -]+$/.test(p);
}

export class ModEditorState {
	mod = $state.raw<ModDetail | null>(null);
	loading = $state(true);
	error = $state<string | null>(null);
	/** The files as the newest open draft has them (or the mod's own with none): what edits start from. */
	start = $state.raw<ModFiles>({});
	/** The files with the edits made here. */
	files = $state<ModFiles>({});
	open = $state<string | null>(null);
	summary = $state("");
	busy = $state<string | null>(null);
	/** A new draft arrived while there were unsaved edits. */
	newer = $state(false);
	readonly options: ModEditorOptions;

	constructor(options: ModEditorOptions) {
		this.options = options;
	}

	/** The newest draft waiting: the one edits build on and replace. */
	get draft(): ModDraftDto | null {
		return this.mod?.drafts.find((d) => OPEN.has(d.status)) ?? null;
	}
	get waiting(): ModDraftDto[] {
		return this.mod?.drafts.filter((d) => OPEN.has(d.status)) ?? [];
	}
	get paths(): string[] {
		return Object.keys(this.files).sort((a, b) => (a === "mod.json" ? -1 : b === "mod.json" ? 1 : a.localeCompare(b)));
	}
	/** Paths changed here, gone ones among them. */
	get changed(): string[] {
		return Object.keys(changesBetween(this.start, this.files));
	}
	get dirty(): boolean {
		return this.changed.length > 0;
	}
	get text(): string {
		return this.open ? (this.files[this.open] ?? "") : "";
	}
	get pending(): boolean {
		return !!this.mod?.pending;
	}

	get #path() {
		return { ws: this.options.workspaceId, mod: this.options.modId };
	}

	async load(): Promise<void> {
		try {
			const mod = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}", { params: { path: this.#path } }));
			this.error = null;
			const keep = this.dirty;
			this.mod = mod;
			const draft = this.draft;
			const start = draft ? applyModChanges(mod.files, Object.fromEntries(draft.changes.map((c) => [c.path, c.after]))) : mod.files;
			if (keep && JSON.stringify(start) !== JSON.stringify(this.start)) {
				this.newer = true;
				return;
			}
			this.start = start;
			this.files = { ...start };
			this.newer = false;
			if (!this.open || !(this.open in this.files)) this.open = "mod.json" in this.files ? "mod.json" : (this.paths[0] ?? null);
		} catch (err) {
			this.error = (err as Error).message || "This mod could not load.";
		} finally {
			this.loading = false;
		}
	}

	/** Drops the edits made here and shows the newest draft. */
	discard(path?: string): void {
		if (path) {
			const next = { ...this.files };
			if (path in this.start) next[path] = this.start[path]!;
			else delete next[path];
			this.files = next;
			if (!(this.open! in next)) this.open = this.paths[0] ?? null;
			return;
		}
		this.newer = false;
		this.files = {};
		this.start = {};
		void this.load();
	}

	select(path: string): void {
		this.open = path;
	}

	edit(text: string): void {
		if (this.open) this.files = { ...this.files, [this.open]: text };
	}

	/** Adds an empty file and opens it; false when the path is not usable or taken. */
	add(path: string): boolean {
		const p = path.trim();
		if (!validPath(p)) {
			this.options.toast("A file's path is relative, like views/board.yaml.", "error");
			return false;
		}
		if (p in this.files) {
			this.open = p;
			return true;
		}
		this.files = { ...this.files, [p]: "" };
		this.open = p;
		return true;
	}

	remove(path: string): void {
		const next = { ...this.files };
		delete next[path];
		this.files = next;
		if (this.open === path) this.open = this.paths[0] ?? null;
	}

	/** Saves the edits as a new draft; it replaces the draft they started from. */
	async save(): Promise<boolean> {
		if (!this.mod || !this.dirty) return false;
		// A draft says what changes from the mod as it is: the open draft's changes and the edits here. A file of the
		// open draft deleted here is named too (null), since a mod being made builds on that draft.
		const files = changesBetween(this.mod.files, this.files);
		if (this.mod.pending) for (const path of Object.keys(this.start)) if (!(path in this.files)) files[path] = null;
		if (!Object.keys(files).length) {
			this.options.toast("That is the mod as it is now: nothing to draft.");
			return false;
		}
		const replaces = this.draft?.id;
		const summary = this.summary.trim() || `Edited by hand: ${this.changed.join(", ")}`.slice(0, 300);
		this.busy = "save";
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/drafts", { params: { path: this.#path }, body: { summary, files, ...(this.mod.pending ? {} : { baseRev: this.mod.rev }), ...(replaces ? { replaces } : {}) } }));
			this.summary = "";
			this.files = {};
			this.start = {};
			await this.load();
			this.options.toast("Saved as a draft. Nothing is live until it is approved.");
			return true;
		} catch (err) {
			this.options.toast((err as Error).message || "The draft could not be saved.", "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	async decide(draft: ModDraftDto, decision: "approve" | "reject" | "refine", feedback?: string): Promise<boolean> {
		this.busy = `${draft.id}:${decision}`;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/drafts/{draft}/decision", { params: { path: { ...this.#path, draft: draft.id } }, body: { decision, ...(feedback ? { feedback } : {}) } }));
			this.files = {};
			this.start = {};
			await this.load();
			this.options.toast(decision === "approve" ? "Approved: the change is live." : decision === "refine" ? "Sent back with your note." : "Rejected.");
			return true;
		} catch (err) {
			this.options.toast((err as Error).message || "That did not work.", "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	/** Turns the mod on for me, the workspace or (an org admin) the org, after it is approved. */
	async turnOn(scope: "user" | "workspace" | "org"): Promise<void> {
		this.busy = `on:${scope}`;
		try {
			await unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/enabled", { params: { path: this.#path }, body: { scope, enabled: true, withNeeded: true } }));
			await this.load();
			this.options.toast(`${this.mod?.name ?? "The mod"} is on ${scope === "user" ? "for you" : scope === "org" ? "for the org" : "in this workspace"}.`);
		} catch (err) {
			this.options.toast((err as Error).message || "That did not work.", "error");
		} finally {
			this.busy = null;
		}
	}
}
