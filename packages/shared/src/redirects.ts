/**
 * Every old address and where it goes now (plan D, DM40; table D 4.5), in the decided route contract
 * (master-order Q1): `/[org]/[scope]/[app]/[object]`, scope a project key or `all`, org-wide apps under `/[org]/<app>`.
 *
 * Pure: nothing here fetches. What a row needs to know about the org (a workspace's project key, the item a project
 * container became) it asks `RedirectLookups`, which the web answers from the API (`apps/web/src/lib/shell/legacy.ts`)
 * and the tests answer from a table. A row whose lookup has no answer does not redirect: the old page stays.
 *
 * Each row names the `place` it goes to (`apps/web/src/lib/shell/places.ts`); the web applies a row only once that
 * place's new page is built, so an address never redirects to a page that is not there yet.
 *
 * Unchanged, so not rows here: `/status/<slug>…`, doc share links, `/feedback/<slug>`, `/open-app`,
 * `/v1/hooks/flows/<token>`, `/v1/ping/<token>`, mod webhooks and `<label>.yrd.sh`.
 */
import { foldOf } from "./mod/fold.ts";

/** What a row needs to know about the org. Each answers null when there is nothing (then the row does not apply). */
export interface RedirectLookups {
	/** The project key of a workspace (a project now), by its slug. */
	projectKey(workspace: string): Promise<string | null>;
	/** The `KEY-n` of the item a project container (by slug) or a task (by id) became. */
	itemRef(workspace: string | null, of: { container: string } | { task: string }): Promise<string | null>;
	/** A doc's slug in the project's docs, by its old id; none: the id is used. */
	docSlug?(workspace: string, doc: string): Promise<string | null>;
	/** A canvas's name in the project's canvases, by its old sheet id; none: the id is used. */
	canvasName?(workspace: string, sheet: string): Promise<string | null>;
	/** A prototype's slug, by its old block id; none: the id is used. */
	prototypeSlug?(workspace: string, block: string): Promise<string | null>;
}

/** Where an old address goes: the new address, the row that sent it, and the place it lands in. */
export interface Redirect {
	href: string;
	row: RedirectRowId;
	place: string;
}

export const REDIRECT_ROWS = [
	"ws-home",
	"ws-chat",
	"container",
	"plan",
	"tickets",
	"projects",
	"canvas",
	"doc",
	"inbox",
	"pinned",
	"repos",
	"history",
	"conflicts",
	"computers",
	"accounts",
	"mods",
	"actions",
	"monitors",
	"insights",
	"everything",
	"apps",
	"prototypes",
	"running",
	"terminal",
	"files",
	"search",
	"mod-page",
	"folded-mod",
	"org-runners",
	"org-hosters",
	"org-project",
	"org-item",
	"dialog-settings",
	"dialog-org-settings",
	"dialog-github",
	"dialog-connect",
	"dialog-runners",
	"dialog-runner",
	"dialog-account",
	"ref",
	"settings-section",
	"settings-account",
	"settings-project",
] as const;
export type RedirectRowId = (typeof REDIRECT_ROWS)[number];

/**
 * A container page's tab (and the names from before those), as the item page's `?tab=` value
 * (`apps/web/src/lib/items/tabs.ts`, mapped in `lib/items/legacy-tabs.ts`). Old names fold into the tab that has
 * their content now; null is the item's own address (Conversation).
 */
export const ITEM_TABS: Readonly<Record<string, string | null>> = {
	overview: null,
	page: null,
	talk: null,
	changes: "changes",
	git: "changes",
	context: "context",
	canvas: "context",
	attached: "context",
	docs: "context",
	plan: "plan",
	progress: "plan",
	spec: "plan",
	screens: "screens",
	sheet: "canvas",
	files: "files",
	apps: "preview",
	ports: "preview",
	terminal: "terminals",
	mods: "mods",
	crew: "crew",
};

/** The item tab of an old container tab (`mod:<id>` stays as it is); undefined: not a tab. */
export function itemTab(tab: string): string | null | undefined {
	if (tab.startsWith("mod:")) return tab;
	return tab in ITEM_TABS ? ITEM_TABS[tab] : undefined;
}

/** Workspace pages that are not a mod's: `[...path]` under a workspace is a mod page only when it is none of these. */
const WORKSPACE_PAGES = new Set([
	"c",
	"chat",
	"plan",
	"tickets",
	"projects",
	"canvases",
	"docs",
	"inbox",
	"pinned",
	"repos",
	"history",
	"git",
	"conflicts",
	"computers",
	"accounts",
	"mods",
	"actions",
	"monitors",
	"insights",
	"everything",
	"apps",
	"prototypes",
	"running",
	"terminal",
	"files",
	"search",
	"uploads",
	"b",
	"calendar",
	"studio",
	"feedback",
	"settings",
]);

