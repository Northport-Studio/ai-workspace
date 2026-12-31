import type { IconName } from "@yard/shared/ui/icons.ts";

/**
 * The shell's places (plan F37): every app on the rail, in rail order, and where each lives.
 *
 *   /[org]/[scope]          a project's Home (scope = project key) or every project's (`all`)
 *   /[org]/[scope]/[app]    a project app: items, docs, files, runs, automations, apps, code, photos, prototypes, canvas
 *   /[org]/<app>            an org-wide app: inbox, chat, people, agents
 *
 * Each W, A and O app registers its place here; a mod adds `rail.app` entries beside them (`mod-slots.svelte.ts`).
 * `built`: the app's new page exists. A place that is not built yet still has its address; the shell draws a
 * placeholder there that links to today's page, and no old address redirects to it (`legacy.ts`).
 */

/** `all` or a project key. */
export type Scope = string;

export const ALL: Scope = "all";

/** A project key (`ProjectKey`): two to six capitals and digits, starting with a letter. */
export const PROJECT_KEY = /^[A-Z][A-Z0-9]{1,5}$/;

export const isScope = (value: string): boolean => value === ALL || PROJECT_KEY.test(value);

/** A sidebar row of an app: one of its views, with a count (`counts[app][id]`). */
export interface PlaceView {
	id: string;
	label: string;
	icon?: IconName;
	/** The view's address under the app: a query (`?view=mine`). */
	query?: string;
}

export interface Place {
	id: string;
	label: string;
	icon: IconName;
	/** `scope`: under `/[org]/[scope]/`; `org`: org-wide, under `/[org]/`. */
	level: "scope" | "org";
	/** Its address in this org at this scope. */
	href(scope: Scope, org: string): string;
	/** The rail shows the app's count (`counts[id][""]`). */
	count?: boolean;
	/** One of the phone's tabs, or listed in its More sheet. */
	phone?: "tab" | "more";
	/** Its shortcut, as `hotkeys` writes it ("g i"). */
	keys?: string;
	/** Its new page exists (see above). */
	built: boolean;
	/** Its sidebar views, first to last. Saved views follow them. */
	views?: PlaceView[];
}

const at = (id: string) => (scope: Scope, org: string) => `/${org}/${scope}/${id}`;

export const PLACES: readonly Place[] = [
	{ id: "home", label: "Home", icon: "house", level: "scope", href: (scope, org) => `/${org}/${scope}`, phone: "tab", keys: "g h", built: true },
	{
		id: "inbox",
		label: "Inbox",
		icon: "inbox",
		level: "org",
		href: (scope, org) => (scope === ALL ? `/${org}/inbox` : `/${org}/inbox?project=${scope}`),
		count: true,
		phone: "tab",
		keys: "g i",
		built: true,
		// The Inbox's sidebar views (W31): `inbox-model.ts` `INBOX_VIEWS` says what each one lists.
		views: [
			{ id: "", label: "All inbox", icon: "inbox" },
			{ id: "mentions", label: "Mentions", icon: "at-sign", query: "?view=mentions" },
			{ id: "reviews", label: "Review requests", icon: "git-pull-request", query: "?view=reviews" },
			{ id: "agents", label: "Agent messages", icon: "bot", query: "?view=agents" },
			{ id: "mail", label: "Client mail", icon: "mail", query: "?view=mail" },
			{ id: "ci", label: "Tests and CI", icon: "flask-conical", query: "?view=ci" },
			{ id: "automations", label: "Automations", icon: "workflow", query: "?view=automations" },
			{ id: "assigned", label: "Assigned to me", icon: "user", query: "?view=assigned" },
			{ id: "snoozed", label: "Snoozed", icon: "alarm-clock", query: "?view=snoozed" },
			{ id: "archive", label: "Archive", icon: "archive", query: "?view=archive" },
		],
	},
	{
		id: "items",
		label: "Items",
		icon: "square-check",
		level: "scope",
		href: at("items"),
		count: true,
		phone: "tab",
		keys: "g t",
		built: true,
		views: [
			{ id: "mine", label: "My items", icon: "user", query: "?view=mine" },
			{ id: "active", label: "Active", icon: "circle-dot", query: "?view=active" },
			{ id: "backlog", label: "Backlog", icon: "circle-dashed", query: "?view=backlog" },
			{ id: "cycles", label: "Cycles", icon: "refresh-cw", query: "?view=cycles" },
			{ id: "projects", label: "Projects", icon: "table", query: "?view=projects" },
			{ id: "ready", label: "Ready to ship", icon: "rocket", query: "?view=ready" },
			{ id: "conflicts", label: "Conflicts", icon: "git-merge", query: "?view=conflicts" },
		],
	},
	{ id: "chat", label: "Chat", icon: "messages-square", level: "org", href: (scope, org) => (scope === ALL ? `/${org}/chat` : `/${org}/chat?project=${scope}`), count: true, phone: "tab", keys: "g c", built: true },
	{ id: "docs", label: "Docs", icon: "file-text", level: "scope", href: at("docs"), phone: "more", keys: "g d", built: true },
	{ id: "files", label: "Files", icon: "folder", level: "scope", href: at("files"), phone: "more", keys: "g f", built: true },
	{ id: "runs", label: "Runs", icon: "play", level: "scope", href: at("runs"), count: true, phone: "more", keys: "g r", built: true, views: [{ id: "running", label: "Running", icon: "loader-circle", query: "?view=running" }] },
	{ id: "automations", label: "Automations", icon: "workflow", level: "scope", href: at("automations"), phone: "more", built: true },
	{ id: "apps", label: "Apps", icon: "app-window", level: "scope", href: at("apps"), phone: "more", built: true },
	{ id: "code", label: "Code", icon: "code-xml", level: "scope", href: at("code"), built: true },
	{ id: "photos", label: "Photos", icon: "images", level: "scope", href: at("photos"), phone: "more", built: true },
	{ id: "prototypes", label: "Prototypes", icon: "pen-tool", level: "scope", href: at("prototypes"), built: true },
	{ id: "canvas", label: "Canvas", icon: "layout-dashboard", level: "scope", href: at("canvas"), built: true },
	{ id: "people", label: "People", icon: "users", level: "org", href: (_scope, org) => `/${org}/people`, phone: "more", built: true },
	{ id: "agents", label: "Agents", icon: "bot", level: "org", href: (_scope, org) => `/${org}/agents`, phone: "more", built: true },
];

