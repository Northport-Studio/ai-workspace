import type { FeatureKey } from "@yard/shared/mod";
import type { IconName } from "@yard/shared/ui/icons.ts";

/**
 * The shell's places (plan F37): every app on the rail, in rail order, and where each lives.
 *
 *   /[org]/[scope]          a project's Home (scope = project key) or every project's (`all`)
 *   /[org]/[scope]/[app]    a project app: items, docs, files, runs, automations, apps, code, photos, prototypes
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
	/** Or a page of the app under its own (`running`). */
	path?: string;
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
	/** The switchable core feature it is (Settings › Features): off, the place leaves the rail and the phone. */
	feature?: FeatureKey;
	/** `false`: not on the rail (Code, People, Agents); Home's sidebar and the rail's menu still list it. */
	rail?: false;
	/** A separator on the rail before it (between the org's apps and the project's). */
	sep?: boolean;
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
			{ id: "sent", label: "Sent", icon: "send", query: "?view=sent" },
			{ id: "archive", label: "Archive", icon: "archive", query: "?view=archive" },
		],
	},
	{ id: "chat", label: "Chat", icon: "messages-square", level: "org", href: (scope, org) => (scope === ALL ? `/${org}/chat` : `/${org}/chat?project=${scope}`), count: true, phone: "tab", keys: "g c", built: true },
	{
		id: "items",
		label: "Items",
		// The org's own apps (Home, Inbox, Chat) end here: a line on the rail before the project's.
		sep: true,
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
			{ id: "planned", label: "Planned", icon: "circle-dashed", query: "?view=planned" },
			{ id: "cycles", label: "Cycles", icon: "refresh-cw", query: "?view=cycles" },
			{ id: "ready", label: "Ready to ship", icon: "rocket", query: "?view=ready" },
		],
	},
	{ id: "docs", label: "Docs", icon: "file-text", level: "scope", href: at("docs"), phone: "more", keys: "g d", built: true },
	{ id: "files", label: "Files", icon: "folder", level: "scope", href: at("files"), phone: "more", keys: "g f", built: true },
	{ id: "photos", label: "Photos", icon: "images", level: "scope", href: at("photos"), phone: "more", built: true, feature: "photos" },
	{ id: "prototypes", label: "Prototypes", icon: "pen-tool", level: "scope", href: at("prototypes"), phone: "more", built: true },
	{ id: "runs", label: "Runs", icon: "play", level: "scope", href: at("runs"), count: true, phone: "more", keys: "g r", built: true, views: [{ id: "chats", label: "Chats", icon: "message-square", path: "chats" }, { id: "running", label: "Running", icon: "loader-circle", path: "running" }, { id: "tests", label: "Tests", icon: "flask-conical", path: "tests" }, { id: "merge-queue", label: "Merge queue", icon: "git-merge", path: "merge-queue" }] },
	{ id: "automations", label: "Automations", icon: "workflow", level: "scope", href: at("automations"), phone: "more", built: true },
	{ id: "apps", label: "Apps", icon: "app-window", level: "scope", href: at("apps"), phone: "more", built: true },
	// Off the rail (spec §2): reached from Home's sidebar, ⌘K, an object's link, or the rail's menu ("More apps").
	{ id: "code", label: "Code", icon: "code-xml", level: "scope", href: at("code"), built: true, rail: false },
	{ id: "insights", label: "Insights", icon: "chart-line", level: "scope", href: at("insights"), built: true, feature: "insights" },
	{ id: "feedback", label: "Feedback", icon: "megaphone", level: "scope", href: at("feedback"), count: true, built: true, feature: "feedback" },
	// The research library (wave 17): a part of Docs (`docs/research`), off the rail; a page under More on a phone.
	{ id: "research", label: "Research", icon: "library", level: "scope", href: at("docs/research"), phone: "more", built: true, rail: false, feature: "research" },
	{ id: "people", label: "People", icon: "users", level: "org", href: (_scope, org) => `/${org}/people`, phone: "more", built: true, rail: false },
	{ id: "agents", label: "Agents", icon: "bot", level: "org", href: (_scope, org) => `/${org}/agents`, phone: "more", built: true, rail: false },
];

const BY_ID = new Map(PLACES.map((p) => [p.id, p]));

export const placeById = (id: string): Place | undefined => BY_ID.get(id);

