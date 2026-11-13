/**
 * Pages: reports, pages and dashboards an agent writes for people to read, as `.html` or `.md` files under `pages/` of
 * a project's directory. Yard renders them in the project's Pages tab, keeps a version on every save (a commit of the
 * project's history repo that touched the file), and lets people comment on them and share them behind sign-in.
 */

/** The folder of a project's directory that holds its pages. */
export const PAGES_DIR = "pages";

/** How much of a page is read to find its title. */
export const PAGE_TITLE_BYTES = 64 * 1024;

const PAGE_EXT = /\.(html?|md)$/i;

/** Whether a path of a project's directory is a page: `pages/…/<name>.html|.htm|.md`, no hidden parts. */
export function isPagePath(path: string): boolean {
	if (!path.startsWith(`${PAGES_DIR}/`) || !PAGE_EXT.test(path)) return false;
	const parts = path.split("/");
	return parts.every((part) => part.length > 0 && part !== "." && part !== ".." && !part.startsWith("."));
}

/**
 * Whether a path may be served next to a page (the page itself, or an image, stylesheet or script beside it): under
 * `pages/`, no `..`, no hidden part. The runner's jail still checks every component on disk.
 */
export function isPageAssetPath(path: string): boolean {
	if (!path.startsWith(`${PAGES_DIR}/`) || path.length > 512) return false;
	const parts = path.split("/");
	return parts.length >= 2 && parts.every((part) => part.length > 0 && part !== "." && part !== ".." && !part.startsWith(".") && !part.includes("\\") && !part.includes("\0"));
}

export type PageFormat = "html" | "markdown";
export const pageFormat = (path: string): PageFormat => (/\.md$/i.test(path) ? "markdown" : "html");

const decodeEntities = (text: string): string =>
	text
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&");

const clean = (text: string): string => decodeEntities(text.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim().slice(0, 200);

/** A page's title: the `<title>` or first `<h1>` of HTML, the first `# ` heading of Markdown, else the file name. */
export function pageTitle(path: string, head: string): string {
	const name = path.split("/").pop() ?? path;
	const fallback = name.replace(PAGE_EXT, "");
	if (pageFormat(path) === "markdown") {
		const heading = /^#\s+(.+?)\s*#*\s*$/m.exec(head.replace(/^---\n[\s\S]*?\n---\n/, ""));
		return (heading && clean(heading[1]!)) || fallback;
	}
	const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
	if (title && clean(title[1]!)) return clean(title[1]!);
	const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(head);
	return (h1 && clean(h1[1]!)) || fallback;
}

/** The message of the history commit that records a version of a page. */
export const pageCommitMessage = (paths: string[]): string => (paths.length === 1 ? `Page: ${paths[0]}` : `Pages: ${paths.join(", ")}`).slice(0, 200);
