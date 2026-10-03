/**
 * The preview of one file block, for the block on the canvas and for its
 * expanded view: what kind it is, where its media load from, and its text.
 * Call during component setup; nothing is read until `observe`d element is
 * near the screen (or `eager` is set).
 */
import { untrack } from "svelte";
import type { CanvasState } from "#lib/canvas/canvas.svelte.ts";
import { isTextual, mayBeText, onScreen, previewKind, previews, versioned, type PreviewKind, type TextPreview } from "./preview.svelte.ts";

export interface FilePreviewInput {
	canvas: CanvasState;
	/** Path of the file under the canvas's directory; null while it is still uploading. */
	file: string | null;
	name: string;
	mime?: string;
	/** Read at once, without waiting to be on screen (the expanded view). */
	eager?: boolean;
}

export interface FilePreviewHandle {
	readonly kind: PreviewKind;
	/** Image, video, audio or PDF source. */
	readonly src: string | undefined;
	/** Text of a Markdown, text or code file; for a PDF that could not be read, the error. */
	readonly text: TextPreview | undefined;
	/** Svelte action: reading starts when the element comes near the screen. */
	readonly observe: (node: Element) => { destroy?: () => void };
	retry(): void;
}

export function useFilePreview(input: () => FilePreviewInput): FilePreviewHandle {
	let visible = $state(false);
	const current = $derived(input());
	const host = $derived(current.canvas.host);
	const kind = $derived(previewKind(current.name, current.mime));
	const reads = $derived(isTextual(kind) || mayBeText(current.name, current.mime));
	const url = $derived(current.file ? host.fileUrl(current.file) : undefined);
	const version = $derived(current.file ? previews.version(host.workspaceId, host.container, current.file) : 0);
	const wanted = $derived(visible || !!current.eager);

	$effect(() => previews.watch(host.workspaceId));
	$effect(() => {
		if (!wanted || !url) return;
		const at = version;
		untrack(() => {
			if (reads) previews.load(url, current.name, kind, at);
			else if (kind === "pdf") previews.loadPdf(url, at);
		});
	});
	// The runner came back: a preview that could not be read then is tried again.
	$effect(() => {
		if (current.canvas.offline || !wanted || !url) return;
		untrack(() => {
			if (reads) previews.retry(url, current.name, kind, version);
			else if (kind === "pdf") {
				previews.forgetPdf(url, version);
				previews.loadPdf(url, version);
			}
		});
	});

	const pdf = $derived(kind === "pdf" && url ? previews.pdf(url, version) : undefined);

	return {
		get kind() {
			return kind;
		},
		get src() {
			if (!url) return undefined;
			if (kind === "pdf") return pdf?.url ?? undefined;
			if (kind === "image" || kind === "video" || kind === "audio") return versioned(url, version);
			return undefined;
		},
		get text() {
			if (kind === "pdf") return pdf?.error ? ({ status: "error", text: "", truncated: false, error: pdf.error } satisfies TextPreview) : undefined;
			return url && reads ? previews.text(url) : undefined;
		},
		observe: (node: Element) =>
			onScreen(node, () => {
				visible = true;
			}),
		retry() {
			if (!url) return;
			if (kind === "pdf") {
				previews.forgetPdf(url, version);
				previews.loadPdf(url, version);
			} else previews.retry(url, current.name, kind, version);
		},
	};
}
