/**
 * Yard's own features as By Yard mods (plan 05). Under them is the core: the agent in a project folder, the entity
 * store, events, permissions and computers. Each feature is a mod in `mods/<mod>/` whose `mod.json` names it under
 * `feature`; the feature is on wherever that mod is on. Its pages, sidebar rows, ⌘K entries, REST routes, `yard`
 * commands and the parts of the agent's prompt about it are registered here against the feature, so turning the mod
 * off takes them away and turning it on brings them back. Its data stays either way.
 *
 * A leaf module: the contract, the API and the web app all read it.
 */

export const FEATURES = ["actions", "insights", "health", "feedback", "prototypes", "hosting", "plan", "messages", "docs", "sidebar", "composer", "preview", "running", "everything", "studio"] as const;
export type FeatureKey = (typeof FEATURES)[number];

export interface FeatureDef {
	/** The By Yard mod that is the feature. A copy of it (same id) is the feature too. */
	mod: string;
	name: string;
	/** `yard` commands (box CLI ops) that belong to it: an exact op, or a prefix ending in `.`. */
	ops: readonly string[];
	/** The workspace's places (`apps/web/src/lib/workspace/places.ts`) that are its pages. */
	places: readonly string[];
	/**
	 * Its REST routes, as the OpenAPI document writes them without `/v1`: a path that holds every route under it
	 * (`/actions` is `/actions/{id}/runs` too), or `METHOD /path` for that one route alone. With the feature off where
	 * a request's rows are, they answer 404 (`apps/api/src/lib/features.ts`). A sheet (`/sheets/{id}`) belongs to the
	 * feature of its kind instead (`featureOfSheet`).
	 */
	routes: readonly string[];
	/** It has no page of its own (a part of the frame): its mod declares no `views/page.json`. */
	noPage?: true;
}

export const FEATURE_DEFS: Record<FeatureKey, FeatureDef> = {
	actions: {
		mod: "actions",
		name: "Actions",
		ops: ["actions."],
		places: ["actions"],
		routes: ["/workspaces/{ws}/actions", "/actions", "/action-versions", "/workspaces/{ws}/action-runs", "/action-runs", "/workspaces/{ws}/action-secrets", "/action-secrets", "/workspaces/{ws}/action-toolbox", "/workspaces/{ws}/action-settings", "/workspaces/{ws}/action-tools"],
	},
	insights: { mod: "insights", name: "Insights", ops: ["insights."], places: ["insights"], routes: ["/workspaces/{ws}/insights", "/insights", "/workspaces/{ws}/stats"] },
	health: {
		mod: "health-checks",
		name: "Health checks",
		ops: ["monitors.", "incidents."],
		places: ["monitors"],
		routes: [
			"/workspaces/{ws}/monitors",
			"/monitors",
			"/hooks/flows",
			"/chats/{id}/messages/{messageId}/monitors",
			"/workspaces/{ws}/incidents",
			"/incidents",
			"/incident-drafts",
			"/workspaces/{ws}/status-pages",
			"/status-pages",
			"/status-components",
			"/maintenance",
			"/status-subscribers",
			// The public page by its slug. The links in subscribers' emails (`/status/confirm/…`, `/status/unsubscribe/…`) keep working.
			"/status/{slug}",
		],
	},
	feedback: { mod: "feedback", name: "Feedback", ops: ["feedback", "feedback."], places: ["feedback"], routes: ["/workspaces/{ws}/feedback", "/feedback-entries", "/feedback-forms"] },
	// Rounds and screens live in the canvas's documents: no routes of their own.
	prototypes: { mod: "prototypes", name: "Prototypes", ops: [], places: ["prototypes", "prototype"], routes: [] },
	hosting: {
		mod: "hosting",
		name: "App hosting",
		ops: ["apps.", "previews."],
		places: ["apps"],
		// Not `/hosted/auth/ticket`: it also signs a box's own port previews, which are the core's.
		routes: ["/workspaces/{ws}/apps", "/workspaces/{ws}/app-environments", "/containers/{id}/apps", "/containers/{id}/previews", "/orgs/{org}/repos/{repo}/apps", "/chats/{id}/messages/{messageId}/apps"],
	},
	plan: { mod: "plan", name: "Plan", ops: ["task."], places: ["plan", "calendar"], routes: ["/workspaces/{ws}/tasks", "/tasks", "/workspaces/{ws}/cycles", "/cycles", "/cycle-goals", "/workspaces/{ws}/calendar", "/calendar-entries"] },
	// Its parts are the sidebar's rows and the conversations' chats: no page of its own.
	messages: { mod: "messages", name: "Messages", ops: ["conversation."], places: [], noPage: true, routes: ["/workspaces/{ws}/conversations", "/conversations", "/conversation-messages", "/workspaces/{ws}/message-files", "/containers/{id}/conversation"] },
	docs: {
		mod: "docs",
		name: "Docs",
		ops: ["docs."],
		places: [],
		routes: ["/workspaces/{ws}/docs", "/workspaces/{ws}/doc-shares", "/orgs/{org}/doc-shares", "/workspaces/{ws}/doc-edits", "/doc-edits", "/workspaces/{ws}/doc-edit-batches", "/workspaces/{ws}/migrate-docs"],
	},
	// The workspace shell's own parts (the whole app as mods, so it can go back to a plain chat). They own no data and
	// no routes: off, the part leaves the screen and a minimal stand-in takes its place (`shellParts` below).
	// Off, the sidebar gives way to a compact switcher at the top.
	sidebar: { mod: "sidebar", name: "Sidebar", ops: [], places: [], routes: [], noPage: true },
	// Off, chats read only, with a hint to turn Composer on; agents still post, and messages already sent stay.
	composer: { mod: "composer", name: "Composer", ops: [], places: [], routes: [], noPage: true },
	// The agent's look at the app it runs. Port previews and publishing stay App hosting's (`previews.`).
	preview: { mod: "preview", name: "Preview", ops: [], places: [], routes: [], noPage: true },
	// What agents left running: its page, sidebar row and phone tab. Stopping a server stays the core's.
	running: { mod: "running", name: "Running", ops: [], places: ["running"], routes: [] },
	// The one place to browse anything (Files and Search redirect to it). ⌘K search stays the core's.
	everything: { mod: "everything", name: "Everything", ops: [], places: ["files"], routes: [] },
	// The workspace's content studio: videos, clips, voice and templates are entities of the studio mod's kinds, read
	// and changed through the entity store and its actions, and its agent works in `studio/` of the home. No routes of
	// its own.
	studio: { mod: "studio", name: "Studio", ops: [], places: ["studio"], routes: [] },
};