/** An old task number (`T-42`): the item it became keeps the number (plan D2), in the project's key. */
const TASK_REF = /^T-(\d+)$/i;

/** The item ref an old `T-42` became in the project with key `key`; null when `ref` is not one. */
export function taskRefItem(ref: string, key: string): string | null {
	const m = TASK_REF.exec(ref.trim());
	return m ? `${key}-${Number(m[1])}` : null;
}

/** Text with each old `T-42` mention written as the item it became (`KEY-42`). */
export function rewriteTaskRefs(text: string, key: string): string {
	return text.replace(/(^|[^\w-])T-(\d+)\b/g, (_, before: string, n: string) => `${before}${key}-${Number(n)}`);
}

/**
 * The redirect-row helper for folded mods (O59): a mod that folded into a core app (`@yard/shared/mod` `FOLDED_MODS`)
 * has its old pages land on that app in the project. Null when `mod` did not fold.
 */
export function foldedModRedirect(org: string, key: string, mod: string): Redirect | null {
	const fold = foldOf(mod);
	return fold ? { href: `/${org}/${key}/${fold.into}`, row: "folded-mod", place: fold.into } : null;
}

/** `?a=1&b=2` from pairs, leaving out empty values; "" when there are none. */
function query(pairs: [string, string | null | undefined][]): string {
	const q = new URLSearchParams();
	for (const [k, v] of pairs) if (v !== null && v !== undefined) q.append(k, v);
	const s = q.toString().replace(/=(&|$)/g, "$1");
	return s ? `?${s}` : "";
}

const enc = (s: string) => encodeURIComponent(s);
const encPath = (p: string) => p.split("/").filter(Boolean).map(enc).join("/");

function segmentsOf(pathname: string): string[] {
	return pathname
		.split("/")
		.filter(Boolean)
		.map((s) => {
			try {
				return decodeURIComponent(s);
			} catch {
				return s;
			}
		});
}

/** The query dialogs that open over any page of an org, and the settings page each became. First match wins. */
async function dialogRedirect(org: string, params: URLSearchParams, path: string[], lookups: RedirectLookups): Promise<Redirect | null> {
	const settings = (section: string, extra: [string, string | null][] = []) => `/${org}/settings/${section}${query(extra)}`;
	const orgSection = params.get("org-settings");
	if (orgSection !== null) return { href: settings(orgSection || "general"), row: "dialog-org-settings", place: "settings" };
	const wsSettings = params.get("settings");
	if (wsSettings !== null) {
		// A workspace's own settings dialog: the project's section of the org's settings.
		const key = path[0] === "w" && path[1] ? await lookups.projectKey(path[1]) : null;
		return { href: settings("projects", [["project", key], ["tab", wsSettings || null]]), row: "dialog-settings", place: "settings" };
	}
	if (params.has("connect-repos") || params.has("github")) return { href: settings("github"), row: "dialog-github", place: "settings" };
	if (params.has("connect")) return { href: settings("machines", [["connect", params.get("connect") || null]]), row: "dialog-connect", place: "settings" };
	const runner = params.get("runner");
	if (runner) return { href: settings("machines", [["machine", runner], ["tab", params.get("runner-tab")]]), row: "dialog-runner", place: "settings" };
	if (params.has("runners")) return { href: settings("machines"), row: "dialog-runners", place: "settings" };
	const account = params.get("account");
	if (account !== null) {
		if (account === "agents" || account === "accounts") return { href: settings("agents"), row: "dialog-account", place: "settings" };
		return { href: settings("account", [["tab", account || null]]), row: "dialog-account", place: "settings" };
	}
	return null;
}

/**
 * Where an old address in org `org` goes now, or null when it is not an old address (or a lookup has no answer).
 * `pathname` is the whole path (`/north/w/main/c/fix-login`), `search` its query.
 */
