/**
 * How attachments inside a note are drawn in the editor, and what "open"
 * means for one. The nodes themselves (and their markdown form) are in the
 * shared schema; this is only the browser side.
 */
import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import type { NodeView } from "@tiptap/pm/view";
import { mount, unmount } from "svelte";
import { baseName, isWebUrl, isWorkspacePath, notePath } from "@yard/shared/doc";
import { NoteAttachment } from "@yard/shared/ui";
import { goto } from "$app/navigation";
import type { GithubLinks } from "#lib/github/links.svelte.ts";

/** What the editor needs from its host to show and add workspace files. */
export interface EditorFiles {
	/** URL the browser can load a workspace file from. */
	url(path: string): string;
	/** Uploads a file into the workspace and resolves to its path there. */
	upload(file: File, onProgress?: (fraction: number) => void): Promise<{ path: string; size: number }>;
	/** An upload did not work. */
	failed?(name: string, error: unknown): void;
	/**
	 * Where a repository file a `code` reference names opens from here: a project's worktree of it, else the
	 * workspace's read-only clone. `known` is false when neither is attached here. Absent where nothing opens.
	 */
	codeHref?(repo: string, path: string, line?: number): { href: string; known: boolean };
	/** Links to the workspace's repositories on GitHub: drawn as chips, with a card on hover. Absent where there are none. */
	github?: GithubLinks;
	/** Where a GitHub link to a file of the workspace's repositories opens here, or null to open it on GitHub. */
	githubInApp?(url: string): string | null;
}

export function formatSize(bytes: unknown): string {
	if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const kindLabel = (name: string): string => (name.includes(".") ? (name.split(".").pop() ?? "") : "").toUpperCase().slice(0, 8) || "FILE";
const shortUrl = (url: string): string => url.replace(/^https?:\/\//i, "").replace(/\/$/, "");

type CardProps = { kind: "image" | "file" | "link"; title: string; src?: string; meta?: string; compact: boolean };

/**
 * What a card shows for a node. The attributes were written by some browser
 * or parsed from a file an agent wrote: nothing in them is trusted. A path
 * that is not inside the workspace is shown as text and never turned into
 * an address.
 */
function cardProps(node: PmNode, files: EditorFiles | null, compact: boolean): CardProps {
	const attrs = node.attrs as Record<string, unknown>;
	const text = (value: unknown) => (typeof value === "string" ? value : "");
	if (node.type.name === "noteLink") {
		const url = text(attrs.url);
		return { kind: "link", title: text(attrs.title) || shortUrl(url) || "Link", meta: isWebUrl(url) ? shortUrl(url) : "Not a web address", compact };
	}
	const path = text(attrs.path);
	const valid = isWorkspacePath(path);
	const title = text(attrs.title) || (valid ? baseName(path) : "") || "Attachment";
	if (node.type.name === "noteImage") return { kind: "image", title, src: valid && files ? files.url(path) : undefined, meta: valid ? path : "Not a file in this workspace", compact };
	return { kind: "file", title, meta: valid ? [kindLabel(title), formatSize(attrs.size)].filter(Boolean).join(" · ") : "Not a file in this workspace", compact };
}

class AttachmentView implements NodeView {
	readonly dom: HTMLElement;
	readonly #type: string;
	readonly #files: () => EditorFiles | null;
	#props = $state<CardProps>({ kind: "file", title: "", compact: false });
	readonly #card: Record<string, unknown>;

	constructor(node: PmNode, files: () => EditorFiles | null, compact: boolean) {
		this.#type = node.type.name;
		this.#files = files;
		this.dom = document.createElement("div");
		this.dom.className = "note-attachment";
		this.dom.contentEditable = "false";
		this.dom.dataset.attachment = node.type.name;
		Object.assign(this.#props, cardProps(node, files(), compact));
		this.#card = mount(NoteAttachment, { target: this.dom, props: this.#props });
	}

	update(node: PmNode): boolean {
		if (node.type.name !== this.#type) return false;
		const next = cardProps(node, this.#files(), this.#props.compact);
		this.#props.kind = next.kind;
		this.#props.title = next.title;
		this.#props.src = next.src;
		this.#props.meta = next.meta;
		return true;
	}

	// The card is not the editor's to read or repair.
	ignoreMutation(): boolean {
		return true;
	}

	destroy(): void {
		void unmount(this.#card);
	}
}

/** Draws image, file and link nodes as cards. `files` is read whenever a card is drawn, so it may change. */
export const attachmentViews = (files: () => EditorFiles | null, compact: boolean) =>
	Extension.create({
		name: "attachmentViews",
		addProseMirrorPlugins() {
			const view = (node: PmNode) => new AttachmentView(node, files, compact);
			return [new Plugin({ props: { nodeViews: { noteImage: view, noteFile: view, noteLink: view } } })];
		},
	});

/**
 * Links inside text. The browser would resolve a path like `uploads/a.png`
 * against the app's own address, so it is never followed as written: a web
 * address opens in a new tab, a workspace path opens the file, anything else
 * does nothing. While text is being written a plain click places the caret;
 * Ctrl or Cmd opens.
 */
export const linkClicks = (files: () => EditorFiles | null) =>
	Extension.create({
		name: "linkClicks",
		addProseMirrorPlugins() {
			return [
				new Plugin({
					props: {
						handleDOMEvents: {
							click: (view, event) => {
								const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
								if (!link || !view.dom.contains(link)) return false;
								event.preventDefault();
								if (view.editable && !event.metaKey && !event.ctrlKey) return false;
								// The attribute as written: `link.href` is already resolved against the page.
								const href = link.getAttribute("href") ?? "";
								const path = notePath(href);
								// A file of the workspace's repositories opens in the app; ⌘/Ctrl-click opens it on GitHub.
								const inApp = !event.metaKey && !event.ctrlKey ? (files()?.githubInApp?.(href) ?? null) : null;
								files()?.github?.hide();
								if (inApp) void goto(inApp);
								else if (isWebUrl(href)) window.open(href, "_blank", "noopener,noreferrer");
								else if (isWorkspacePath(path) && files()) window.open(files()!.url(path), "_blank", "noopener,noreferrer");
								return true;
							},
						},
					},
				}),
			];
		},
	});

/** The node for a file that was just uploaded: an image shows itself, anything else is a file. */
export function attachmentFor(schema: PmNode["type"]["schema"], file: File, uploaded: { path: string; size: number }): PmNode | null {
	if (!isWorkspacePath(uploaded.path)) return null;
	const title = file.name || baseName(uploaded.path);
	if (file.type.startsWith("image/")) return schema.nodes.noteImage!.create({ path: uploaded.path, title });
	return schema.nodes.noteFile!.create({ path: uploaded.path, title, size: Number.isSafeInteger(uploaded.size) && uploaded.size >= 0 ? uploaded.size : null });
}

/** "Open" or "Download" on an attachment. Only workspace files and web addresses are ever opened. */
export function openAttachment(node: PmNode, files: EditorFiles | null): void {
	const attrs = node.attrs as Record<string, unknown>;
	if (node.type.name === "noteLink") {
		if (isWebUrl(attrs.url)) window.open(attrs.url, "_blank", "noopener,noreferrer");
		return;
	}
	if (!files || !isWorkspacePath(attrs.path)) return;
	const url = files.url(attrs.path);
	if (node.type.name === "noteImage") {
		window.open(url, "_blank", "noopener,noreferrer");
		return;
	}
	const link = document.createElement("a");
	link.href = url;
	link.download = typeof attrs.title === "string" && attrs.title ? attrs.title : baseName(attrs.path);
	link.rel = "noopener";
	link.click();
}
