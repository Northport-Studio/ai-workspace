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

/** A file name safe to use as one path segment: no separators, no leading dots, bounded length. */
export function safeFileName(name: string): string {
	const base = name.replace(/\\/g, "/").split("/").pop() ?? "file";
	const cleaned = base
		.normalize("NFKC")
		.replace(/[^\p{L}\p{N}._ -]/gu, "-")
		.replace(/\s+/g, "-")
		.replace(/-+/g, "-")
		.replace(/^[.-]+/, "")
		.slice(0, 120);
	return cleaned || "file";
}
