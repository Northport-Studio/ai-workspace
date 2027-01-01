/**
 * What a paste into the composer brings (step F51): images and other files are uploaded and attached, a paste that is
 * only links becomes link chips, anything else is text and goes into the field as typed. Pure, so the composer's
 * state and its tests agree.
 */

export interface PasteData {
	files: File[];
	text: string;
}

export interface PasteResult {
	/** Files to upload (images first, as pasted). */
	uploads: File[];
	/** Links to add as chips. */
	links: string[];
	/** Text the browser should insert itself; null when the paste was taken over. */
	text: string | null;
}

const URL_RE = /^https?:\/\/[^\s<>"']+$/i;

/** Whether `word` is a link on its own: http(s), with a host. */
export function isLink(word: string): boolean {
	if (!URL_RE.test(word)) return false;
	try {
		return !!new URL(word).host;
	} catch {
		return false;
	}
}

/** The links of a paste made only of links (one per line or space); null when there is other text too. */
export function linksOnly(text: string): string[] | null {
	const words = text.trim().split(/\s+/).filter(Boolean);
	if (!words.length || words.length > 20) return null;
	return words.every(isLink) ? [...new Set(words)] : null;
}

/** Reads a clipboard paste: files win, then a paste of links; anything else stays text. */
export function readPaste(data: PasteData): PasteResult {
	if (data.files.length) {
		const images = data.files.filter((f) => f.type.startsWith("image/"));
		const others = data.files.filter((f) => !f.type.startsWith("image/"));
		return { uploads: [...images, ...others].map(named), links: [], text: null };
	}
	const links = linksOnly(data.text);
	if (links) return { uploads: [], links, text: null };
	return { uploads: [], links: [], text: data.text };
}

/** A pasted screenshot has no name (`image.png` at best): it gets one with the time, so two do not collide. */
function named(file: File): File {
	if (file.name && file.name !== "image.png") return file;
	const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") ?? "png";
	const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
	return new File([file], `pasted-${stamp}.${ext}`, { type: file.type });
}

/** A link chip's title: the host and the path's last part (`github.com › pull/482`). */
export function linkTitle(href: string): string {
	try {
		const url = new URL(href);
		const host = url.host.replace(/^www\./, "");
		const tail = url.pathname.split("/").filter(Boolean).slice(-2).join("/");
		return tail ? `${host} › ${tail}` : host;
	} catch {
		return href;
	}
}

/** Reads a paste event's files and text (the browser's `ClipboardEvent`). */
export function pasteOf(e: ClipboardEvent): PasteData {
	const items = e.clipboardData?.items ? Array.from(e.clipboardData.items) : [];
	const files = items.filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter((f): f is File => !!f);
	return { files, text: e.clipboardData?.getData("text/plain") ?? "" };
}
