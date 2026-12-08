/**
 * What the chat feed hears from the links, chips and pictures in its messages: a card while the pointer rests on one
 * (a file, a GitHub link, a mention), a chip that opens through the page, a picture that opens the lightbox.
 */
import type { GithubLinks } from "#lib/github/links.svelte.ts";
import type { FilePeek } from "./file-peek.svelte.ts";
import { imagesAround, type ViewerImage } from "./image-viewer.svelte.ts";
import type { MentionPeeks } from "./mention-peek.svelte.ts";

export interface FeedLinkTargets {
	peek?: FilePeek;
	github?: GithubLinks;
	mentions?: MentionPeeks;
	/** A link to a file was followed (the router opens it). */
	onfileopen?: () => void;
}

const closest = (event: Event, selector: string) => (event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null);
const fileLink = (event: Event) => closest(event, "a[data-file-link]");
/** A GitHub chip that is not a file the app opens (those show the file card): a pull request, an issue, a commit. */
const githubLink = (event: Event) => closest(event, "a[data-gh-link]:not([data-file-link])");
/** A mention chip that is not a file (a file's chip is a file link and shows the file card). */
const mentionChip = (event: Event) => closest(event, "[data-mention]:not([data-file-link])");
/** Any mention chip, a file's included. */
const anyMention = (event: Event) => closest(event, "[data-mention]");

/** The feed's handlers, reading the cards from `targets` as they are at each event; `show` opens a reply's pictures. */
export function feedLinks(targets: () => FeedLinkTargets, show: (images: ViewerImage[], index: number) => void) {
	/** How the last press came: a tap on a chip shows its card instead of opening it. */
	let pressedWith = "mouse";

	/** Only one card at a time: the one about to show hides the others. */
	function only(which: "file" | "github" | "mention" | "none") {
		const { peek, github, mentions } = targets();
		if (which !== "file" && peek?.anchor) peek.hide();
		if (which !== "github" && github?.anchor) github.hide();
		if (which !== "mention" && mentions?.anchor) mentions.hide();
	}

	function openMention(chip: HTMLElement) {
		const { mentions } = targets();
		if (!mentions) return;
		mentions.focus(chip);
		mentions.open();
	}

	function clicked(event: MouseEvent) {
		const { peek, github, mentions, onfileopen } = targets();
		const chip = anyMention(event);
		// A tap on a chip shows its card: the card's Open button (or a second tap on a link) opens it.
		if (chip && pressedWith === "touch" && event.button === 0) {
			const open = chip.dataset.fileLink !== undefined ? peek?.anchor === chip : mentions?.anchor === chip;
			if (!open) {
				event.preventDefault();
				if (chip.dataset.fileLink !== undefined) (only("file"), peek?.focus(chip));
				else (only("mention"), mentions?.focus(chip));
				return;
			}
		}
		peek?.hide();
		github?.hide();
		mentions?.hide();
		// A chip that is not a link (a block) opens through the page: on its canvas.
		const plain = mentionChip(event);
		if (plain && !plain.hasAttribute("href")) {
			event.preventDefault();
			openMention(plain);
			return;
		}
		// A picture opens the reply's pictures in the lightbox; ⌘/Ctrl- or Shift-click still opens its file.
		const picture = closest(event, "a[data-chat-image]");
		if (picture && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
			event.preventDefault();
			const { images: set, index } = imagesAround(picture);
			show(set, index);
			return;
		}
		const link = fileLink(event);
		// ⌘/Ctrl-click on a file chip opens it on GitHub instead of in the app.
		const remote = link?.dataset.ghLink;
		if (remote && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			window.open(remote, "_blank", "noopener,noreferrer");
			return;
		}
		if (link) onfileopen?.();
	}

	/** Enter or Space on a chip that is not a link opens it, as a button does. */
	function chipKeys(event: KeyboardEvent) {
		const { peek, github, mentions } = targets();
		// With a card open, Escape closes only the card: focus stays where it is, and the chat stays open.
		if (event.key === "Escape" && (mentions?.anchor || peek?.anchor || github?.anchor)) {
			event.stopPropagation();
			event.preventDefault();
			only("none");
			return;
		}
		if (event.key !== "Enter" && event.key !== " ") return;
		const chip = mentionChip(event);
		if (!chip || chip.hasAttribute("href")) return;
		event.preventDefault();
		openMention(chip);
	}

	/** Only a mouse or a pen rests on a link; a tap opens it. */
	function over(event: PointerEvent) {
		if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
		const { peek, github, mentions } = targets();
		const link = fileLink(event);
		if (link) (only("file"), peek?.hover(link));
		const remote = githubLink(event);
		if (remote) (only("github"), github?.hover(remote));
		const chip = mentionChip(event);
		if (chip) (only("mention"), mentions?.hover(chip));
	}

	function out(event: PointerEvent) {
		const { peek, github, mentions } = targets();
		const link = fileLink(event);
		if (link && !link.contains(event.relatedTarget as Node | null)) peek?.leave();
		const remote = githubLink(event);
		if (remote && !remote.contains(event.relatedTarget as Node | null)) github?.leave();
		const chip = mentionChip(event);
		if (chip && !chip.contains(event.relatedTarget as Node | null)) mentions?.leave();
	}

	function focused(event: FocusEvent) {
		const { peek, github, mentions } = targets();
		const link = fileLink(event);
		if (link?.matches(":focus-visible")) (only("file"), peek?.focus(link));
		const remote = githubLink(event);
		if (remote?.matches(":focus-visible")) (only("github"), github?.focus(remote));
		const chip = mentionChip(event);
		if (chip?.matches(":focus-visible")) (only("mention"), mentions?.focus(chip));
	}

	/** Every card closes (focus left the feed, Escape). */
	function hideAll() {
		const { peek, github, mentions } = targets();
		peek?.hide();
		github?.hide();
		mentions?.hide();
	}

	return {
		clicked,
		chipKeys,
		over,
		out,
		focused,
		hideAll,
		pressed: (event: PointerEvent) => (pressedWith = event.pointerType),
	};
}
