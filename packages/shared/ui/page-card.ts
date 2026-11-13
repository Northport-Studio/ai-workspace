/**
 * A link to one of a project's pages (`pages/….html|.md`) in a chat message, drawn as a card: its title, its path,
 * its latest version and its comments (docs/public/features/pages.md). Markup, because agent replies are HTML; the
 * look is `.page-card` in `base.css`. A click opens the page in the project's Pages tab.
 */
import { mentionIcon } from "./mention-chip.ts";

export interface PageCardProps {
	/** Where a click goes: the Pages tab with the page open. */
	href: string;
	title: string;
	path: string;
	/** The latest version's number; null before the first was kept. */
	version: number | null;
	/** Open comment threads on it. */
	comments: number;
	format: "html" | "markdown";
}

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** "v4 · 2 comments". */
export function pageCardMeta(p: Pick<PageCardProps, "version" | "comments">): string {
	const parts = [p.version ? `v${p.version}` : "not kept yet", ...(p.comments ? [`${p.comments} comment${p.comments === 1 ? "" : "s"}`] : [])];
	return parts.join(" · ");
}

/** The card as markup. */
export function pageCardHtml(p: PageCardProps): string {
	const meta = pageCardMeta(p);
	return `<a class="page-card" href="${escape(p.href)}" data-page-card="${escape(p.path)}" aria-label="Page: ${escape(p.title)}, ${escape(meta)}">${mentionIcon(p.format === "markdown" ? "file-text" : "code", 18)}<span class="page-card-text"><b>${escape(p.title)}</b><span class="page-card-path">${escape(p.path)}</span></span><span class="page-card-meta">${escape(meta)}</span></a>`;
}
