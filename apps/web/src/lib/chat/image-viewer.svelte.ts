/**
 * The lightbox of a chat feed: which reply's pictures it shows, the one in front, and the comment being written on
 * it. The pictures are read from the reply as drawn (`a[data-chat-image]`, see `markdown.ts`), so a gallery, a lone
 * picture and those the turn made step through as one set. Drawn by `ImageLightbox` from `@yard/shared/ui`.
 */
import type { LightboxImage } from "@yard/shared/ui";
import { fileName } from "./feed.ts";

/** A picture of the set, with its path as the reply wrote it: what a reference or a comment names. */
export interface ViewerImage extends LightboxImage {
	path: string;
}

/** Pictures open in a lightbox with no comment box: the set and the one in front. */
export interface OpenPictures {
	images: ViewerImage[];
	index: number;
}

/** The set opened at `index` (kept inside it), or null when there is nothing to show. */
export function openPictures(images: ViewerImage[], index: number): OpenPictures | null {
	return images.length ? { images, index: Math.min(Math.max(index, 0), images.length - 1) } : null;
}

/** The picture links of the reply around `link`, in the order they show, each path once. */
export function imagesAround(link: HTMLElement): { images: ViewerImage[]; index: number } {
	const reply = link.closest("[data-chat-message], [data-chat-streaming], [data-report-body], [data-picture-set]") ?? link.parentElement ?? link;
	const images: ViewerImage[] = [];
	let index = 0;
	for (const anchor of reply.querySelectorAll<HTMLAnchorElement>("a[data-chat-image]")) {
		const path = anchor.dataset.chatImage ?? "";
		const img = anchor.querySelector("img");
		if (!path || !img) continue;
		const known = images.findIndex((image) => image.path === path);
		if (anchor === link) index = known >= 0 ? known : images.length;
		if (known >= 0) continue;
		const slash = path.lastIndexOf("/");
		images.push({ path, src: img.currentSrc || img.src, name: fileName(path), location: slash > 0 ? path.slice(0, slash) : undefined, href: anchor.hasAttribute("data-file-link") ? (anchor.getAttribute("href") ?? undefined) : undefined });
	}
	return { images, index };
}

export class LightboxState {
	images = $state.raw<ViewerImage[]>([]);
	/** The picture in front, or -1 while closed. */
	index = $state(-1);
	comment = $state("");
	/** What happened to the last reference or comment. */
	note = $state("");

	get open(): boolean {
		return this.index >= 0 && this.images.length > 0;
	}

	get current(): ViewerImage | null {
		return this.images[this.index] ?? null;
	}

	show(images: ViewerImage[], index: number): void {
		this.images = images;
		this.index = images.length ? Math.min(Math.max(index, 0), images.length - 1) : -1;
		this.comment = "";
		this.note = "";
	}

	go(index: number): void {
		if (index === this.index) return;
		this.index = index;
		this.note = "";
	}

	close(): void {
		this.index = -1;
		this.images = [];
		this.comment = "";
		this.note = "";
	}
}

/** The draft with a comment on a picture after it, as the agent reads it: `On \`uploads/today.png\`: …`. */
export function withImageComment(draft: string, path: string, text: string): string {
	const line = `On \`${path}\`: ${text.trim()}`;
	return draft.trim() ? `${draft.trimEnd()}\n\n${line}` : line;
}