/** The parts of the workspace shell each shell feature draws; what the layout hides when its feature is off. */
export interface ShellParts {
	sidebar: boolean;
	composer: boolean;
	preview: boolean;
	running: boolean;
	everything: boolean;
}

/** Which shell parts show, given the features that are off. Everything on is the full shell; all off, a plain chat. */
export function shellParts(off: ReadonlySet<FeatureKey> | readonly FeatureKey[]): ShellParts {
	const set: ReadonlySet<FeatureKey> = off instanceof Set ? off : new Set(off as readonly FeatureKey[]);
	return { sidebar: !set.has("sidebar"), composer: !set.has("composer"), preview: !set.has("preview"), running: !set.has("running"), everything: !set.has("everything") };
}

const isFeature = (value: string): value is FeatureKey => (FEATURES as readonly string[]).includes(value);
export { isFeature };

/** The feature a `yard` command belongs to, or null for the core's. */
export function featureOfOp(op: string): FeatureKey | null {
	for (const key of FEATURES) {
		if (FEATURE_DEFS[key].ops.some((o) => (o.endsWith(".") ? op.startsWith(o) : op === o))) return key;
	}
	return null;
}

/** The feature a workspace place is a page of, or null. */
export function featureOfPlace(place: string): FeatureKey | null {
	return FEATURES.find((key) => FEATURE_DEFS[key].places.includes(place)) ?? null;
}

/**
 * The feature a REST route belongs to, or null for the core's. `path` is the route's pattern as the OpenAPI document
 * writes it (`/workspaces/{ws}/actions`), with or without `/v1`; Hono's `:ws` form is read the same.
 */
export function featureOfRoute(method: string, path: string): FeatureKey | null {
	const route = path.replace(/^\/v1(?=\/)/, "").replace(/:(\w+)(\{[^}]*\})?/g, "{$1}");
	const verb = method.toUpperCase();
	for (const key of FEATURES) {
		for (const entry of FEATURE_DEFS[key].routes) {
			const space = entry.indexOf(" ");
			if (space > 0) {
				if (entry.slice(0, space) === verb && entry.slice(space + 1) === route) return key;
			} else if (route === entry || route.startsWith(`${entry}/`)) return key;
		}
	}
	return null;
}

/** The feature a sheet belongs to by its kind: a document kept apart is Docs'. */
export function featureOfSheet(kind: string): FeatureKey | null {
	return kind === "tab" ? "docs" : null;
}

/** The feature a mod is, when it is one: only the feature's own mod id may claim it. */
export function featureOfMod(modId: string, feature: string | undefined): FeatureKey | null {
	return feature && isFeature(feature) && FEATURE_DEFS[feature].mod === modId ? feature : null;
}

/** What a page or a refused command says when its feature is off. */
export const featureOffMessage = (key: FeatureKey): string => `${FEATURE_DEFS[key].name} is turned off here. Turn the ${FEATURE_DEFS[key].name} mod on in Mods to use it again; nothing it kept was removed.`;

/**
 * Yard's own modules a view may draw (`module: { src: "yard:<mod>" }`): each feature's page, named by its mod. A By
 * Yard mod's `views/page.json` draws its page this way, so the page is the mod's view: a copy may draw it elsewhere,
 * next to its own elements, or replace it.
 */
export const yardModules = (): string[] => FEATURES.filter((key) => !FEATURE_DEFS[key].noPage).map((key) => `yard:${FEATURE_DEFS[key].mod}`);

export const isYardModule = (src: string): boolean => yardModules().includes(src);

/** The feature whose page a module is (`yard:health-checks` → `health`), or null. */
export function featureOfModule(src: string): FeatureKey | null {
	if (!src.startsWith("yard:")) return null;
	const mod = src.slice("yard:".length);
	return FEATURES.find((key) => FEATURE_DEFS[key].mod === mod && !FEATURE_DEFS[key].noPage) ?? null;
}
