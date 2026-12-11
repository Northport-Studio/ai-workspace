/**
 * A frame's compose sidebar (`yard.compose`): a frame can't submit a form (its sandbox refuses), so it asks the app to
 * open a sidebar of its own and is handed what the person wrote. The sidebar has a title, the Docs editor (files go
 * up into the workspace's attachments, `@` and `/` put in docs, projects and repositories, all as
 * `[[kind:target]](label)` in the markdown), and the frame's fields. On submit the frame's `onsubmit` runs: an error
 * shows in the sidebar, which stays open; nothing closes it.
 */
import * as Y from "yjs";
import { applyMarkdownToFragment, fragmentToMarkdown, type Reference } from "@yard/shared/doc";
import type { FrameCompose, FrameComposed } from "@yard/shared/view";
import { api, unwrap } from "#lib/api.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import type { EditorFiles } from "#lib/editor/attachments.svelte.ts";
import { plainReference, type EditorReferences, type ReferenceOption, type ReferenceScope, type ReferenceShown } from "#lib/editor/reference-shown.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { uploadFile, workspaceFileHref } from "#lib/uploads.ts";

type Submit = (values: FrameComposed) => Promise<string | null>;

/** One open sidebar: what is written in it so far, and its submit. */
export class FrameComposeDraft {
	title = $state("");
	fields = $state<Record<string, string | boolean>>({});
	/** What the frame said was wrong with the last submit, or why it could not be sent. */
	error = $state<string | null>(null);
	/** The frame is handling a submit. */
	busy = $state(false);
	/** Files still on their way up: the markdown has no path for them yet. */
	uploading = $state(0);
	/** The text, as the Docs editor edits it: a document of its own, never saved anywhere. */
	readonly fragment: Y.XmlFragment;

	readonly #submit: Submit;
	readonly #close: (values: FrameComposed | null) => void;

	constructor(
		readonly spec: FrameCompose,
		submit: Submit,
		close: (values: FrameComposed | null) => void,
	) {
		this.#submit = submit;
		this.#close = close;
		this.title = spec.title?.value ?? "";
		this.fields = Object.fromEntries(spec.fields.map((field) => [field.name, field.value]));
		this.fragment = new Y.Doc().getXmlFragment("body");
		if (spec.body?.value.trim()) applyMarkdownToFragment(this.fragment, spec.body.value, "frame");
	}

	setField(name: string, value: string | boolean): void {
		this.fields = { ...this.fields, [name]: value };
		this.error = null;
	}

	setTitle(value: string): void {
		this.title = value;
		this.error = null;
	}

	/** What the sidebar holds now, as the frame gets it. */
	values(): FrameComposed {
		return { title: this.title.trim(), body: this.spec.body ? fragmentToMarkdown(this.fragment).trim() : "", fields: { ...this.fields } };
	}

	async submit(): Promise<void> {
		if (this.busy) return;
		if (this.uploading) {
			this.error = "Wait for the files to finish uploading.";
			return;
		}
		this.busy = true;
		this.error = null;
		const values = this.values();
		try {
			const error = await this.#submit(values);
			if (error) this.error = error;
			else this.#close(values);
		} catch (err) {
			this.error = (err as Error)?.message || "That did not work. Try again.";
		} finally {
			this.busy = false;
		}
	}

	cancel(): void {
		if (!this.busy) this.#close(null);
	}

	/** Counts an upload in and out, so a submit waits for it. */
	async track<T>(work: Promise<T>): Promise<T> {
		this.uploading++;
		try {
			return await work;
		} finally {
			this.uploading--;
		}
	}
}

type DocRow = { id: string; title: string };

/** The compose sidebars of the frames of one view slot: at most one open at a time. */
export class FrameComposer {
	current = $state.raw<FrameComposeDraft | null>(null);
	/** The workspace's docs, for `@` and `/`: read when the picker first opens. */
	#docs = $state.raw<DocRow[]>([]);
	#loading = $state(false);
	#loaded = false;
	#release: (() => void) | null = null;

	readonly files: EditorFiles;
	readonly references: EditorReferences;