export async function resolveRedirect(org: string, pathname: string, search: string | URLSearchParams, lookups: RedirectLookups): Promise<Redirect | null> {
	const params = typeof search === "string" ? new URLSearchParams(search) : search;
	const all = segmentsOf(pathname);
	if (all[0] !== org) return null;
	const path = all.slice(1);

	const ref = params.get("ref");
	if (ref?.startsWith("task:")) {
		const task = ref.slice(5);
		const workspace = path[0] === "w" ? (path[1] ?? null) : null;
		const item = await lookups.itemRef(workspace, { task });
		if (item) return { href: `/${org}/${keyOf(item)}/items/${item}`, row: "ref", place: "items" };
	}

	const dialog = await dialogRedirect(org, params, path, lookups);
	if (dialog) return dialog;

	const [first, second] = path;
	if (first === "settings" && second) {
		const settings = settingsRedirect(org, second, path.slice(2), params);
		if (settings) return settings;
	}
	if (first === "runners" && !second) return { href: `/${org}/settings/machines`, row: "org-runners", place: "settings" };
	if (first === "hosters" && !second) return { href: `/${org}/settings/machines${query([["tab", "hosting"]])}`, row: "org-hosters", place: "settings" };
	if (first === "p" && second && /^[A-Za-z][A-Za-z0-9]{1,5}$/.test(second)) return { href: `/${org}/${second.toUpperCase()}${path.slice(2).length ? `/${encPath(path.slice(2).join("/"))}` : ""}`, row: "org-project", place: "home" };
	if (first === "i" && second && /^[A-Za-z][A-Za-z0-9]{1,5}-\d+$/.test(second)) {
		const item = second.toUpperCase();
		return { href: `/${org}/${keyOf(item)}/items/${item}`, row: "org-item", place: "items" };
	}
	// A folded mod's page in the new shape (`/[org]/[KEY]/mods/<mod>`): the app it folded into.
	if (first && /^[A-Z][A-Z0-9]{1,5}$/.test(first) && second === "mods" && path[2]) return foldedModRedirect(org, first, path[2]);
	if (first !== "w" || !second) return null;
	return workspaceRedirect(org, second, path.slice(2), params, lookups);
}

const keyOf = (itemRef: string) => itemRef.slice(0, itemRef.lastIndexOf("-"));

/**
 * The settings sections whose names changed (plan O §4.3), under `/[org]/settings/<id>`: the org dialog's old ids and
 * the account dialog's old tabs (one flat list of ids now, so the person's own GitHub and API keys took new names).
 */
export const SETTINGS_SECTION_RENAMES: Readonly<Record<string, string>> = {
	vault: "secrets",
	repositories: "github",
	profile: "account",
	email: "notifications",
	context: "agent-context",
};

/** The account dialog's tabs (`?account=<tab>`, `/settings/account?tab=<tab>`) and the section each is now. */
export const ACCOUNT_TAB_SECTIONS: Readonly<Record<string, string>> = {
	profile: "account",
	appearance: "appearance",
	context: "agent-context",
	composer: "composer",
	security: "security",
	email: "notifications",
	agents: "agents",
	accounts: "agents",
	github: "github-accounts",
	integrations: "logins",
	"api-keys": "personal-api-keys",
};

/** A workspace settings dialog's tabs (`?settings=<tab>`) and the project section each is now. */
export const PROJECT_TAB_SECTIONS: Readonly<Record<string, string>> = {
	general: "general",
	agents: "agents",
	runner: "access",
	resources: "resources",
	processes: "processes",
	repositories: "repos",
	access: "members",
	"field-access": "field-access",
	projects: "items",
	actions: "automations",
};

/** `/[org]/settings/…` addresses that moved within settings; null when the address is a section as it is. */
function settingsRedirect(org: string, section: string, rest: string[], params: URLSearchParams): Redirect | null {
	if (rest.length) return null;
	const kept = (drop: string[]) => query([...params].filter(([k]) => !drop.includes(k)));
	if (section === "projects") {
		// A workspace's settings dialog (`dialog-settings`): the project's own settings, under its scope.
		const key = params.get("project")?.toUpperCase() ?? "";
		if (!/^[A-Z][A-Z0-9]{1,5}$/.test(key)) return null;
		const tab = params.get("tab");
		const to = (tab && PROJECT_TAB_SECTIONS[tab]) || "general";
		return { href: `/${org}/${key}/settings/${to}${kept(["project", "tab"])}`, row: "settings-project", place: "settings" };
	}
	if (section === "account") {
		const tab = params.get("tab");
		if (tab === null) return null;
		const to = ACCOUNT_TAB_SECTIONS[tab] ?? "account";
		return { href: `/${org}/settings/${to}${kept(["tab"])}`, row: "settings-account", place: "settings" };
	}
	const renamed = SETTINGS_SECTION_RENAMES[section];
	return renamed ? { href: `/${org}/settings/${renamed}${kept([])}`, row: "settings-section", place: "settings" } : null;
}

