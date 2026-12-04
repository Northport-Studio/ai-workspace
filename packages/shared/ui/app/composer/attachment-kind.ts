/**
 * What kind of file an attachment of a prompt box is, from its MIME type and then its name, and the short note a chip
 * shows after the name (`CSV · 12 KB`). Shared by the composers' upload loop (which makes the preview) and the chips.
 */

/** `image` has a thumbnail, `video` a first frame, `text` its first lines; `pdf` and `other` an icon. */
export type AttachmentKind = "image" | "video" | "text" | "pdf" | "other";

/** Pictures every browser decodes. HEIC, TIFF and SVG are not drawn as a thumbnail. */
const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp"]);
const VIDEO_EXT = new Set(["mp4", "webm", "mov", "m4v", "ogv"]);
const TEXT_EXT = new Set([
	"txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "yaml", "yml", "toml", "xml", "html", "htm", "css", "scss", "log", "ini", "env", "sql", "sh", "bash", "zsh",
	"js", "mjs", "cjs", "jsx", "ts", "tsx", "svelte", "vue", "py", "rb", "go", "rs", "java", "kt", "swift", "c", "h", "cc", "cpp", "hpp", "cs", "php", "lua", "r", "dart", "scala", "ex", "exs", "graphql", "proto", "diff", "patch",
]);
const TEXT_MIME = /^(text\/|application\/(json|x-ndjson|xml|yaml|x-yaml|toml|javascript|typescript|x-sh|sql|graphql))/;

/** The extension of a file name, lower case, without the dot: "" when there is none. */
export function extensionOf(name: string): string {
	const base = name.split("/").pop() ?? name;
	const dot = base.lastIndexOf(".");
	return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

/** The kind of a file from its MIME type (when the browser gave one), else from its extension. */
export function attachmentKind(name: string, mime = ""): AttachmentKind {
	const ext = extensionOf(name);
	const type = mime.toLowerCase();
	if (type.startsWith("image/")) return IMAGE_EXT.has(type.slice(6).replace("jpeg", "jpg")) || IMAGE_EXT.has(ext) ? "image" : "other";
	if (type.startsWith("video/")) return "video";
	if (type === "application/pdf") return "pdf";
	if (TEXT_MIME.test(type) && type !== "text/rtf") return "text";
	if (IMAGE_EXT.has(ext)) return "image";
	if (VIDEO_EXT.has(ext)) return "video";
	if (ext === "pdf") return "pdf";
	if (TEXT_EXT.has(ext)) return "text";
	return "other";
}

/** A size in bytes as people read it: `812 B`, `12 KB`, `3.4 MB`. */
export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	const units = ["KB", "MB", "GB", "TB"];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return `${value < 10 ? value.toFixed(1).replace(/\.0$/, "") : Math.round(value)} ${units[unit]}`;
}

/** What a chip says after the name: the extension and the size, `CSV · 12 KB` (either may be missing). */
export function attachmentNote(name: string, size?: number): string {
	return [extensionOf(name).toUpperCase(), size !== undefined ? formatBytes(size) : ""].filter(Boolean).join(" · ");
}

/** One attachment of a draft as the composer draws it (`ComposerAttachment`). */
export interface AttachmentItem {
	id: string;
	name: string;
	/** Upload progress 0–1; omit once the file is uploaded. */
	progress?: number;
	/** Why it did not go up: "Too large: 212 MB, 50 MB max", "Upload stopped". It stays out of the message. */
	error?: string;
	/** A picture of it: a picture's own (object URL or workspace address), or a video's first frame. It shows as a tile. */
	thumb?: string;
	/** What it is; left out, a chip with a paperclip. */
	kind?: AttachmentKind;
	/** Bytes, when known. */
	size?: number;
	/** A text file's first lines, shown on hover or focus. */
	excerpt?: string;
	/** Where it is in the workspace once it is there. */
	path?: string;
}
