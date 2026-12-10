/**
 * The editor of one action's files (`/actions/<slug>/edit`): the file list at the current version, the open file, the
 * edits per path (each file's text as read and as it is now), and the branch they are committed on (`edit/<slug>-<n>`).
 * "Commit as vN" commits the changed files there as a proposed version; "Test run" commits first when something
 * changed, then runs the proposal as a preview with the form's defaults and goes to the run.
 */
import { goto } from "$app/navigation";
import type { ActionDetail, ActionVersion } from "@yard/shared/contract";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { errorText } from "@yard/web/lib/format/nav.ts";

export interface EditorFile {
	path: string;
	size: number;
}

interface Options {
	actionId: string;
	/** `/<org>/w/<workspace>`. */
	base: string;
	canEdit: () => boolean;
	toast: (text: string, tone?: "default" | "error", action?: { label: string; run: () => void }) => void;
}

export class ActionEditorState {
	action = $state.raw<ActionDetail | null>(null);
	files = $state.raw<EditorFile[]>([]);
	/** The ref the files were read at. */
	ref = $state<string | null>(null);
	/** The text of each file read, as read. */
	original = $state.raw<Record<string, string>>({});
	/** The text of each file changed here. */
	edits = $state.raw<Record<string, string>>({});
	open = $state<string | null>(null);
	branch = $state("");
	message = $state("");
	loading = $state(true);
	opening = $state(false);
	committing = $state(false);
	testing = $state(false);
	error = $state<string | null>(null);
	/** The proposal the last commit made. */
	proposed = $state.raw<ActionVersion | null>(null);

	constructor(readonly options: Options) {}

	/** The paths that differ from what was read. */
	readonly changed = $derived(Object.keys(this.edits).filter((path) => this.edits[path] !== this.original[path]));
	readonly dirty = $derived(this.changed.length > 0);
	/** The number the next applied version gets. */
	readonly nextVersion = $derived((this.action?.version?.number ?? 0) + 1);
	readonly text = $derived(this.open ? (this.edits[this.open] ?? this.original[this.open] ?? "") : "");
	readonly slug = $derived(this.action?.slug ?? "");
	/** What the open file uses, from the manifest: tools, secrets, files it reads and writes (every step's, for action.yaml). */
	readonly uses = $derived.by(() => {
		const manifest = this.action?.draftManifest ?? this.action?.manifest;
		if (!manifest) return { tools: [] as string[], secrets: [] as string[], reads: [] as string[], writes: [] as string[] };
		const name = this.open?.split("/").pop() ?? "";
		const own = manifest.steps.filter((step) => step.kind === "script" && step.run && name && step.run.includes(name));
		const steps = own.length ? own : manifest.steps;
		const all = (pick: (step: (typeof steps)[number]) => string[]) => [...new Set(steps.flatMap(pick))];
		return { tools: all((s) => s.tools), secrets: all((s) => s.secrets), reads: all((s) => s.reads), writes: [...new Set([...all((s) => s.writes), ...(own.length ? [] : manifest.outputs)])] };
	});

