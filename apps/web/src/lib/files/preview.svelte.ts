/**
 * Previews of files on a canvas: what kind of preview a file gets, and the
 * text of the ones that are read (Markdown, plain text, code). Text is read
 * from the file's raw URL, at most the first 64 KB, once a block showing it
 * is on screen; it is read again when the runner says the file changed.
 * What was read stays here for the rest of the session, so a runner that
 * goes away leaves the last preview on screen. Media and PDFs are not read
 * here: the browser loads them from the URL itself (a PDF through a blob, see
 * `loadPdf`).
 */
import { SvelteMap } from "svelte/reactivity";
import { highlightFences, renderMarkdown } from "#lib/chat/markdown.ts";
import { highlightLines } from "#lib/code/highlight.ts";
import { hub } from "#lib/realtime/hub.ts";
import { decodeHead, workspaceUrlFor, looksBinary, PDF_PREVIEW_BYTES, TEXT_PREVIEW_BYTES, type PreviewKind } from "./preview-kind.ts";

export { isTextual, mayBeText, previewKind, type PreviewKind } from "./preview-kind.ts";

const MAX_ENTRIES = 120;

export interface TextPreview {
	/** `loading` the first time; a re-read keeps what was there and sets `refreshing`. */
	status: "loading" | "ready" | "binary" | "error";
	text: string;
	/** Only the first 64 KB were read. */
	truncated: boolean;
	/** Markdown as sanitised HTML (raw HTML in the source is escaped; only images inside the workspace are drawn). */
	html?: string;
	/** Code as highlighted HTML, one string per line. */
	lines?: string[];
	/** Why it could not be read: `runner_offline`, `not_found`, … */
	error?: string;
	refreshing?: boolean;
}

/** Reads the first `limit` bytes of a response and stops the rest from coming. */
async function readHead(response: Response, limit: number): Promise<{ bytes: Uint8Array; truncated: boolean }> {
	const reader = response.body?.getReader();
	if (!reader) {
		const all = new Uint8Array(await response.arrayBuffer());
		return { bytes: all.subarray(0, limit), truncated: all.length > limit };
	}
	const chunks: Uint8Array[] = [];
	let size = 0;
	let truncated = false;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		size += value.length;
		if (size > limit) {
			truncated = true;
			// The rest is not worth finishing.
			void reader.cancel().catch(() => {});
			break;
		}
	}
	const bytes = new Uint8Array(Math.min(size, limit));
	let at = 0;
	for (const chunk of chunks) {
		const part = chunk.subarray(0, bytes.length - at);
		bytes.set(part, at);
		at += part.length;
		if (at >= bytes.length) break;
	}
	return { bytes, truncated };
}

async function errorCode(response: Response): Promise<string> {
	try {
		const body = (await response.json()) as { code?: string };
		return body.code ?? `http_${response.status}`;
	} catch {
		return `http_${response.status}`;
	}
}

/** Reads a file as text, at most `limit` bytes, shaped for drawing. Never throws: what went wrong is its `error`. */
export async function readText(url: string, name: string, kind: PreviewKind, opts: { limit?: number; fresh?: boolean } = {}): Promise<TextPreview> {
	try {
		const response = await fetch(url, { credentials: "include", cache: opts.fresh ? "no-cache" : "default" });
		if (!response.ok) throw Object.assign(new Error("unreadable"), { code: await errorCode(response) });
		const { bytes, truncated } = await readHead(response, opts.limit ?? TEXT_PREVIEW_BYTES);
		if (looksBinary(bytes)) return { status: "binary", text: "", truncated: false };
		const text = decodeHead(bytes, truncated);
		const entry: TextPreview = { status: "ready", text, truncated };
		if (kind === "markdown") {
			await highlightFences(text);
			entry.html = renderMarkdown(text, { workspaceUrl: workspaceUrlFor(url) });
		}
		if (kind === "code") entry.lines = await highlightLines(text, name);
		return entry;
	} catch (err) {
		return { status: "error", text: "", truncated: false, error: (err as { code?: string }).code ?? "network" };
	}
}

