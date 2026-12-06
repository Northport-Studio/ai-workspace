/**
 * Yard's own features as By Yard mods (plan 05). Under them is the core: the agent in a project folder, the entity
 * store, events, permissions and computers. Each feature is a mod in `mods/<mod>/` whose `mod.json` names it under
 * `feature`; the feature is on wherever that mod is on. Its pages, sidebar rows, ⌘K entries, `yard` commands and the
 * parts of the agent's prompt about it are registered here against the feature, so turning the mod off takes them
 * away and turning it on brings them back. Its data stays either way.
 *
 * A leaf module: the contract and the web app both read it.
 */

export const FEATURES = ["actions", "insights", "health", "feedback", "prototypes", "hosting", "plan", "messages", "canvas", "docs"] as const;
export type FeatureKey = (typeof FEATURES)[number];

export interface FeatureDef {
	/** The By Yard mod that is the feature. A copy of it (same id) is the feature too. */
	mod: string;
	name: string;
	/** `yard` commands (box CLI ops) that belong to it: an exact op, or a prefix ending in `.`. */
	ops: readonly string[];
	/** The workspace's places (`apps/web/src/lib/workspace/places.ts`) that are its pages. */
	places: readonly string[];
}

export const FEATURE_DEFS: Record<FeatureKey, FeatureDef> = {
	actions: { mod: "actions", name: "Actions", ops: ["actions."], places: ["actions"] },
	insights: { mod: "insights", name: "Insights", ops: ["insights."], places: ["insights"] },
	health: { mod: "health-checks", name: "Health checks", ops: ["monitors.", "incidents."], places: ["monitors"] },
	feedback: { mod: "feedback", name: "Feedback", ops: ["feedback", "feedback."], places: ["feedback"] },
	prototypes: { mod: "prototypes", name: "Prototypes", ops: [], places: ["prototypes", "prototype"] },
	hosting: { mod: "hosting", name: "App hosting", ops: ["apps.", "previews."], places: ["apps"] },
	plan: { mod: "plan", name: "Plan", ops: ["task."], places: ["plan", "calendar"] },
	messages: { mod: "messages", name: "Messages", ops: ["conversation."], places: [] },
	canvas: { mod: "canvas", name: "Canvas", ops: ["canvases."], places: ["canvases"] },
	docs: { mod: "docs", name: "Docs", ops: ["docs."], places: [] },
};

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

/** The feature a mod is, when it is one: only the feature's own mod id may claim it. */
export function featureOfMod(modId: string, feature: string | undefined): FeatureKey | null {
	return feature && isFeature(feature) && FEATURE_DEFS[feature].mod === modId ? feature : null;
}

/** What a page or a refused command says when its feature is off. */
export const featureOffMessage = (key: FeatureKey): string => `${FEATURE_DEFS[key].name} is turned off here. Turn the ${FEATURE_DEFS[key].name} mod on in Mods to use it again; nothing it kept was removed.`;
