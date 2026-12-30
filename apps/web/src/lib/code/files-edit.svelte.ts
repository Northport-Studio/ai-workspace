/**
 * The editor in Files (A24): one file of a project read for `files/<path>?edit`, at `?ref=` through `git.show` or as it
 * is on disk, and saved back (with what was loaded, so a change made meanwhile is merged instead of written over). On a
 * phone, or at a ref that is not the branch checked out here, it is only read; a phone's read is highlighted for the
 * file view instead of Monaco. Made by the Files page; `FilesEditor.svelte` lays it out.
 */
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { highlightLines, MAX_HIGHLIGHT_BYTES } from "./highlight.ts";
import { editTarget, readOnlyReason, type EditQuery } from "./files-edit.ts";
import { rootQuery } from "./roots.ts";

export interface FilesEditInput {
	/** The project's id: its files are its workspace's. */
	workspaceId: string | null;
	/** The path under Files. */
	path: string;
	query: EditQuery;
	phone: boolean;
	/** The person may change the project's files. */
	canWrite: boolean;
}

export class FilesEditState {
	#request = 0;

	status = $state<"idle" | "loading" | "ready" | "missing" | "binary" | "error">("idle");
	error = $state<string | null>(null);
	/** What was read: the text on disk or at the ref. */
	saved = $state("");
	draft = $state("");
	/** The commit the ref points at, when read at a ref. */
	sha = $state<string | null>(null);
	/** The branch checked out where the file is. */
	branch = $state<string | null>(null);
	truncated = $state(false);
	saving = $state(false);
	/** The phone's file view: highlighted lines. */
	lines = $state.raw<string[] | null>(null);

	// Parameter properties: set before the fields below are derived from them.
	constructor(
		private readonly input: () => FilesEditInput,
		private readonly options: { notify: (text: string, tone?: "default" | "error") => void },
	) {}

	readonly target = $derived.by(() => editTarget(this.input().path));
	readonly name = $derived(this.target.path.split("/").pop() ?? this.target.path);
	readonly ref = $derived.by(() => this.input().query.ref);
	readonly line = $derived.by(() => this.input().query.line);
	readonly readOnly = $derived.by(() => readOnlyReason({ root: this.target.root, ref: this.ref, branch: this.branch, canWrite: this.input().canWrite, phone: this.input().phone, tooLarge: this.truncated }));
	readonly dirty = $derived(this.status === "ready" && !this.readOnly && this.draft !== this.saved);

	#params(path = this.target.path) {
		return { path: { ws: this.input().workspaceId ?? "" }, query: { ...rootQuery(this.target.root), path } };
	}

	/** Reads the file (again). A later read wins over one still under way. */
	async load(): Promise<void> {
		const input = this.input();
		if (!input.workspaceId || !this.target.path) return;
		const request = ++this.#request;
		const { root, path } = this.target;
		const ref = input.query.ref;
		this.status = "loading";
		this.error = null;
		this.lines = null;
		try {
			const status = await unwrap(api.GET("/v1/workspaces/{ws}/git/status", { params: { path: { ws: input.workspaceId }, query: rootQuery(root) } })).catch(() => null);
			if (request !== this.#request) return;
			this.branch = status?.branch ?? null;
			// At the branch checked out here, a project's file is read as it is on disk: it can be written.
			const onDisk = !ref || (ref === this.branch && root.scope !== "repo" && input.canWrite);
			let text: string;
			if (onDisk) {
				const file = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: this.#params(path) }));
				if (request !== this.#request) return;
				if (file.binary) return void (this.status = "binary");
				text = file.content;
				this.truncated = file.truncated;
				this.sha = null;
			} else {
				const file = await unwrap(api.GET("/v1/workspaces/{ws}/git/show", { params: { path: { ws: input.workspaceId }, query: { ...rootQuery(root), ref, path } } }));
				if (request !== this.#request) return;
				if (!file.exists) return void (this.status = "missing");
				if (file.text === null) return void (this.status = "binary");
				text = file.text;
				this.truncated = file.truncated;
				this.sha = file.sha;
			}
			this.saved = text;
			this.draft = text;
			this.status = "ready";
			if (input.phone && text.length <= MAX_HIGHLIGHT_BYTES) {
				const lines = await highlightLines(text, path);
				if (request === this.#request) this.lines = lines;
			}
		} catch (err) {
			if (request !== this.#request) return;
			this.status = (err as { code?: string }).code === "not_found" ? "missing" : "error";
			this.error = errorText(err);
		}
	}

	edit(text: string): void {
		if (!this.readOnly) this.draft = text;
	}

	/** Writes the draft. When the file changed since it was read, the runner merges the two or keeps both as a conflict. */
	async save(): Promise<boolean> {
		if (!this.dirty || this.saving) return false;
		const text = this.draft;
		this.saving = true;
		try {
			const result = await unwrap(api.PUT("/v1/workspaces/{ws}/fs/file", { params: this.#params(), body: { content: text, base: this.saved } }));
			if (result.conflict) {
				this.options.notify(`${this.name} changed while you edited it, on the same lines. Both versions are kept: see Conflicts.`, "error");
				return false;
			}
			if (result.merged) {
				await this.load();
				this.options.notify("Saved, merged with changes made while you edited.");
			} else {
				this.saved = text;
				this.options.notify(`Saved ${this.name}`);
			}
			return true;
		} catch (err) {
			const code = (err as { code?: string }).code;
			this.options.notify(code === "read_only" ? "Reference clones are read-only. Make changes in a project." : code === "runner_offline" ? "The computer is offline. Your changes are still in the editor." : `Could not save. ${errorText(err)}`, "error");
			return false;
		} finally {
			this.saving = false;
		}
	}
}
