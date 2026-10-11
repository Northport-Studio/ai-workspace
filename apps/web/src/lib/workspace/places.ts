/**
 * The places of a workspace, as the sidebar and a phone's bottom bar list them, and which one a browser opens the
 * workspace on. Addresses: Home `<base>/home`, the board `<base>` (a tab: `?sheet=<id>`), `<base>/projects`,
 * `<base>/monitors…`, `<base>/insights`, `<base>/apps`, `<base>/feedback`, `<base>/pinned`, `<base>/files`, a project `<base>/c/<slug>`.
 * `<base>/start` is the old address of the guide, which is on Home now.
 */
export type WorkspacePlace = "home" | "start" | "pinned" | "board" | "files" | "projects" | "monitors" | "insights" | "apps" | "feedback" | "project" | "other";

const NAMED = ["home", "pinned", "files", "projects", "monitors", "insights", "apps", "feedback", "start"] as const;

/** The place an address is, in the workspace at `base` (`/<org>/w/<workspace>`). Everything under Monitors is Monitors. */
export function placeOf(pathname: string, base: string): WorkspacePlace {
	const path = pathname.replace(/\/$/, "");
	if (path === base) return "board";
	if (!path.startsWith(`${base}/`)) return "other";
	const [first] = path.slice(base.length + 1).split("/");
	if (first === "c") return "project";
	return (NAMED as readonly string[]).includes(first ?? "") ? (first as WorkspacePlace) : "other";
}

/** A tab's address: the workspace canvas (null) is the bare workspace address. */
export const tabHref = (base: string, sheetId: string | null): string => (sheetId ? `${base}?sheet=${encodeURIComponent(sheetId)}` : base);

const KEY = "yard:last-place";

type Stored = Record<string, string>;

function read(): Stored {
	try {
		const value = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
		return value && typeof value === "object" ? (value as Stored) : {};
	} catch {
		return {};
	}
}

/** Remembers where this person was in this workspace (per browser): a path and query under the workspace's address. */
export function rememberPlace(userId: string, workspaceId: string, base: string, href: string): void {
	if (!href.startsWith(base)) return;
	try {
		const all = read();
		const rest = href.slice(base.length);
		if (all[`${userId}:${workspaceId}`] === rest) return;
		all[`${userId}:${workspaceId}`] = rest;
		localStorage.setItem(KEY, JSON.stringify(all));
	} catch {
		// Storage is blocked: the workspace opens on its first place next time.
	}
}

/** Where this person was last in this workspace, as an address under `base`; null when this browser does not know. */
export function lastPlace(userId: string, workspaceId: string, base: string): string | null {
	const rest = read()[`${userId}:${workspaceId}`];
	// Only what `rememberPlace` writes: nothing, a query, or a path of this workspace.
	if (typeof rest !== "string" || !/^(|\?[^#]*|\/(home|pinned|files|projects|monitors|insights|apps|feedback)([/?][^#]*)?)$/.test(rest)) return null;
	return `${base}${rest}`;
}

/** Home's address. */
export const homeHref = (base: string): string => `${base}/home`;

/**
 * Where a workspace opens for someone this browser has no memory of: Home (which is the guide while that is open).
 * A browser may say otherwise (`yard:first-place` = `board`): the browser journeys and the screenshot capture, which
 * open the bare address for the board, keep landing on it with that.
 */
export function firstPlace(base: string): string {
	try {
		if (localStorage.getItem("yard:first-place") === "board") return base;
	} catch {
		// Storage is blocked: Home.
	}
	return homeHref(base);
}
