import { escapeHtml as escape } from "../src/html.ts";
import { iconSvg, type InlineIconName } from "./icons.ts";

/** What a GitHub link is about, as the chip shows it. */
export type GithubPillKind = "file" | "tree" | "pull" | "issue" | "commit" | "repo";
export type GithubPillState = "open" | "draft" | "merged" | "closed";

/** Inline shapes: the editor draws them as a CSS mask too (`github-links.svelte.ts`). */
export const GITHUB_PILL_ICONS: Record<GithubPillKind, InlineIconName> = { file: "file", tree: "folder", pull: "git-pull-request", issue: "circle-dot", commit: "git-commit-horizontal", repo: "github" };

/** The glyph of a kind, as markup (the same drawing as `<Icon>`). */
export function githubPillIcon(kind: GithubPillKind, size = 14): string {
	return iconSvg(GITHUB_PILL_ICONS[kind], size);
}

export interface GithubPillProps {
	kind: GithubPillKind;
	/** `containers.ts:997–1005`, `#12 Fix the fetch`, `abc1234`. */
	label: string;
	href: string;
	state?: GithubPillState | null;
	/** The tooltip; the address by default. */
	title?: string;
	/** Where it opens in the app instead (a file of a repository the workspace has). */
	inApp?: string | null;
}

/**
 * The chip as markup, for text rendered to HTML (chat replies): kept as a string because a reply is HTML, not components. Data attributes
 * say what it is, so the feed can show the hover card and open files in the app.
 */
export function githubPillHtml(p: GithubPillProps): string {
	// A file the workspace has opens in the app, like any file link (`data-file-link`); the GitHub address stays on it.
	const attrs = [
		`class="gh-pill"`,
		`href="${escape(p.inApp ?? p.href)}"`,
		`data-gh-link="${escape(p.href)}"`,
		`data-gh-kind="${p.kind}"`,
		p.state ? `data-gh-state="${p.state}"` : "",
		p.inApp ? "data-file-link" : `target="_blank" rel="noopener noreferrer"`,
		`title="${escape(p.title ?? p.href)}"`,
	].filter(Boolean);
	return `<a ${attrs.join(" ")}>${githubPillIcon(p.kind)}<span class="gh-pill-text">${escape(p.label)}</span></a>`;
}
