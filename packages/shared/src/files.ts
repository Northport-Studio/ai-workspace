/** How a workspace file is served: its content type by extension, and a safe name for a download. Shared by the API and a runner's direct endpoint. */
const MIME: Record<string, string> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	avif: "image/avif",
	svg: "image/svg+xml",
	pdf: "application/pdf",
	txt: "text/plain; charset=utf-8",
	md: "text/markdown; charset=utf-8",
	json: "application/json",
	csv: "text/csv; charset=utf-8",
	mp4: "video/mp4",
	webm: "video/webm",
	mp3: "audio/mpeg",
	wav: "audio/wav",
};

export const mimeFor = (name: string): string => MIME[name.toLowerCase().split(".").pop() ?? ""] ?? "application/octet-stream";

const FILE_NAME_MAX = 120;

const cleanPart = (text: string) =>
	text
		.normalize("NFKC")
		.replace(/[^\p{L}\p{N}._ -]/gu, "-")
		.replace(/\s+/g, "-")
		.replace(/-+/g, "-");

/**
 * A file name safe to use as one path segment: no separators, no leading dots, bounded length. The extension
 * survives: a stem that cleans away becomes `file` (`🎉🎉.png` → `file.png`), and a long name loses the end of its
 * stem, not its extension. A dotfile (`.env`) has no extension: it loses its dot.
 */
export function safeFileName(name: string): string {
	const base = name.replace(/\\/g, "/").split("/").pop() ?? "";
	const dot = /^(.+)\.([\p{L}\p{N}]{1,16})$/u.exec(base);
	const ext = dot ? cleanPart(dot[2]!) : "";
	const stemRaw = dot ? dot[1]! : base;
	const room = ext ? FILE_NAME_MAX - ext.length - 1 : FILE_NAME_MAX;
	const stem = cleanPart(stemRaw).replace(/^[.-]+/, "").slice(0, room).replace(/[.-]+$/, "");
	if (!ext) return stem || "file";
	return `${stem || "file"}.${ext}`;
}