async function workspaceRedirect(org: string, workspace: string, rest: string[], params: URLSearchParams, lookups: RedirectLookups): Promise<Redirect | null> {
	const key = await lookups.projectKey(workspace);
	if (!key) return null;
	const at = (app: string, tail = "", q = "") => `/${org}/${key}${app ? `/${app}` : ""}${tail ? `/${tail}` : ""}${q}`;
	const [page = "", a, b] = rest;
	const go = (row: RedirectRowId, place: string, href: string): Redirect => ({ row, place, href });

	switch (page) {
		case "":
			return go("ws-home", "home", at(""));
		case "chat": {
			const id = params.get("id") ?? a;
			return go("ws-chat", "chat", id ? `/${org}/chat/${enc(id)}` : `/${org}/chat${query([["project", key]])}`);
		}
		case "c": {
			if (!a) return go("projects", "items", at("items"));
			const item = await lookups.itemRef(workspace, { container: a });
			if (!item) return null;
			// The tab in the path (`c/<slug>/<tab>`) or, as the old pages wrote it, `?tab=<view>`.
			const old = b ?? params.get("tab");
			const tab = old ? itemTab(old) : null;
			return go("container", "items", at("items", item, query([["tab", tab ?? null]])));
		}
		case "plan": {
			const task = params.get("task");
			if (task) {
				const item = taskRefItem(task, key) ?? (await lookups.itemRef(workspace, { task }));
				if (item) return go("plan", "items", at("items", item));
			}
			const cycle = params.get("cycle");
			return go("plan", "items", at("items", "", query([["milestone", cycle]])));
		}
		case "tickets":
			return go("tickets", "items", at("items"));
		case "projects":
			return go("projects", "items", at("items", "", params.has("closed") ? query([["status", "done"]]) : ""));
		case "canvases": {
			if (!a || a === "main") return go("canvas", "canvas", at("canvas"));
			const name = (await lookups.canvasName?.(workspace, a)) ?? a;
			return go("canvas", "canvas", at("canvas", enc(name)));
		}
		case "docs": {
			const doc = a ?? params.get("doc");
			if (!doc) return go("doc", "docs", at("docs"));
			const slug = (await lookups.docSlug?.(workspace, doc)) ?? doc;
			return go("doc", "docs", at("docs", enc(slug), query([["comment", params.get("comment")]])));
		}
		case "inbox": {
			const q: [string, string | null][] = [["project", key]];
			for (const [k, v] of params) q.push([k, v]);
			return go("inbox", "inbox", `/${org}/inbox${query(q)}`);
		}
		case "pinned":
			return go("pinned", "home", at("", "", "?pinned"));
		case "repos": {
			const base = ".yard/repos";
			if (!a) return go("repos", "files", at("files", base));
			if (b === "file") {
				const file = params.get("path");
				return go("repos", "files", at("files", `${base}/${enc(a)}${file ? `/${encPath(file)}` : ""}`, query([["at", params.get("at")], ["line", params.get("line")]])));
			}
			return go("repos", "files", at("files", `${base}/${enc(a)}`));
		}
		case "history":
		case "git":
			return go("history", "files", at("files", "", "?history"));
		case "conflicts":
			return go("conflicts", "files", at("files", "", query([["conflict", params.get("id") ?? ""]])));
		case "computers":
			return go("computers", "settings", `/${org}/settings/machines${query([["machine", params.get("computer")]])}`);
		case "accounts":
			return go("accounts", "settings", `/${org}/settings/agents`);
		case "mods":
			return (a && foldedModRedirect(org, key, a)) || go("mods", "mods", at("mods", encPath(rest.slice(1).join("/"))));
		case "actions":
			// An action and its runs: the automation it became.
			return go("actions", "automations", at("automations", a ? enc(a) : ""));
		case "monitors": {
			if ((a === "flows" || a === "cron") && b) return go("monitors", "automations", at("automations", enc(b)));
			if (a === "incidents" || a === "status" || a === "runs" || a === "insights") return go("monitors", "automations", at("automations", "", query([["tab", a], ["id", b ?? null]])));
			return go("monitors", "automations", at("automations"));
		}
		case "insights":
			return go("insights", "automations", at("automations", "", query([["tab", "insights"]])));
		case "everything":
			return go("everything", "files", at("files", "", query([["q", params.get("q")], ["kind", params.get("kind")], ["dir", params.get("dir")]])));
		case "apps":
			return go("apps", "apps", at("apps", a ? enc(a) : ""));
		case "prototypes": {
			if (!a) return go("prototypes", "prototypes", at("prototypes"));
			const slug = (await lookups.prototypeSlug?.(workspace, a)) ?? a;
			return go("prototypes", "prototypes", at("prototypes", enc(slug), query([["screen", params.get("screen")]])));
		}
		case "running":
			return go("running", "runs", at("runs"));
		case "terminal":
			return go("terminal", "runs", at("runs", "", "?terminal"));
		case "files":
		case "uploads":
			return go("files", "files", at("files", page === "uploads" ? "uploads" : ""));
		case "b":
			// `b/<board>/<section>/…`: the old board addresses; uploads are a folder of Files now.
			return go("files", "files", at("files", rest[2] === "uploads" ? "uploads" : ""));
		case "search":
			return go("search", "files", at("files", "", query([["q", params.get("q")]])));
		default:
			if (WORKSPACE_PAGES.has(page)) return null;
			// A mod's page (`[...path]`): the app it folded into, else under the project's Mods.
			return foldedModRedirect(org, key, page) ?? go("mod-page", "mods", at("mods", encPath(rest.join("/"))));
	}
}
