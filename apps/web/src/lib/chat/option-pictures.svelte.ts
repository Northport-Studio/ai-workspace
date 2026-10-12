/**
 * The pictures of the options of an agent's question (`media` on a
 * `ChatQuestion`). Raster images and SVGs load by their address into an
 * `<img>`: an SVG drawn as an image runs no script and fetches nothing. An
 * HTML preview cannot be framed from the API (it refuses frames and serves
 * HTML as a download), so its text is read here and becomes the `srcdoc` of
 * a frame the card sandboxes without scripts or an origin. Its relative
 * stylesheets and images are read the same way and put inline, and a
 * Content-Security-Policy in the page refuses everything else: the page
 * cannot reach the network.
 */
import { SvelteMap } from "svelte/reactivity";
import type { ChatOptionMedia } from "@yard/shared/chat";
import type { OptionPicture } from "@yard/shared/ui";

/** The most of an HTML preview that is read; a larger page is not shown. */
export const PAGE_BYTES = 256 * 1024;
/** Each stylesheet it links. */
const STYLE_BYTES = 256 * 1024;
/** Each picture it shows, and all of them together. */
const IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGES_BYTES = 8 * 1024 * 1024;
/** How many linked files are read at most. */
const MAX_LINKED = 24;

/** What the page may load: only what is already in it. */
const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:";

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** `href` beside `page` (a workspace path as the agent wrote it), or null for anything that is not a file beside it. */
export function besidePage(page: string, href: string): string | null {
	const target = href.split(/[?#]/)[0]!;
	if (!target || SCHEME.test(target) || target.startsWith("/") || target.startsWith("//")) return null;
	const parts = page.split("/").slice(0, -1).filter((part) => part !== "" && part !== ".");
	for (const part of target.split("/")) {
		if (part === "" || part === ".") continue;
		if (part !== "..") parts.push(part);
		else if (!parts.pop()) return null;
	}
	return parts.join("/");
}

async function readCapped(url: string, cap: number): Promise<Uint8Array | null> {
	const response = await fetch(url, { credentials: "include" });
	if (!response.ok) return null;
	const declared = Number(response.headers.get("content-length") ?? 0);
	if (declared > cap) return null;
	const bytes = new Uint8Array(await response.arrayBuffer());
	return bytes.length > cap ? null : bytes;
}

const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", svg: "image/svg+xml" };

function dataUrl(bytes: Uint8Array, type: string): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return `data:${type};base64,${btoa(binary)}`;
}

/**
 * The page at `path` as a self-contained document for a sandboxed frame, or the reason it is not shown. `src` says
 * where a workspace path loads from.
 */
async function buildPage(path: string, src: (path: string) => string | null): Promise<OptionPicture> {
	const url = src(path);
	if (!url) return { status: "unavailable", reason: "Not a file in this chat's folder." };
	const bytes = await readCapped(url, PAGE_BYTES).catch(() => null);
	if (!bytes) return { status: "unavailable", reason: "The page could not be read, or is larger than 256 KB." };
	const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "text/html");
	// None of it would run under the sandbox; taking it out keeps the document honest about what it shows.
	doc.querySelectorAll("script, noscript, base, iframe, frame, object, embed, meta[http-equiv]").forEach((el) => el.remove());
	for (const el of doc.querySelectorAll("*")) {
		for (const attr of [...el.attributes]) if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
	}
	// Links and forms go nowhere: the frame stays on this page.
	doc.querySelectorAll("a[href]").forEach((el) => el.removeAttribute("href"));
	doc.querySelectorAll("form[action]").forEach((el) => el.removeAttribute("action"));

	let linked = 0;
	let imageBytes = 0;
	const read = async (href: string, cap: number): Promise<Uint8Array | null> => {
		const file = besidePage(path, href);
		const fileUrl = file ? src(file) : null;
		if (!fileUrl || linked >= MAX_LINKED) return null;
		linked++;
		return readCapped(fileUrl, cap).catch(() => null);
	};
	await Promise.all(
		[...doc.querySelectorAll<HTMLLinkElement>("link")].map(async (link) => {
			const rel = (link.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
			const css = rel.includes("stylesheet") ? await read(link.getAttribute("href") ?? "", STYLE_BYTES) : null;
			if (css) {
				const style = doc.createElement("style");
				// Never closes the element early: `</style` inside the sheet is escaped.
				style.textContent = new TextDecoder().decode(css).replace(/<\/style/gi, "<\\/style");
				link.replaceWith(style);
			} else link.remove();
		}),
	);
	await Promise.all(
		[...doc.querySelectorAll("img, source")].map(async (el) => {
			el.removeAttribute("srcset");
			const href = el.getAttribute("src") ?? "";
			const ext = (href.split(/[?#]/)[0]!.split(".").pop() ?? "").toLowerCase();
			const type = IMAGE_TYPES[ext];
			const data = type && !href.startsWith("data:") ? await read(href, IMAGE_BYTES) : null;
			if (data && imageBytes + data.length <= IMAGES_BYTES) {
				imageBytes += data.length;
				el.setAttribute("src", dataUrl(data, type!));
			} else if (!href.startsWith("data:")) el.removeAttribute("src");
		}),
	);

	const csp = doc.createElement("meta");
	csp.setAttribute("http-equiv", "Content-Security-Policy");
	csp.setAttribute("content", PAGE_CSP);
	doc.head.prepend(csp);
	return { status: "page", html: `<!doctype html>\n${doc.documentElement.outerHTML}` };
}

/** One per chat directory: `src` is where a path in its replies loads from (null when it does not). */
export class OptionPictures {
	#src: (path: string) => string | null;
	/** Built HTML previews, by path. */
	#pages = new SvelteMap<string, OptionPicture>();
	#started = new Set<string>();

	constructor(src: (path: string) => string | null) {
		this.#src = src;
	}

	/** What the card draws for an option's picture. Reading an HTML preview starts it loading. */
	picture(media: ChatOptionMedia): OptionPicture {
		if (media.kind !== "html") {
			const url = this.#src(media.path);
			return url ? { status: "image", src: url } : { status: "unavailable", reason: "Not a file in this chat's folder." };
		}
		const built = this.#pages.get(media.path);
		if (built) return built;
		if (!this.#started.has(media.path)) {
			this.#started.add(media.path);
			// Not during the read that asked: the map changes once the page is in.
			void buildPage(media.path, this.#src)
				.catch(() => ({ status: "unavailable", reason: "The page could not be read." }) as const)
				.then((page) => this.#pages.set(media.path, page));
		}
		return { status: "loading" };
	}
}
