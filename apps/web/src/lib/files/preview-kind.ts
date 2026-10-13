/**
 * What kind of preview a file gets on a canvas, and how the head of a text
 * file is told apart from binary bytes. No state: `preview.svelte.ts` reads
 * the files.
 */
import { isWorkspacePath } from "@yard/shared/doc";
import { languageFor } from "#lib/code/highlight.ts";

export type PreviewKind = "markdown" | "text" | "code" | "image" | "video" | "audio" | "pdf" | "other";

/** How much of a text file is read for its preview. */
export const TEXT_PREVIEW_BYTES = 64 * 1024;
/** PDFs larger than this are not previewed: the card offers a download instead. */
export const PDF_PREVIEW_BYTES = 25 * 1024 * 1024;

const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico"]);
const VIDEO = new Set(["mp4", "m4v", "webm", "ogv", "mov"]);
const AUDIO = new Set(["mp3", "wav", "ogg", "oga", "opus", "m4a", "aac", "flac", "weba"]);
const MARKDOWN = new Set(["md", "markdown", "mdx", "mdown", "mkd"]);
const TEXT = new Set(["txt", "text", "log", "csv", "tsv", "rst", "adoc", "org", "tex", "srt", "vtt", "nfo", "out"]);
/** Plain text by name, where there is no extension to go by. */
const TEXT_NAMES = new Set(["readme", "license", "licence", "copying", "authors", "changelog", "notice", "todo", "codeowners"]);
/** Never worth reading as text: archives, office documents, executables, fonts, databases. */
const BINARY = new Set([
	"zip", "gz", "tgz", "bz2", "xz", "7z", "rar", "tar", "zst", "jar", "war", "apk", "ipa", "dmg", "iso", "img", "exe", "dll", "so", "dylib", "bin", "o", "a", "class", "wasm", "pyc",
	"doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "key", "pages", "numbers", "rtf", "epub",
	"ttf", "otf", "woff", "woff2", "eot", "psd", "ai", "sketch", "fig", "heic", "tif", "tiff", "raw", "cr2", "nef",
	"sqlite", "db", "parquet", "avro", "pdf", "mkv", "avi", "wmv", "flv", "mid", "midi",
]);

const extensionOf = (name: string): string => {
	const base = (name.split(/[\\/]/).pop() ?? "").toLowerCase();
	const dot = base.lastIndexOf(".");
	return dot > 0 ? base.slice(dot + 1) : "";
};

/**
 * What a file is shown as on a canvas, by its name (and its media type when
 * the upload knew one). HTML, XML and SVG are code: never rendered.
 */
export function previewKind(name: string, mime?: string): PreviewKind {
	const ext = extensionOf(name);
	const base = (name.split(/[\\/]/).pop() ?? "").toLowerCase();
	if (ext === "pdf" || mime === "application/pdf") return "pdf";
	if (MARKDOWN.has(ext)) return "markdown";
	// Markup is code: an HTML file is read, never run.
	if (languageFor(name)) return "code";
	if (IMAGE.has(ext)) return "image";
	if (VIDEO.has(ext)) return "video";
	if (AUDIO.has(ext)) return "audio";
	if (TEXT.has(ext) || TEXT_NAMES.has(base) || (!ext && TEXT_NAMES.has(base.split(".")[0] ?? ""))) return "text";
	if (BINARY.has(ext)) return "other";
	if (mime) {
		if (mime.startsWith("image/") && mime !== "image/svg+xml") return "image";
		if (mime.startsWith("video/")) return "video";
		if (mime.startsWith("audio/")) return "audio";
		if (mime.startsWith("text/") || mime === "application/json") return "text";
	}
	return "other";
}

/** Kinds whose preview is the file's text. */
export const isTextual = (kind: PreviewKind): boolean => kind === "markdown" || kind === "text" || kind === "code";
/** A file of unknown kind is read once to see whether it is text after all (an extension-less script, a `.conf`). */
export const mayBeText = (name: string, mime?: string): boolean => {
	const ext = extensionOf(name);
	return previewKind(name, mime) === "other" && !BINARY.has(ext) && (!mime || mime.startsWith("text/"));
};

/** Whether these bytes look like text: no NUL bytes, and hardly anything that is not UTF-8. */
export function looksBinary(bytes: Uint8Array): boolean {
	const sample = bytes.subarray(0, 8192);
	if (sample.includes(0)) return true;
	const text = new TextDecoder("utf-8", { fatal: false }).decode(sample);
	let bad = 0;
	for (const char of text) if (char === "�") bad++;
	// A cut through the last character of the sample is not a sign of anything.
	return bad > 4 && bad / Math.max(1, text.length) > 0.02;
}

/** Decodes what was read, dropping a character that the cut at 64 KB split in two. */
export function decodeHead(bytes: Uint8Array, truncated: boolean): string {
	let end = bytes.length;
	if (truncated) {
		// Back up over continuation bytes to the start of the last character, and drop it if it is incomplete.
		let start = end - 1;
		while (start > 0 && start > end - 4 && (bytes[start]! & 0xc0) === 0x80) start--;
		const lead = bytes[start]!;
		const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
		if (end - start < need) end = start;
	}
	return new TextDecoder("utf-8").decode(bytes.subarray(0, end)).replace(/^﻿/, "");
}

/** `src` read from `dir` (a folder's parts), or null when it climbs out of the root. */
function joinPath(dir: readonly string[], src: string): string | null {
	const parts = [...dir];
	for (const part of src.split(/[?#]/)[0]!.split("/")) {
		if (part === "" || part === ".") continue;
		if (part !== "..") parts.push(part);
		else if (!parts.pop()) return null;
	}
	return parts.join("/");
}

/**
 * The path a relative image or link in a Markdown file names, inside the file's root. It is read from the file's
 * directory (`../uploads/a.png` beside `canvas/note.md` is `uploads/a.png`). A file under `.yard/` (the project's
 * report) is written by an agent told to write paths from the task directory, so its paths are read from the root.
 * Given `exists` (the files of the root), a path that is not a file from the file's directory is read from the root
 * when it is a file there. Null for anything that is not a file inside the root (a web address, a path that climbs
 * out).
 */
export function markdownPath(file: string, src: string, exists?: (path: string) => boolean): string | null {
	if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith("/")) return null;
	const dir = file.split("/").slice(0, -1);
	const fromRoot = joinPath([], src);
	const path = dir[0] === ".yard" ? fromRoot : joinPath(dir, src);
	const found = path && exists && !exists(path) && fromRoot && exists(fromRoot) ? fromRoot : path;
	return found && isWorkspacePath(found) ? found : null;
}

/**
 * Where the images and linked files of a Markdown file load from. Its own address names it by a `path` parameter;
 * a relative path is resolved by `markdownPath` and loads from the same address with that path. Anything that is
 * not a file inside the workspace (a web address, a path that climbs out) is left as written.
 */
export function workspaceUrlFor(fileUrl: string, exists?: (path: string) => boolean): (src: string) => string | null {
	return (src) => {
		if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith("/")) return null;
		let url: URL;
		try {
			url = new URL(fileUrl, globalThis.location?.href);
		} catch {
			return null;
		}
		const file = url.searchParams.get("path");
		if (!file) return null;
		const path = markdownPath(file, src, exists);
		if (!path) return null;
		url.searchParams.set("path", path);
		return url.href;
	};
}
