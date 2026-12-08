/**
 * The addresses of a workspace, and which place an address is. Home is `<base>`; a doc `<base>/docs/<id>` (one kept in
 * a document of its own: `?sheet=<that document>`); a canvas `<base>/canvases/<id>`, with `main` for the workspace's own
 * document (`MAIN_SHEET`); a project `<base>/c/<slug>`. The pages under More keep theirs:
 * `<base>/actions…` (an action `<base>/actions/<slug>`, its runs under it), `<base>/repos`, `/monitors…`, `/insights`, `/apps`, `/feedback`, `/mods` (a mod `/mods/<id>`), `/computers`, `/history`, `/terminal`, `/running` (what agents left running), `/accounts` (the person's AI accounts and what each has left); Resources goes to `/files`,
 * `/prototypes…`, `/canvases` (`/uploads` redirects to the `uploads/` folder of Files). `<base>/projects` lists the projects (closed ones with `?closed=1`).
 */
import { featureOfPlace, type FeatureKey } from "@yard/shared/mod";

export type WorkspacePlace = "home" | "actions" | "sheet" | "prototype" | "files" | "search" | "inbox" | "plan" | "calendar" | "prototypes" | "canvases" | "repos" | "projects" | "monitors" | "insights" | "apps" | "feedback" | "mods" | "computers" | "project" | "history" | "terminal" | "conflicts" | "running" | "accounts" | "other";

/** The workspace's own document in a canvas's address. */
export const MAIN_SHEET = "main";

const NAMED = ["actions", "files", "search", "inbox", "plan", "calendar", "prototypes", "canvases", "repos", "projects", "monitors", "insights", "apps", "feedback", "mods", "computers", "history", "terminal", "conflicts", "running", "accounts"] as const;

/** The place an address is, in the workspace at `base` (`/<org>/w/<workspace>`). Everything under Monitors is Monitors. */
export function placeOf(pathname: string, base: string): WorkspacePlace {
	const path = pathname.replace(/\/$/, "");
	if (path === base) return "home";
	if (!path.startsWith(`${base}/`)) return "other";
	const [first, second, third] = path.slice(base.length + 1).split("/");
	if (first === "c") return "project";

	if (first === "docs" && second) return "sheet";
	if (first === "canvases" && second) return "sheet";
	// Everything replaced the Files and Search pages: the place where the workspace's files and things are browsed.
	if (first === "everything" || first === "uploads") return "files";
	if (first === "prototypes" && second) return "prototype";
	// The old `b/<board>/…` addresses (they redirect): kept apart from the places they redirect to.
	if (first === "b") return third === "uploads" ? "files" : third === "prototypes" ? "prototype" : "other";
	return (NAMED as readonly string[]).includes(first ?? "") ? (first as WorkspacePlace) : "other";
}

/**
 * Which of Yard's features (plan 05) an address is a page of, or null for the core's: the places under More, plus a
 * doc (`docs/<id>`) and a canvas other than the workspace's own document.
 */
export function featureOfPath(pathname: string, base: string): FeatureKey | null {
	const path = pathname.replace(/\/$/, "");
	if (!path.startsWith(`${base}/`)) return null;
	const [first, second] = path.slice(base.length + 1).split("/");
	if (first === "docs" && second) return "docs";
	if (first === "canvases") return second === MAIN_SHEET ? null : "canvas";
	return featureOfPlace(placeOf(pathname, base));
}

/** A sheet's address; the workspace's own document has no page without a doc, so it is Home. */
export const tabHref = (base: string, sheetId: string | null): string => (sheetId ? `${base}/canvases/${encodeURIComponent(sheetId)}` : base);

/** The workspace's own document as a canvas. */
export const mainCanvasHref = (base: string): string => `${base}/canvases/${MAIN_SHEET}`;

/** Home's address. */
export const homeHref = (base: string): string => base;

/** A prototype's own page; `home` is the document it is kept in when it is not the workspace's own. */
export const prototypeHref = (base: string, home: string | null, block: string): string => `${base}/prototypes/${encodeURIComponent(block)}${home ? `?sheet=${encodeURIComponent(home)}` : ""}`;

/** The address of the doc page (`/docs/<doc>`), with `?sheet=` of the document that keeps the doc when it is not the workspace's own. On another page of the library (`path`), the doc stays a query. */
export function libraryHref(base: string, sheetId: string | null, params: Record<string, string | null> = {}, path = ""): string {
	const { doc, ...rest } = params;
	const url = new URL(`${base}${path || (doc ? `/docs/${encodeURIComponent(doc)}` : "")}`, "http://x");
	if (sheetId) url.searchParams.set("sheet", sheetId);
	if (path && doc) url.searchParams.set("doc", doc);
	for (const [key, value] of Object.entries(rest)) if (value !== null) url.searchParams.set(key, value);
	return `${url.pathname}${url.search}`;
}