	constructor(readonly workspaceId: string) {
		const self = this;
		this.files = {
			url: (path) => workspaceFileHref(workspaceId, path),
			upload: (file, onProgress) => {
				const work = uploadFile(workspaceId, file, { purpose: "attachments", onProgress });
				return self.current ? self.current.track(work) : work;
			},
			failed: (name, err) => toasts.show(`${name} did not upload: ${(err as Error)?.message || "it failed"}`, "error"),
		};
		this.references = {
			show: (ref) => this.#show(ref),
			open: (ref) => this.#open(ref),
			options: (scope) => this.options(scope),
			get loading() {
				return self.#loading;
			},
			picking: (open) => {
				if (open) void this.#load();
			},
			pick: async (option: ReferenceOption) => option.ref,
			failed: (err) => toasts.show((err as Error)?.message || "That could not be put in.", "error"),
		};
	}

	/** Opens a sidebar for a frame (`FrameApi.compose`). */
	compose(spec: FrameCompose, submit: Submit, signal: AbortSignal): Promise<FrameComposed | null> {
		if (this.current) return Promise.reject(new Error("A sidebar is already open."));
		if (signal.aborted) return Promise.resolve(null);
		return new Promise((resolve) => {
			const close = (values: FrameComposed | null) => {
				if (this.current !== draft) return;
				this.current = null;
				this.#release?.();
				this.#release = null;
				resolve(values);
			};
			const draft = new FrameComposeDraft(spec, submit, close);
			signal.addEventListener("abort", () => close(null), { once: true });
			// The workspace's repositories and projects, followed while it is open.
			this.#release = sourcesOf(this.workspaceId).use();
			this.current = draft;
		});
	}

	/** What `@` and `/` offer: docs, projects and repositories of the workspace. */
	options(scope: ReferenceScope): ReferenceOption[] {
		const sources = sourcesOf(this.workspaceId);
		const docs = (): ReferenceOption[] => this.#docs.map((doc) => ({ id: `doc:${doc.id}`, kind: "doc", title: doc.title, group: "Docs", ref: { kind: "doc", target: doc.id, title: doc.title } }));
		const projects = (): ReferenceOption[] =>
			sources.containers.map((c) => ({ id: `project:${c.id}`, kind: "project", title: c.title || "Project", meta: c.status, group: "Projects", ref: { kind: "project", target: c.id, title: c.title || "Project" } }));
		const repos = (): ReferenceOption[] =>
			sources.repos.map((m) => ({ id: `repo:${m.repo.id}`, kind: "repo", title: m.repo.fullName, meta: m.branch || m.repo.defaultBranch, group: "Repositories", ref: { kind: "repo", target: m.repo.slug, title: m.repo.fullName } }));
		if (scope === "repo") return repos();
		if (scope === "kind:doc") return docs();
		if (scope === "kind:project") return projects();
		if (scope === "any" || scope === "block") return [...docs(), ...projects(), ...repos()];
		return [];
	}

	#show(ref: Reference): ReferenceShown {
		if (ref.kind === "doc") {
			const doc = this.#docs.find((d) => d.id === ref.target);
			return { kind: "doc", title: doc?.title || ref.title || "Doc", label: "Doc" };
		}
		if (ref.kind === "project") {
			const project = sourcesOf(this.workspaceId).containers.find((c) => c.id === ref.target);
			return { kind: "project", title: project?.title || ref.title || "Project", label: "Project", ...(project ? { meta: project.status } : {}) };
		}
		return plainReference(ref, this.files);
	}

	/** A reference pressed in the sidebar: files and links open in a new tab; the rest would leave what is being written. */
	#open(ref: Reference): void {
		if (ref.kind === "image" || ref.kind === "file") window.open(this.files.url(ref.target), "_blank", "noopener,noreferrer");
		else if (ref.kind === "link") window.open(ref.target, "_blank", "noopener,noreferrer");
	}

	async #load(): Promise<void> {
		if (this.#loaded || this.#loading) return;
		this.#loading = true;
		try {
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/entities", { params: { path: { ws: this.workspaceId }, query: { kind: "doc", limit: 200 } } }));
			this.#docs = found.entities.flatMap((e) => {
				const id = e.id.startsWith("doc:") ? e.id.slice(4) : null;
				const title = (e.components.Title?.data as { text?: string } | undefined)?.text || "Untitled";
				return id ? [{ id, title }] : [];
			});
			this.#loaded = true;
		} catch {
			// The picker still offers projects and repositories.
		} finally {
			this.#loading = false;
		}
	}
}