	async load(): Promise<void> {
		const id = this.options.actionId;
		this.loading = true;
		try {
			const [action, files, versions] = await Promise.all([
				unwrap(api.GET("/v1/actions/{id}", { params: { path: { id } } })),
				unwrap(api.GET("/v1/actions/{id}/files", { params: { path: { id }, query: {} } })),
				unwrap(api.GET("/v1/actions/{id}/versions", { params: { path: { id } } })),
			]);
			this.action = action;
			this.files = files.files;
			this.ref = files.ref;
			const prefix = `edit/${action.slug}-`;
			this.branch = `${prefix}${versions.versions.filter((v) => v.branch.startsWith(prefix)).length + 1}`;
			this.error = null;
			const first = files.files.find((f) => f.path.endsWith("action.yaml")) ?? files.files[0];
			if (first && !this.open) await this.select(first.path);
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	/** Opens a file: read once at the ref, kept with its edits while the editor is open. */
	async select(path: string): Promise<void> {
		this.open = path;
		if (path in this.original || path in this.edits) return;
		this.opening = true;
		try {
			const file = await unwrap(api.GET("/v1/actions/{id}/file", { params: { path: { id: this.options.actionId }, query: { path, ...(this.ref ? { ref: this.ref } : {}) } } }));
			this.original = { ...this.original, [path]: file.content };
		} catch (err) {
			this.options.toast(`${path} could not be read: ${errorText(err)}`, "error");
		} finally {
			this.opening = false;
		}
	}

	edit(value: string): void {
		if (!this.open) return;
		this.edits = { ...this.edits, [this.open]: value };
	}

	/** Puts every file back as it was read (or only one). */
	discard(path?: string): void {
		if (path) {
			const { [path]: _gone, ...rest } = this.edits;
			this.edits = rest;
		} else this.edits = {};
	}

	/** Commits the changed files on the branch as a proposed version. Returns it, or null when nothing went. */
	async commit(): Promise<ActionVersion | null> {
		if (!this.dirty || this.committing) return null;
		this.committing = true;
		try {
			const files = this.changed.map((path) => ({ path, content: this.edits[path]! }));
			const message = this.message.trim() || `Edit ${this.changed.join(", ")}`;
			const version = await unwrap(api.POST("/v1/actions/{id}/commit", { params: { path: { id: this.options.actionId } }, body: { branch: this.branch, files, message, propose: true } }));
			this.proposed = version;
			// What was committed is what the branch holds now: the edits become the text as read.
			this.original = { ...this.original, ...Object.fromEntries(files.map((f) => [f.path, f.content])) };
			this.edits = {};
			this.message = "";
			this.options.toast(version.problems.length ? `Committed on ${version.branch}, but action.yaml has problems: ${version.problems[0]}` : `Committed on ${version.branch} as a proposed version`, version.problems.length ? "error" : "default", version.problems.length ? { label: "Versions", run: () => void goto(this.#versionsHref) } : { label: "Apply", run: () => void this.apply(version) });
			return version;
		} catch (err) {
			this.options.toast(`Not committed: ${errorText(err)}`, "error");
			return null;
		} finally {
			this.committing = false;
		}
	}

	get #versionsHref(): string {
		return `${this.options.base}/actions/${encodeURIComponent(this.slug)}?tab=versions`;
	}

	async apply(version: ActionVersion): Promise<void> {
		try {
			const applied = await unwrap(api.POST("/v1/action-versions/{id}/apply", { params: { path: { id: version.id } } }));
			this.options.toast(`Applied as v${applied.number ?? this.nextVersion}`);
			await goto(this.#versionsHref);
		} catch (err) {
			this.options.toast(`Not applied: ${errorText(err)}`, "error", { label: "Versions", run: () => void goto(this.#versionsHref) });
		}
	}

	/** Runs the edited version as a test: committed first when something changed, then a preview run with the form's defaults. */
	async testRun(): Promise<void> {
		if (this.testing) return;
		this.testing = true;
		try {
			const version = this.dirty ? await this.commit() : this.proposed;
			if (this.dirty) return;
			const manifest = this.action?.draftManifest ?? this.action?.manifest;
			const inputs = Object.fromEntries((manifest?.inputs ?? []).filter((input) => input.default !== undefined).map((input) => [input.name, input.default!]));
			const run = await unwrap(api.POST("/v1/actions/{id}/runs", { params: { path: { id: this.options.actionId } }, body: { inputs, skip: [], preview: true, ...(version ? { versionId: version.id } : {}) } }));
			await goto(`${this.options.base}/actions/${encodeURIComponent(this.slug)}/runs/${encodeURIComponent(run.id)}`);
		} catch (err) {
			this.options.toast(`The test run did not start: ${errorText(err)}`, "error");
		} finally {
			this.testing = false;
		}
	}
}