const BY_ID = new Map(PLACES.map((p) => [p.id, p]));

export const placeById = (id: string): Place | undefined => BY_ID.get(id);

/** The project apps (`/[org]/[scope]/<id>`) and the org-wide ones (`/[org]/<id>`), by id. */
export const SCOPE_APPS: ReadonlySet<string> = new Set(PLACES.filter((p) => p.level === "scope" && p.id !== "home").map((p) => p.id));
export const ORG_APPS: ReadonlySet<string> = new Set(PLACES.filter((p) => p.level === "org").map((p) => p.id));

/** The rail's apps: the places in order, less the ones the person hid. */
export const railPlaces = (hidden: readonly string[] = []): Place[] => PLACES.filter((p) => !hidden.includes(p.id));

/** The phone's tabs (Home, Inbox, Items, Chat; More is the shell's own) and its More sheet. */
export const phoneTabs = (): Place[] => PLACES.filter((p) => p.phone === "tab");
export const phoneMore = (): Place[] => PLACES.filter((p) => p.phone === "more");

/** Where an address is in the shell: its scope (null for an org-wide app) and its app. Null outside the shell. */
export function placeOfPath(pathname: string, org: string): { scope: Scope | null; app: string } | null {
	const base = `/${org}`;
	const path = pathname.replace(/\/+$/, "");
	if (!path.startsWith(`${base}/`)) return null;
	const [first = "", second] = path.slice(base.length + 1).split("/");
	if (ORG_APPS.has(first)) return { scope: null, app: first };
	if (!isScope(first)) return null;
	if (!second) return { scope: first, app: "home" };
	return { scope: first, app: second };
}

/** The same app at another scope: switching projects keeps you in Items. An org-wide app keeps its address. */
export function hrefAtScope(app: string, scope: Scope, org: string): string {
	const place = placeById(app);
	return place ? place.href(scope, org) : `/${org}/${scope}`;
}

/** A pin of the shell's sidebar, ready to draw: what it is, its label and where it goes. */
export interface OrgPinRow {
	id: string;
	kind: string;
	label: string;
	href: string;
}

const PIN_PLACE: Record<string, string> = { doc: "docs", file: "files", run: "runs", automation: "automations", app: "apps", canvas: "canvas", prototype: "prototypes", photo: "photos" };

/** Where an org pin (`/v1/orgs/{org}/pins`) goes: an item by its key (`item:SHED-12`), a project's place, else its scope's home. */
export function orgPinRow(pin: { id: string; entityKey: string }, org: string, scope: Scope | null): OrgPinRow {
	const at = pin.entityKey.indexOf(":");
	const kind = pin.entityKey.slice(0, at);
	const value = pin.entityKey.slice(at + 1);
	const itemKey = /^([A-Z][A-Z0-9]{1,5})-\d+$/.exec(value);
	if (kind === "item" && itemKey) return { id: pin.id, kind, label: value, href: `/${org}/${itemKey[1]}/items/${value}` };
	const at2 = scope ?? ALL;
	const place = PIN_PLACE[kind];
	let label = value.split("/").at(-1) || value;
	try {
		label = decodeURIComponent(label);
	} catch {
		// Not encoded: as it is.
	}
	return { id: pin.id, kind, label, href: place ? `/${org}/${at2}/${place}/${value}` : `/${org}/${at2}` };
}
