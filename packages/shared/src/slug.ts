/** Lowercase, non-alphanumerics to `-`, trimmed. Matches the design prototype. */
export function slugify(text: string, max = 28): string {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, max)
		.replace(/-$/, "");
}

/** `slugify` without a length limit: every run of other characters one dash, none at either end. `Claude Code` → `claude-code`. */
export const fullSlug = (text: string): string => slugify(text, Infinity);

/** Accents dropped (`Müller` → `Muller`), so `slugify` keeps the letter instead of making it a dash. */
export const foldAccents = (text: string): string => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

/** A runner's name, as `CreateRunnerBody` accepts it: 3 to 40 lowercase letters, numbers and dashes, with a letter or number at each end. */
export const RUNNER_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

/** What the register dialog makes of typed text: `Müller's PC_01` → `mullers-pc-01`. Accents are dropped, apostrophes too. */
export function runnerName(text: string): string {
	return slugify(foldAccents(text).replace(/['’]/g, ""), 40);
}

/** Directory names a container may not take inside a workspace home. */
export const RESERVED_CONTAINER_SLUGS = new Set(["canvas", "uploads", "contexts", "repos", "workspace", "sheets", "prototypes"]);

/** A follow-up's checkout directory, for a part of a project's chain of branches on one repository. */
export const followUpDir = (repoSlug: string, part: number): string => `${repoSlug}--f${part}`;
/** The repository a checkout directory is of: a follow-up's `<repo>--f<part>` is that repository's second checkout. */
export const mainWorktreeSlug = (dir: string): string => dir.replace(/--f\d+$/, "");

export function isValidContainerSlug(slug: string): boolean {
	return /^[a-z0-9][a-z0-9-]{0,27}$/.test(slug) && !RESERVED_CONTAINER_SLUGS.has(slug);
}

/** Container title: first sentence of the instructions, at most 42 characters. */
export function titleFromInstructions(instructions: string): string {
	const first = instructions.trim().split(/[.\n]/)[0]?.trim() ?? "";
	return (first || "New project").slice(0, 42);
}

/** Names a project branch never takes as they are, so it cannot land on a repository's main or long-lived branch. */
const RESERVED_BRANCHES = new Set(["main", "master", "trunk", "develop", "development", "dev", "staging", "stage", "production", "prod", "release", "head", "gh-pages"]);

/**
 * A project's branch in each of its worktrees: the slug itself, unbranded (`bulk-select`); a reserved name gets
 * `-project` (`main-project`). Projects made before keep the `ctr/<slug>` branch they have, stored with the project.
 */
export const containerBranch = (slug: string): string => (RESERVED_BRANCHES.has(slug) ? `${slug}-project` : slug);

/** Last segments that make a name read as a domain (`useyard.app`). Kept short on purpose: only ones people really use. */
const TLD_LIKE = new Set(["app", "io", "com", "net", "org", "dev", "ai", "co", "sh", "me", "xyz", "cloud", "tech", "online", "site", "page", "pro", "info", "biz", "eu", "de", "uk", "us", "fr", "nl", "ch", "at", "so", "to", "run", "gg"]);

/** Whether a name is shaped like a domain: two or more dotted segments of letters, digits and dashes, ending in a TLD-like one. */
export function looksLikeDomain(name: string): boolean {
	const parts = name.trim().toLowerCase().split(".");
	if (parts.length < 2) return false;
	if (!parts.every((p) => /^[a-z0-9-]+$/.test(p))) return false;
	const last = parts[parts.length - 1] as string;
	return TLD_LIKE.has(last) || /^[a-z]{2}$/.test(last);
}

/** A short, stable id for a text (FNV-1a, base 36, 6 characters). Not a security hash: it only keeps two shortened names apart. */
export function shortId(text: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193) >>> 0;
	}
	return h.toString(36).padStart(6, "0").slice(-6);
}

/**
 * A name made safe for a hosted label: lower-case, TLD-like tail dropped, dots removed (so `useyard.app` is `useyard`,
 * never `useyard-app`), then slugified. A name with a dot gets a short stable id so `useyard.app` and `useyard` stay
 * apart. Returns null when nothing readable remains. Names without a dot are returned as `slugify` makes them.
 */
export function hostSafeSegment(text: string, max = 40): string | null {
	const lower = text.trim().toLowerCase();
	if (!lower.includes(".")) return slugify(lower, max) || null;
	const parts = lower.split(".").filter(Boolean);
	while (parts.length > 0 && TLD_LIKE.has(parts[parts.length - 1] as string)) parts.pop();
	const readable = slugify(parts.join(""), max - 7);
	return readable ? `${readable}-${shortId(lower)}` : null;
}

/** TLD-like words that, at the end of a dashed name, read as a domain (`useyard-app` came from `useyard.app`). */
const DASHED_TLDS = new Set(["app", "io", "com", "net", "org", "dev", "ai", "co", "sh", "xyz", "cloud", "me", "tech", "online", "site"]);

/** Whether a slug ends in a TLD-like word after at least one other word: `useyard-app`, not `app` or `my-web`. */
export function hasDomainTail(slug: string): boolean {
	const parts = slug.split("-").filter(Boolean);
	return parts.length >= 2 && DASHED_TLDS.has(parts[parts.length - 1] as string);
}

/**
 * A slug without its TLD-like tail, with a short stable id so it stays unique: `useyard-app` → `useyard-<id>`.
 * A slug with no such tail comes back as it is.
 */
export function withoutDomainTail(slug: string): string {
	if (!hasDomainTail(slug)) return slug;
	const parts = slug.split("-").filter(Boolean);
	while (parts.length > 1 && DASHED_TLDS.has(parts[parts.length - 1] as string)) parts.pop();
	return `${parts.join("-")}-${shortId(slug)}`;
}

/** What to say next to a name that looks like a domain (a workspace, a project, an app). */
export const LOOKALIKE_NAME_WARNING = "This looks like a domain; hosted addresses use a shortened name so browsers don't warn.";
