/**
 * Yard's core features (spec D5). They are part of Yard, not mods: a mod is an add-on (an integration such as Jira,
 * local models, or something someone made). Five of them can be switched, per org and per project, in Settings ›
 * Features (`feature_switch`, `apps/api/src/lib/features.ts`): Insights, Feedback, Preview, Research (the research
 * library, wave 17) and Photos, which alone is off until someone turns it on (`OFF_BY_DEFAULT`).
 * Off, a feature's places, commands, agent tools and inbox sources leave; its data stays, and turning it back on
 * brings everything back. The composer, the sidebar, messages and checklists are always on (`ALWAYS_ON`).
 *
 * This table holds what the core serves for each switchable feature: its `yard` commands (box CLI ops) and its REST
 * routes, which answer 404 while it is off where the request's rows are.
 *
 * A leaf module: the contract, the API and the web app all read it.
 */

export const FEATURES = ["insights", "feedback", "preview", "research", "photos"] as const;
export type FeatureKey = (typeof FEATURES)[number];

/**
 * The features that are off where nobody switched them: most projects never need them. A project that already uses one
 * (it has photos or albums) has it on all the same (`featureStates`), so nothing in use disappears.
 */
export const OFF_BY_DEFAULT: ReadonlySet<FeatureKey> = new Set<FeatureKey>(["photos"]);

/** The core parts that cannot be switched off: they were mods once (plan 05) and their data is the core's now. */
export const ALWAYS_ON = ["composer", "sidebar", "messages", "checklist"] as const;
export type AlwaysOnKey = (typeof ALWAYS_ON)[number];

/** Where a feature can be switched: the whole org, and each project on its own (a project's switch wins). */
export type FeatureScope = "org" | "project";

export interface FeatureDef {
	name: string;
	/** One line for Settings › Features: what the feature is. */
	description: string;
	/** `yard` commands (box CLI ops) that belong to it: an exact op, or a prefix ending in `.`. */
	ops: readonly string[];
	/**
	 * Its REST routes, as the OpenAPI document writes them without `/v1`: a path that holds every route under it
	 * (`/feedback-entries` is `/feedback-entries/{id}` too), or `METHOD /path` for that one route alone.
	 */
	routes: readonly string[];
}

export const FEATURE_DEFS: Record<FeatureKey, FeatureDef> = {
	insights: {
		name: "Insights",
		description: "Charts and answers about the project's work, chats and databases.",
		ops: ["insights."],
		routes: ["/workspaces/{ws}/insights", "/insights", "/workspaces/{ws}/stats"],
	},
	feedback: {
		name: "Feedback",
		description: "Feedback forms, the feedback inbox and the agent tool that files feedback.",
		ops: ["feedback", "feedback."],
		routes: ["/workspaces/{ws}/feedback", "/feedback-entries", "/feedback-forms"],
	},
	preview: {
		name: "Preview",
		description: "The live preview of the app an agent runs, beside its chat and on an item's Preview tab.",
		ops: [],
		routes: [],
	},
	research: {
		name: "Research",
		description: "The research library: research docs with sources and examples, shared across projects and the org.",
		ops: ["research."],
		routes: ["/projects/{project}/research", "/orgs/{org}/research", "/research"],
	},
	photos: {
		name: "Photos",
		description: "The project's photos and videos by date, with albums and light edits. Off until you turn it on, or the project has photos.",
		ops: [],
		routes: ["/projects/{project}/photos", "/projects/{project}/albums", "/photos", "/albums"],
	},
};

/** The parts of the shell a switchable feature draws; what the layout hides when its feature is off. */
export interface ShellParts {
	preview: boolean;
}

/** Which shell parts show, given the features that are off. */
export function shellParts(off: ReadonlySet<FeatureKey> | readonly FeatureKey[]): ShellParts {
	const set: ReadonlySet<FeatureKey> = off instanceof Set ? off : new Set(off as readonly FeatureKey[]);
	return { preview: !set.has("preview") };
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
 * writes it (`/workspaces/{ws}/insights`), with or without `/v1`; Hono's `:ws` form is read the same.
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

/** What a page or a refused command says when its feature is off. */
export const featureOffMessage = (key: FeatureKey): string => `${FEATURE_DEFS[key].name} is turned off here. Turn it on in Settings › Features to use it again; nothing it kept was removed.`;