/** The previews read in this tab, by file URL, and the files the runner said changed. */
class FilePreviews {
	readonly #text = new SvelteMap<string, TextPreview>();
	/** What a preview was read at: the file's version when the read started. */
	readonly #readAt = new Map<string, number>();
	readonly #inflight = new Map<string, Promise<void>>();
	/** Bumped for `<workspace>|<project>|<path>` each time the runner says that file changed. */
	readonly #versions = new SvelteMap<string, number>();
	readonly #watchers = new Map<string, { users: number; off: () => void }>();
	/** PDF bytes as blob URLs, by file URL and version. */
	readonly #pdfs = new SvelteMap<string, { url: string | null; error?: string }>();

	#key(workspaceId: string, container: string | null, path: string): string {
		return `${workspaceId}|${container ?? ""}|${path}`;
	}

	/** How many times the runner said this file changed since the page opened (0: never). Read reactively. */
	version(workspaceId: string, container: string | null, path: string): number {
		return this.#versions.get(this.#key(workspaceId, container, path)) ?? 0;
	}

	/** Follows `fs.changed` for a workspace while something shows a preview of one of its files. Returns the release. */
	watch(workspaceId: string): () => void {
		let watcher = this.#watchers.get(workspaceId);
		if (!watcher) {
			const off = hub.subscribe(`ws:${workspaceId}`, (event) => {
				if (event.name !== "fs.changed") return;
				const payload = (event.payload ?? {}) as { container?: string | null; paths?: string[] };
				for (const path of payload.paths ?? []) {
					const key = this.#key(workspaceId, payload.container ?? null, path.replace(/^\/+/, ""));
					this.#versions.set(key, (this.#versions.get(key) ?? 0) + 1);
				}
			});
			watcher = { users: 0, off };
			this.#watchers.set(workspaceId, watcher);
		}
		watcher.users++;
		let released = false;
		return () => {
			if (released) return;
			released = true;
			const current = this.#watchers.get(workspaceId);
			if (!current || --current.users > 0) return;
			current.off();
			this.#watchers.delete(workspaceId);
		};
	}

	/** The text preview read for this URL, if any. Read reactively. */
	text(url: string): TextPreview | undefined {
		return this.#text.get(url);
	}

	/**
	 * Reads the head of the file at `url` unless it was already read at this
	 * version. `name` decides how it is shown. A failed read keeps whatever was
	 * read before (the runner went away: the last preview stays).
	 */
	load(url: string, name: string, kind: PreviewKind, version: number): void {
		if (this.#inflight.has(url)) return;
		const known = this.#text.get(url);
		// Read (or tried) at this version already.
		if (known && this.#readAt.get(url) === version) return;
		this.#readAt.set(url, version);
		this.#text.set(url, known ? { ...known, refreshing: true } : { status: "loading", text: "", truncated: false });
		const run = this.#read(url, name, kind, version > 0).finally(() => this.#inflight.delete(url));
		this.#inflight.set(url, run);
		this.#trim();
	}

	/** Reads a preview again although its version did not change (the runner came back after a failed read). */
	retry(url: string, name: string, kind: PreviewKind, version: number): void {
		const known = this.#text.get(url);
		if (!known || (known.status !== "error" && !known.error) || this.#inflight.has(url)) return;
		this.#readAt.delete(url);
		this.load(url, name, kind, version);
	}

	async #read(url: string, name: string, kind: PreviewKind, fresh: boolean): Promise<void> {
		const before = this.#text.get(url);
		try {
			const response = await fetch(url, { credentials: "include", cache: fresh ? "no-cache" : "default" });
			if (!response.ok) throw Object.assign(new Error("unreadable"), { code: await errorCode(response) });
			const { bytes, truncated } = await readHead(response, TEXT_PREVIEW_BYTES);
			if (looksBinary(bytes)) {
				this.#text.set(url, { status: "binary", text: "", truncated: false });
				return;
			}
			const text = decodeHead(bytes, truncated);
			const shown: PreviewKind = kind === "other" ? "text" : kind;
			const entry: TextPreview = { status: "ready", text, truncated };
			if (shown === "markdown") entry.html = renderMarkdown(text, { workspaceUrl: workspaceUrlFor(url) });
			if (shown === "code") entry.lines = await highlightLines(text, name);
			this.#text.set(url, entry);
			// Fenced code in Markdown is highlighted once its grammars have loaded.
			if (shown === "markdown" && (await highlightFences(text)) && this.#text.get(url) === entry) this.#text.set(url, { ...entry, html: renderMarkdown(text, { workspaceUrl: workspaceUrlFor(url) }) });
		} catch (err) {
			const code = (err as { code?: string }).code ?? "network";
			// What was read before stays; it only says it is out of date.
			if (before && before.status !== "loading" && before.status !== "error") this.#text.set(url, { ...before, refreshing: false, error: code });
			else this.#text.set(url, { status: "error", text: "", truncated: false, error: code });
		}
	}

	/** The PDF read for this URL at this version: a blob URL once it is there. Read reactively. */
	pdf(url: string, version: number): { url: string | null; error?: string } | undefined {
		const current = this.#pdfs.get(`${url}#${version}`);
		if (current?.url) return current;
		// An older copy is better than nothing while the new one is read, or when it cannot be.
		return [...this.#pdfs].find(([key, entry]) => key.startsWith(`${url}#`) && entry.url)?.[1] ?? current;
	}

	/**
	 * Reads a PDF into a blob URL on this page's origin, for the browser's own
	 * viewer. The API serves files with `Content-Security-Policy: sandbox`, and
	 * a sandboxed document may not run the viewer, so the bytes are fetched and
	 * shown from a blob typed `application/pdf` (whatever the file says it is),
	 * and only when they start like a PDF.
	 */
	loadPdf(url: string, version: number): void {
		const key = `${url}#${version}`;
		if (this.#pdfs.has(key)) return;
		this.#pdfs.set(key, { url: null });
		void (async () => {
			try {
				const response = await fetch(url, { credentials: "include", cache: version > 0 ? "no-cache" : "default" });
				if (!response.ok) throw Object.assign(new Error("unreadable"), { code: await errorCode(response) });
				const bytes = new Uint8Array(await response.arrayBuffer());
				if (bytes.length > PDF_PREVIEW_BYTES) throw Object.assign(new Error("too large"), { code: "too_large" });
				if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw Object.assign(new Error("not a pdf"), { code: "not_pdf" });
				const blob = new Blob([bytes], { type: "application/pdf" });
				// The bytes of an older version are let go.
				for (const [other, entry] of [...this.#pdfs]) {
					if (other === key || !other.startsWith(`${url}#`)) continue;
					if (entry.url) URL.revokeObjectURL(entry.url);
					this.#pdfs.delete(other);
				}
				this.#pdfs.set(key, { url: URL.createObjectURL(blob) });
			} catch (err) {
				this.#pdfs.set(key, { url: null, error: (err as { code?: string }).code ?? "network" });
			}
		})();
	}

	/** Forgets a PDF that could not be read, so asking again tries again. */
	forgetPdf(url: string, version: number): void {
		const key = `${url}#${version}`;
		if (this.#pdfs.get(key)?.error) this.#pdfs.delete(key);
	}

	#trim(): void {
		while (this.#text.size > MAX_ENTRIES) {
			const oldest = this.#text.keys().next().value;
			if (oldest === undefined) break;
			this.#text.delete(oldest);
			this.#readAt.delete(oldest);
		}
	}
}

export const previews = new FilePreviews();

/** Adds the version to a file URL once the file has changed, so the browser does not show its cached copy. */
export const versioned = (url: string, version: number): string => (version > 0 ? `${url}${url.includes("?") ? "&" : "?"}v=${version}` : url);

/** Svelte action: calls `onvisible` once, the first time the element comes near the screen. */
export function onScreen(node: Element, onvisible: () => void) {
	if (typeof IntersectionObserver === "undefined") {
		onvisible();
		return {};
	}
	let fired = false;
	const observer = new IntersectionObserver(
		(entries) => {
			if (fired || !entries.some((entry) => entry.isIntersecting)) return;
			fired = true;
			observer.disconnect();
			onvisible();
		},
		{ rootMargin: "200px" },
	);
	observer.observe(node);
	return {
		destroy() {
			observer.disconnect();
		},
	};
}
