/**
 * Resolving a merge's conflicts by hand, in the Changes tab: each conflicted file is read as it is in the worktree, a
 * side (or both, or text written by hand) is picked for each conflict, the file is saved, and the merge is committed
 * once no conflict is left. Nothing is staged until then: the runner stages everything when it commits the merge.
 */
import { SvelteMap } from "svelte/reactivity";
import { api, unwrap } from "#lib/api.ts";
import { countConflicts, parseConflicts, settle, type ConflictChoice, type ConflictPart } from "./conflict-markers.ts";

/** One conflicted file. Its conflicts are read from `saved`, what the worktree has; `picks` settle them in the editor. */
export interface ConflictFile {
	loading: boolean;
	error: string | null;
	/** Not text (binary, or past the size the editor reads): it is kept as it is in the worktree. */
	binary: boolean;
	/** Deleted on one side: there is no file in the worktree. */
	missing: boolean;
	saved: string;
	picks: Record<number, ConflictChoice>;
	/** The conflict whose result is being written by hand. */
	editing: number | null;
	/** The whole file written by hand: wins over the picks while set. */
	whole: string | null;
	saving: boolean;
}

export interface ManualMergeOptions {
	workspaceId: string;
	container: string;
	repo: string;
	toast: (text: string, tone?: "default" | "error") => void;
	/** Read the worktree again: the merge was committed. */
	onfinished: () => Promise<void> | void;
}

const EMPTY: ConflictFile = { loading: true, error: null, binary: false, missing: false, saved: "", picks: {}, editing: null, whole: null, saving: false };

export class ManualMerge {
	readonly files = new SvelteMap<string, ConflictFile>();
	/** The file shown in the editor. */
	selected = $state<string | null>(null);
	finishing = $state(false);

	constructor(private readonly options: ManualMergeOptions) {}

	get #query() {
		return { scope: "worktree" as const, container: this.options.container, repo: this.options.repo };
	}

	/** The files git has in conflict: read each one not read yet, and forget those no longer listed. */
	sync(paths: string[]): void {
		for (const path of [...this.files.keys()]) if (!paths.includes(path)) this.files.delete(path);
		for (const path of paths) if (!this.files.has(path)) void this.load(path);
		if (!this.selected || !paths.includes(this.selected)) this.selected = paths[0] ?? null;
	}

	async load(path: string): Promise<void> {
		this.files.set(path, EMPTY);
		try {
			const file = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: this.options.workspaceId }, query: { ...this.#query, path } } }));
			const binary = file.binary || file.truncated;
			this.files.set(path, { ...EMPTY, loading: false, binary, saved: binary ? "" : file.content });
		} catch (err) {
			const missing = (err as { status?: number }).status === 404;
			this.files.set(path, { ...EMPTY, loading: false, missing, error: missing ? null : ((err as Error).message ?? "Could not read the file.") });
		}
	}

	file(path: string | null): ConflictFile | null {
		return path ? (this.files.get(path) ?? null) : null;
	}

	/** The file in parts, its conflicts as the worktree has them. */
	parts(path: string | null): ConflictPart[] {
		const file = this.file(path);
		return file && !file.binary ? parseConflicts(file.saved) : [];
	}

	/** The text the editor would save. */
	draft(path: string): string {
		const file = this.files.get(path);
		if (!file) return "";
		return file.whole ?? settle(file.saved, file.picks);
	}

	/** Conflicts not settled yet in the editor. */
	left(path: string): number {
		const file = this.files.get(path);
		return !file || file.binary || file.missing ? 0 : countConflicts(this.draft(path));
	}

	dirty(path: string): boolean {
		const file = this.files.get(path);
		return !!file && !file.binary && !file.missing && this.draft(path) !== file.saved;
	}

	/** Files still to settle or save. */
	get unresolved(): number {
		return [...this.files.keys()].filter((path) => this.left(path) > 0 || this.dirty(path)).length;
	}

	/** Every file is read and has no conflict left: the merge can be committed (unsaved files are saved first). */
	get ready(): boolean {
		return this.files.size > 0 && [...this.files.entries()].every(([path, file]) => !file.loading && !file.error && this.left(path) === 0);
	}

	#set(path: string, change: Partial<ConflictFile>): void {
		const file = this.files.get(path);
		if (file) this.files.set(path, { ...file, ...change });
	}

	choose(path: string, index: number, choice: "ours" | "theirs" | "both"): void {
		const file = this.files.get(path);
		if (file) this.#set(path, { picks: { ...file.picks, [index]: choice }, editing: file.editing === index ? null : file.editing });
	}

	/** Every conflict of the file settled the same way. */
	chooseAll(path: string, choice: "ours" | "theirs" | "both"): void {
		const count = this.parts(path).filter((part) => part.kind === "conflict").length;
		this.#set(path, { picks: Object.fromEntries(Array.from({ length: count }, (_, index) => [index, choice])), editing: null, whole: null });
	}

	/** "Edit result" for one conflict: the text area opens with what is picked now (this branch's text when nothing is). */
	editConflict(path: string, index: number): void {
		const file = this.files.get(path);
		const part = this.parts(path).find((item) => item.kind === "conflict" && item.index === index);
		if (!file || part?.kind !== "conflict") return;
		const now = file.picks[index];
		const text = typeof now === "object" ? now.text : settle(part.raw, { 0: now ?? "ours" });
		this.#set(path, { picks: { ...file.picks, [index]: { text } }, editing: index });
	}

	setConflictText(path: string, index: number, text: string): void {
		const file = this.files.get(path);
		if (file) this.#set(path, { picks: { ...file.picks, [index]: { text } } });
	}

	/** The whole file as text, markers and all, starting from what the picks make. */
	editWhole(path: string): void {
		this.#set(path, { whole: this.draft(path), editing: null });
	}

	setWhole(path: string, text: string): void {
		this.#set(path, { whole: text });
	}

	/** Back to the conflicts one by one; what was written in the whole file is dropped. */
	stopWhole(path: string): void {
		this.#set(path, { whole: null });
	}

	/** Back to what the worktree has. */
	reset(path: string): void {
		this.#set(path, { picks: {}, editing: null, whole: null });
	}

	async save(path: string): Promise<boolean> {
		const file = this.files.get(path);
		if (!file || file.saving || !this.dirty(path)) return !!file;
		const content = this.draft(path);
		this.#set(path, { saving: true });
		try {
			await unwrap(api.PUT("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: this.options.workspaceId }, query: { ...this.#query, path } }, body: { content, base: file.saved } }));
			this.files.set(path, { ...EMPTY, loading: false, saved: content });
			return true;
		} catch (err) {
			this.#set(path, { saving: false });
			this.options.toast(`Could not save ${path}: ${(err as Error).message ?? "the request failed"}`, "error");
			return false;
		}
	}

	/** Saves what is left unsaved, then commits the merge. */
	async finish(): Promise<boolean> {
		if (this.finishing) return false;
		this.finishing = true;
		try {
			for (const path of [...this.files.keys()]) if (this.dirty(path) && !(await this.save(path))) return false;
			const { sha } = await unwrap(api.POST("/v1/workspaces/{ws}/git/merge/finish", { params: { path: { ws: this.options.workspaceId }, query: this.#query } }));
			this.options.toast(`Merge committed (${sha.slice(0, 7)}). Push the branch to update the pull request.`);
			this.files.clear();
			this.selected = null;
			await this.options.onfinished();
			return true;
		} catch (err) {
			this.options.toast(`Could not commit the merge: ${(err as Error).message ?? "the request failed"}`, "error");
			return false;
		} finally {
			this.finishing = false;
		}
	}
}
