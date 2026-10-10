/**
 * The places of a workspace, as the sidebar and a phone's bottom bar list them, and which one a browser opens the
 * workspace on. Addresses: the board `<base>` (a tab: `?sheet=<id>`), `<base>/pinned`, `<base>/files`,
 * `<base>/monitors…`, `<base>/start`, a project `<base>/c/<slug>`.
 */
export type WorkspacePlace = "start" | "pinned" | "board" | "files" | "monitors" | "project" | "other";

/** The place an address is, in the workspace at `base` (`/<org>/w/<workspace>`). Everything under Monitors is Monitors. */
export function placeOf(pathname: string, base: string): WorkspacePlace {
	const path = pathname.replace(/\/$/, "");
	if (path === base) return "board";
	if (!path.startsWith(`${base}/`)) return "other";
	const [first] = path.slice(base.length + 1).split("/");
	if (first === "c") return "project";
	if (first === "pinned" || first === "files" || first === "monitors" || first === "start") return first;
	return "other";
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
	if (typeof rest !== "string" || !/^(|\?[^#]*|\/(pinned|files|monitors|start)([/?][^#]*)?)$/.test(rest)) return null;
	return `${base}${rest}`;
}

/**
 * Where a workspace opens for someone this browser has no memory of: Quick start while its guide is neither hidden
 * nor complete, else the board.
 */
export function firstPlace(base: string, quickStart?: { done: number; total: number; hiddenAt: string | null } | null): string {
	return quickStart && !quickStart.hiddenAt && quickStart.done < quickStart.total ? `${base}/start` : base;
}
