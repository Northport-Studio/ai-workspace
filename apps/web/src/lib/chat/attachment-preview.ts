/**
 * What a file looks like before it is sent: its kind and size at once, a picture's thumbnail (an object URL of the
 * local file), and later a text file's first lines or a video's first frame. Pure apart from `URL.createObjectURL`,
 * `File.slice().text()` and, for a video, a detached `<video>` and a canvas.
 */
import { attachmentKind, type AttachmentKind } from "@yard/shared/ui/app/composer/attachment-kind.ts";

export interface AttachmentPreview {
	kind: AttachmentKind;
	/** Object URL of a picture, or a data URL of a video's first frame. */
	thumb?: string;
	size?: number;
	/** A text file's first lines. */
	excerpt?: string;
}

/** At most this many lines of a text file, read from at most `EXCERPT_BYTES`. */
export const EXCERPT_LINES = 20;
export const EXCERPT_BYTES = 4096;
/** A video's first frame that is not drawn by then is given up: the chip keeps its icon. */
export const FRAME_TIMEOUT_MS = 2000;

/** The first lines of a text: at most `EXCERPT_LINES`, from what was read (at most `EXCERPT_BYTES`). */
export function excerptOf(text: string): string {
	return text.replace(/\r\n?/g, "\n").split("\n").slice(0, EXCERPT_LINES).join("\n");
}

/**
 * The preview of a file: `now` is set with its chip (kind, size, a picture's thumbnail); `later`, when there is one,
 * resolves to what takes a moment (a text's first lines, a video's first frame), or to nothing when it cannot be made.
 */
export function previewOf(file: File): { now: AttachmentPreview; later?: Promise<Partial<AttachmentPreview>> } {
	const kind = attachmentKind(file.name || "", file.type);
	const now: AttachmentPreview = { kind, size: file.size };
	if (kind === "image" && typeof URL.createObjectURL === "function") now.thumb = URL.createObjectURL(file);
	if (kind === "text") {
		return {
			now,
			later: file
				.slice(0, EXCERPT_BYTES)
				.text()
				.then((text) => ({ excerpt: excerptOf(text) }))
				.catch(() => ({})),
		};
	}
	if (kind === "video") return { now, later: firstFrame(file).then((thumb) => (thumb ? { thumb } : {})) };
	return { now };
}

/** Frees a thumbnail made from a local file. Data URLs and workspace addresses are left alone. */
export function releaseThumb(thumb: string | undefined): void {
	if (thumb?.startsWith("blob:") && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(thumb);
}

/** A video's first frame as a JPEG data URL, or null when the browser cannot draw it within `FRAME_TIMEOUT_MS`. */
function firstFrame(file: File): Promise<string | null> {
	if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return Promise.resolve(null);
	return new Promise((resolve) => {
		const url = URL.createObjectURL(file);
		const video = document.createElement("video");
		let settled = false;
		const done = (value: string | null) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			video.removeAttribute("src");
			video.load();
			URL.revokeObjectURL(url);
			resolve(value);
		};
		const timer = setTimeout(() => done(null), FRAME_TIMEOUT_MS);
		video.muted = true;
		video.playsInline = true;
		video.preload = "auto";
		video.onerror = () => done(null);
		video.onloadeddata = () => {
			// Seeking a little past 0 makes every browser paint a frame.
			video.currentTime = Math.min(0.1, (video.duration || 0) / 2);
		};
		video.onseeked = () => {
			try {
				const width = Math.min(video.videoWidth, 320);
				const height = Math.round((video.videoHeight / (video.videoWidth || 1)) * width);
				if (!width || !height) return done(null);
				const canvas = document.createElement("canvas");
				canvas.width = width;
				canvas.height = height;
				canvas.getContext("2d")?.drawImage(video, 0, 0, width, height);
				done(canvas.toDataURL("image/jpeg", 0.75));
			} catch {
				done(null);
			}
		};
		video.src = url;
	});
}
