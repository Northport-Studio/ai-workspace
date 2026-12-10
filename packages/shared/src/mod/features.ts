/**
 * Yard's own features (plan 05). Under them is the core: the agent in a project folder, the entity store, events,
 * permissions and computers. A feature is the part of the core a mod switches: any mod whose `mod.json` says
 * `feature: <key>` is it, whatever the mod is called (By Yard's, a copy under another name, an imported one), and the
 * feature is on wherever one of those mods is on. This table names no mod: it holds only what the core itself serves
 * for the feature (its REST routes and `yard` commands, since the API runs no mod code), so turning the mod off takes
 * them away and turning it on brings them back. Its data stays either way. Pages, addresses and modules are the mod's
 * own (`mods/<mod>/views/page.json`, `mods/<mod>/pages/`).
 *
 * A leaf module: the contract, the API and the web app all read it.
 */

export const FEATURES = ["actions", "insights", "health", "feedback", "prototypes", "hosting", "plan", "messages", "docs", "sidebar", "composer", "preview", "running", "everything", "studio"] as const;
export type FeatureKey = (typeof FEATURES)[number];

export interface FeatureDef {
	name: string;
	/** `yard` commands (box CLI ops) that belong to it: an exact op, or a prefix ending in `.`. */
	ops: readonly string[];

	/**
	 * Its REST routes, as the OpenAPI document writes them without `/v1`: a path that holds every route under it
	 * (`/actions` is `/actions/{id}/runs` too), or `METHOD /path` for that one route alone. With the feature off where
	 * a request's rows are, they answer 404 (`apps/api/src/lib/features.ts`). A sheet (`/sheets/{id}`) belongs to the
	 * feature of its kind instead (`featureOfSheet`).
	 */
	routes: readonly string[];
}

export const FEATURE_DEFS: Record<FeatureKey, FeatureDef> = {
	actions: {
		name: "Actions",
		ops: ["actions."],

		routes: ["/workspaces/{ws}/actions", "/actions", "/action-versions", "/workspaces/{ws}/action-runs", "/action-runs", "/workspaces/{ws}/action-secrets", "/action-secrets", "/workspaces/{ws}/action-toolbox", "/workspaces/{ws}/action-settings", "/workspaces/{ws}/action-tools"],
	},
	insights: { name: "Insights", ops: ["insights."], routes: ["/workspaces/{ws}/insights", "/insights", "/workspaces/{ws}/stats"] },
	health: {
		name: "Health checks",
		ops: ["monitors.", "incidents."],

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
	feedback: { name: "Feedback", ops: ["feedback", "feedback."], routes: ["/workspaces/{ws}/feedback", "/feedback-entries", "/feedback-forms"] },
	// Rounds and screens live in the canvas's documents: no routes of their own.
	prototypes: { name: "Prototypes", ops: [], routes: [] },
	hosting: {
		name: "App hosting",
		ops: ["apps.", "previews."],

		// Not `/hosted/auth/ticket`: it also signs a box's own port previews, which are the core's.
		routes: ["/workspaces/{ws}/apps", "/workspaces/{ws}/app-environments", "/containers/{id}/apps", "/containers/{id}/previews", "/orgs/{org}/repos/{repo}/apps", "/chats/{id}/messages/{messageId}/apps"],
	},
	plan: { name: "Plan", ops: ["task."], routes: ["/workspaces/{ws}/tasks", "/tasks", "/workspaces/{ws}/cycles", "/cycles", "/cycle-goals", "/workspaces/{ws}/calendar", "/calendar-entries"] },
	// Its parts are the sidebar's rows and the conversations' chats: no page of its own.
	messages: { name: "Messages", ops: ["conversation."], routes: ["/workspaces/{ws}/conversations", "/conversations", "/conversation-messages", "/workspaces/{ws}/message-files", "/containers/{id}/conversation"] },
	docs: {
		name: "Docs",
		ops: ["docs."],

		routes: ["/workspaces/{ws}/docs", "/workspaces/{ws}/doc-shares", "/orgs/{org}/doc-shares", "/workspaces/{ws}/doc-edits", "/doc-edits", "/workspaces/{ws}/doc-edit-batches", "/workspaces/{ws}/migrate-docs"],
	},
	// The workspace shell's own parts (the whole app as mods, so it can go back to a plain chat). They own no data and
	// no routes: off, the part leaves the screen and a minimal stand-in takes its place (`shellParts` below).
	// Off, the sidebar gives way to a compact switcher at the top.
	sidebar: { name: "Sidebar", ops: [], routes: [] },
	// Off, chats read only, with a hint to turn Composer on; agents still post, and messages already sent stay.
	composer: { name: "Composer", ops: [], routes: [] },
	// The agent's look at the app it runs. Port previews and publishing stay App hosting's (`previews.`).
	preview: { name: "Preview", ops: [], routes: [] },
	// What agents left running: its page, sidebar row and phone tab. Stopping a server stays the core's.
	running: { name: "Running", ops: [], routes: [] },
	// The one place to browse anything (Files and Search redirect to it). ⌘K search stays the core's.
	everything: { name: "Everything", ops: [], routes: [] },
	// The workspace's content studio: videos, clips, voice and templates are entities of the studio mod's kinds, read
	// and changed through the entity store and its actions, and its agent works in `studio/` of the home. No routes of
	// its own.
	studio: { name: "Studio", ops: [], routes: [] },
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

/** The feature a mod's `feature` field names, when it is one. Any mod may be a feature: the person chose to install it. */
export function featureOfMod(feature: string | null | undefined): FeatureKey | null {
	return feature && isFeature(feature) ? feature : null;
}

/**
 * The mods here that are a feature (their `feature`), the one to turn on first: a mod of the person's or the
 * workspace's own (a copy under any name, an imported one) before Yard's.
 */
export function featureMods<T extends { id: string; feature?: string | null; source?: string }>(mods: readonly T[], key: FeatureKey): T[] {
	return mods.filter((mod) => mod.feature === key).sort((a, b) => Number(a.source === "byyard") - Number(b.source === "byyard"));
}

/** What a page or a refused command says when its feature is off. */
export const featureOffMessage = (key: FeatureKey): string => `${FEATURE_DEFS[key].name} is turned off here. Turn the ${FEATURE_DEFS[key].name} mod on in Mods to use it again; nothing it kept was removed.`;

