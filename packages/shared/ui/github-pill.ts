import { ICONS, type IconName } from "./icons.ts";

/** What a GitHub link is about, as the chip shows it. */
export type GithubPillKind = "file" | "tree" | "pull" | "issue" | "commit" | "repo";
export type GithubPillState = "open" | "draft" | "merged" | "closed";

export const GITHUB_PILL_ICONS: Record<GithubPillKind, IconName> = { file: "file", tree: "folder", pull: "pull-request", issue: "issue", commit: "commit", repo: "github" };

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The glyph of a kind, as markup (the same drawing as `<Icon>`). */
export function githubPillIcon(kind: GithubPillKind, size = 11): string {
	const name = GITHUB_PILL_ICONS[kind];
	const filled = name === "github";
	return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="${filled ? "currentColor" : "none"}" stroke="${filled ? "none" : "currentColor"}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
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
 * The chip as markup, for text rendered to HTML (chat replies): the same element `GithubPill` draws. Data attributes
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
