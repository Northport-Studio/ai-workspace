/**
 * The short preview a file link in the chat shows while the pointer rests on
 * it: when it opens and closes, and the file it reads (once per file, again
 * after the directory changes). Drawn by `FilePeek` from `@yard/shared/ui`.
 */
import { SvelteMap } from "svelte/reactivity";
import type { FilePeekLine } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { formatBytes } from "@yard/shared";
import { escapeHtml } from "@yard/shared";
import { highlightLines, languageFor, splitLines } from "#lib/code/highlight.ts";
import { eventTouches, rawFileUrl, rootKey, rootLabel, rootQuery, type CodeRoot } from "#lib/code/roots.ts";
import { previewKind } from "#lib/files/preview-kind.ts";
import { hub } from "#lib/realtime/hub.ts";
import { linkTarget } from "./file-links.svelte.ts";
import type { FileTarget } from "./file-refs.ts";

/** Resting this long on a link opens the card; passing over it does not. */
const OPEN_MS = 500;
/** Time to move from the link onto the card. */
const CLOSE_MS = 150;
/** Lines shown above and below the line a link points at. */
const CONTEXT = 4;
/** Lines shown from the top when the link names no line. */
const HEAD = 8;
const MAX_CACHED = 60;

interface Entry {
	status: "loading" | "ready" | "binary" | "error";
	lines: string[];
	size: number;
	truncated: boolean;
	error: string | null;
}

const LOADING: Entry = { status: "loading", lines: [], size: 0, truncated: false, error: null };

export interface FilePeekView {
	name: string;
	location: string;
	meta?: string;
	status: Entry["status"];
	lines: FilePeekLine[];
	mark?: number;
	image?: string;
	error?: string;
}

export class FilePeek {
	/** The link the card is open for. */
	anchor = $state<HTMLElement | null>(null);
	target = $state.raw<FileTarget | null>(null);
	/** The root of a file row's file (`hoverFile`); null for a link, whose root comes from the chat. */
	#fixed = $state.raw<CodeRoot | null>(null);

	readonly #files = new SvelteMap<string, Entry>();
	/** Highlighted excerpts by file and first line. */
	readonly #highlighted = new SvelteMap<string, string[]>();
	readonly #inFlight = new Set<string>();
	#pending: HTMLElement | null = null;
	#openTimer: ReturnType<typeof setTimeout> | undefined;
	#closeTimer: ReturnType<typeof setTimeout> | undefined;
	#off: (() => void) | null = null;

	constructor(
		readonly workspaceId: string,
		/** The chat's container slug, or null for the workspace chat. */
		readonly container: string | null,
	) {}