/** The project apps (`/[org]/[scope]/<id>`) and the org-wide ones (`/[org]/<id>`), by id. */
export const SCOPE_APPS: ReadonlySet<string> = new Set(PLACES.filter((p) => p.level === "scope" && p.id !== "home").map((p) => p.id));
export const ORG_APPS: ReadonlySet<string> = new Set(PLACES.filter((p) => p.level === "org").map((p) => p.id));

/** A place shows unless it is a feature that is off here (Settings › Features). */
const featureOn = (place: Place, off: ReadonlySet<FeatureKey>): boolean => !place.feature || !off.has(place.feature);

const NONE: ReadonlySet<FeatureKey> = new Set();

/** The rail's apps: the places in order, less the ones the person hid and the features turned off. */
export const railPlaces = (hidden: readonly string[] = [], off: ReadonlySet<FeatureKey> = NONE): Place[] => PLACES.filter((p) => p.rail !== false && !hidden.includes(p.id) && featureOn(p, off));

/** The places kept off the rail (`rail: false`), less the features turned off: the rail's menu lists them. */
export const offRailPlaces = (off: ReadonlySet<FeatureKey> = NONE): Place[] => PLACES.filter((p) => p.rail === false && featureOn(p, off));

/** Every place of a scope's Home sidebar: on the rail or not, less the hidden ones and the features turned off. */
export const homePlaces = (hidden: readonly string[] = [], off: ReadonlySet<FeatureKey> = NONE): Place[] => PLACES.filter((p) => p.id !== "home" && !hidden.includes(p.id) && featureOn(p, off));

const PHONE_TABS = ["home", "inbox", "items", "chat"];

/** The phone's tabs (Home, Inbox, Items, Chat; More is the shell's own) and its More sheet. */
export const phoneTabs = (): Place[] => PLACES.filter((p) => p.phone === "tab").sort((a, b) => PHONE_TABS.indexOf(a.id) - PHONE_TABS.indexOf(b.id));
export const phoneMore = (off: ReadonlySet<FeatureKey> = NONE): Place[] => PLACES.filter((p) => p.phone === "more" && featureOn(p, off));

/** The shell's pages that are not places (no rail button), named so a tab and the phone's top bar can say what they are. */
const PAGES: Readonly<Record<string, { label: string; icon: IconName }>> = {
	settings: { label: "Settings", icon: "settings" },
	mods: { label: "Mods", icon: "puzzle" },
	pinned: { label: "Pinned", icon: "pin" },
	history: { label: "History", icon: "history" },
};

/**
 * A shell page by its address: a place, or one of the pages with no rail button (`/[org]/settings`, `/[org]/mods`,
 * `/[org]/pinned`, `/[org]/[scope]/settings`, `/[org]/[scope]/history`…). `rest` is what follows the page's own segment.
 */
export function pageOfPath(pathname: string, org: string): { scope: Scope | null; id: string; label: string; icon?: IconName; rest: string[] } | null {
	const at = placeOfPath(pathname, org);
	const parts = pathname.replace(/\/+$/, "").split("/").filter(Boolean).slice(1);
	if (at) {
		const known = placeById(at.app) ?? PAGES[at.app];
		if (!known) return null;
		return { scope: at.scope, id: at.app, label: known.label, icon: known.icon, rest: parts.slice(at.scope ? 2 : 1) };
	}
	const page = parts[0] ? PAGES[parts[0]] : undefined;
	return page ? { scope: null, id: parts[0]!, label: page.label, icon: page.icon, rest: parts.slice(1) } : null;
}

/** Where an address is in the shell: its scope (null for an org-wide app) and its app. Null outside the shell. */
export function placeOfPath(pathname: string, org: string): { scope: Scope | null; app: string } | null {
	const base = `/${org}`;
	const path = pathname.replace(/\/+$/, "");
	if (!path.startsWith(`${base}/`)) return null;
	const [first = "", second] = path.slice(base.length + 1).split("/");
	// The org's settings are marked on the rail as a project's are.
	if (ORG_APPS.has(first) || first === "settings") return { scope: null, app: first };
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

const PIN_PLACE: Record<string, string> = { doc: "docs", file: "files", run: "runs", automation: "automations", app: "apps", prototype: "prototypes", photo: "photos" };

/** Whether a pin still has a page: a canvas or a calendar entry pinned before its app was removed stays kept, not shown. */
export const pinShown = (pin: { entityKey: string }): boolean => !/^(canvas|calendar-entry):/.test(pin.entityKey);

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