	/** The pointer came onto a file link. */
	hover(anchor: HTMLElement): void {
		clearTimeout(this.#closeTimer);
		if (anchor === this.anchor || anchor === this.#pending) return;
		clearTimeout(this.#openTimer);
		this.#pending = anchor;
		this.#openTimer = setTimeout(() => this.#show(anchor), OPEN_MS);
	}

	/** The pointer came onto a row of a file tree (the Files panel): its file, in `root`, opens after the same wait. */
	hoverFile(anchor: HTMLElement, root: CodeRoot, path: string): void {
		clearTimeout(this.#closeTimer);
		if (anchor === this.anchor || anchor === this.#pending) return;
		clearTimeout(this.#openTimer);
		this.#pending = anchor;
		this.#openTimer = setTimeout(() => {
			this.#pending = null;
			if (!anchor.isConnected) return this.hide();
			this.#fixed = root;
			this.target = { root: "", path };
			this.anchor = anchor;
		}, OPEN_MS);
	}

	/** A file link got keyboard focus: no wait. */
	focus(anchor: HTMLElement): void {
		clearTimeout(this.#openTimer);
		clearTimeout(this.#closeTimer);
		this.#show(anchor);
	}

	/** The pointer left the link or the card. */
	leave(): void {
		clearTimeout(this.#openTimer);
		this.#pending = null;
		clearTimeout(this.#closeTimer);
		if (this.anchor) this.#closeTimer = setTimeout(() => this.hide(), CLOSE_MS);
	}

	/** The pointer is on the card: it stays. */
	keep(): void {
		clearTimeout(this.#closeTimer);
	}

	hide(): void {
		clearTimeout(this.#openTimer);
		clearTimeout(this.#closeTimer);
		this.#pending = null;
		this.anchor = null;
		this.target = null;
		this.#fixed = null;
	}

	dispose(): void {
		this.hide();
		this.#off?.();
		this.#off = null;
	}

	#show(anchor: HTMLElement): void {
		this.#pending = null;
		const target = anchor.isConnected ? linkTarget(anchor.getAttribute("href") ?? "") : null;
		if (!target) return this.hide();
		this.#fixed = null;
		this.target = target;
		this.anchor = anchor;
	}

	#root(target: FileTarget): CodeRoot {
		if (this.#fixed) return this.#fixed;
		const container = this.container;
		if (target.root === "" || !container) return container ? { scope: "container", container } : { scope: "workspace" };
		return { scope: "worktree", container, repo: target.root };
	}

	/** What the card shows, or null while it is closed. Read it in the template: it fills in when the file arrives. */
	get view(): FilePeekView | null {
		const target = this.target;
		const anchor = this.anchor;
		if (!target || !anchor) return null;
		const root = this.#root(target);
		const key = `${rootKey(root)}\n${target.path}`;
		const slash = target.path.lastIndexOf("/");
		const name = target.path.slice(slash + 1);
		const dir = slash > 0 ? target.path.slice(0, slash) : "";
		const location = dir ? `${rootLabel(root)}/${dir}` : rootLabel(root);
		const entry = this.#entry(key, root, target.path);
		const base = { name, location, mark: target.line };
		if (previewKind(target.path) === "image") {
			return { ...base, status: entry.status === "loading" ? "loading" : "binary", meta: entry.status === "loading" ? undefined : formatBytes(entry.size), lines: [], image: rawFileUrl(this.workspaceId, root, target.path) };
		}
		const meta = entry.status === "ready" || entry.status === "binary" ? [languageFor(target.path), entry.status === "ready" ? `${entry.lines.length}${entry.truncated ? "+" : ""} lines` : null, formatBytes(entry.size)].filter(Boolean).join(", ") : undefined;
		if (entry.status !== "ready") return { ...base, status: entry.status, meta, lines: [], error: entry.error ?? undefined };
		const total = entry.lines.length;
		const mark = target.line && target.line <= total ? target.line : undefined;
		const from = mark ? Math.max(1, mark - CONTEXT) : 1;
		const to = Math.min(total, mark ? mark + CONTEXT : HEAD);
		const excerpt = entry.lines.slice(from - 1, to);
		const lit = this.#excerpt(`${key}\n${from}`, excerpt, target.path);
		return { ...base, mark, status: "ready", meta, lines: excerpt.map((line, i) => ({ n: from + i, html: lit?.[i] ?? escapeHtml(line) })) };
	}

	#entry(key: string, root: CodeRoot, path: string): Entry {
		const hit = this.#files.get(key);
		if (hit) return hit;
		// Not loaded yet: start outside the current read.
		queueMicrotask(() => void this.#load(key, root, path));
		return LOADING;
	}

	async #load(key: string, root: CodeRoot, path: string): Promise<void> {
		if (this.#inFlight.has(key) || this.#files.has(key)) return;
		this.#inFlight.add(key);
		this.#watch();
		try {
			const file = await unwrap(api.GET("/v1/workspaces/{ws}/fs/file", { params: { path: { ws: this.workspaceId }, query: { ...rootQuery(root), path } } }));
			this.#remember(key, { status: file.binary ? "binary" : "ready", lines: file.binary ? [] : splitLines(file.content), size: file.size, truncated: file.truncated, error: null });
		} catch (err) {
			this.#remember(key, { ...LOADING, status: "error", error: (err as Error)?.message || "Could not read the file." });
		} finally {
			this.#inFlight.delete(key);
		}
	}

	#remember(key: string, entry: Entry): void {
		if (this.#files.size >= MAX_CACHED && !this.#files.has(key)) this.#forget(this.#files.keys().next().value!);
		this.#files.set(key, entry);
	}

	#forget(key: string): void {
		this.#files.delete(key);
		for (const lit of [...this.#highlighted.keys()]) if (lit.startsWith(`${key}\n`)) this.#highlighted.delete(lit);
	}

	/** Only the lines on the card are highlighted, so a long file costs no more than a short one. */
	#excerpt(key: string, lines: string[], path: string): string[] | null {
		const hit = this.#highlighted.get(key);
		if (hit) return hit;
		if (!languageFor(path)) return null;
		queueMicrotask(() => {
			if (this.#highlighted.has(key)) return;
			void highlightLines(lines.join("\n"), path).then((lit) => this.#highlighted.set(key, lit));
		});
		return null;
	}

	/** A change in a directory makes its files load again the next time they are shown. */
	#watch(): void {
		this.#off ??= hub.subscribe(`ws:${this.workspaceId}`, (event) => {
			if (event.name !== "fs.changed" && event.name !== "git.changed") return;
			for (const key of [...this.#files.keys()]) {
				const root = this.#rootOfKey(key);
				if (root && eventTouches(root, event.payload)) this.#forget(key);
			}
		});
	}

	#rootOfKey(key: string): CodeRoot | null {
		const [scope, container, repo] = key.slice(0, key.indexOf("\n")).split(":");
		if (scope !== "workspace" && scope !== "container" && scope !== "worktree") return null;
		return { scope, ...(container ? { container } : {}), ...(repo ? { repo } : {}) };
	}
}
