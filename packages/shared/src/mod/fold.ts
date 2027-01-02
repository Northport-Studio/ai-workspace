/**
 * Which By Yard mods stay mods and which fold into a core object (plan D, DM42; default D5). The fold mechanism itself
 * (`mod.folded_into`, the fold path in `v1/mods.ts`, folded ids that keep resolving) is O59's; each fold step owns
 * its importer. This table is the one place that says where a folded mod's data goes.
 */

/** The By Yard mods that stay mods (spec D5): add-ons only. Only the meaning of their `workspace_id` keys changes (a project). */
export const STAY_MODS = ["local-models", "jira"] as const;
export type StayMod = (typeof STAY_MODS)[number];

/**
 * Ids that were By Yard mods and are core features now (spec D5): composer, sidebar, messages and checklist are always
 * on; insights, feedback and preview are switched in Settings › Features (`FEATURES`); calendar is gone, and its id
 * stays here so an old install of it never shows as a mod. They are not mods: the
 * Mods page, the catalog and `yard mod` leave them out, and turning one on or off as a mod is a 409 `mod_core`. Their
 * data stays where it was (checklist items, their `mod_kv` values); old installs became `feature_switch` rows.
 */
export const CORE_FEATURE_MODS = ["calendar", "insights", "feedback", "preview", "checklist", "composer", "messages", "sidebar"] as const;
export type CoreFeatureMod = (typeof CORE_FEATURE_MODS)[number];
export const isCoreFeatureMod = (id: string): id is CoreFeatureMod => (CORE_FEATURE_MODS as readonly string[]).includes(id);

/** The core apps a mod can fold into (`mod.json` `foldedInto`, `mod_install.folded_into`). */
export const FOLD_TARGETS = ["items", "automations", "docs", "prototypes", "apps", "runs", "files"] as const;
export type FoldTarget = (typeof FOLD_TARGETS)[number];

/** The core object a folded mod's data is handed to, and the plan step that imports it. */
export interface ModFold {
	into: FoldTarget;
	/** The data step that moves its data (plan D). */
	step: "DM11" | "DM15" | "DM18" | "DM19" | "DM20" | "DM34" | "DM41";
}

export const FOLDED_MODS = {
	tickets: { into: "items", step: "DM11" },
	plan: { into: "items", step: "DM11" },
	"health-checks": { into: "automations", step: "DM20" },
	actions: { into: "automations", step: "DM20" },
	docs: { into: "docs", step: "DM18" },
	prototypes: { into: "prototypes", step: "DM19" },
	hosting: { into: "apps", step: "DM41" },
	running: { into: "runs", step: "DM34" },
	everything: { into: "files", step: "DM15" },
} as const satisfies Record<string, ModFold>;
export type FoldedMod = keyof typeof FOLDED_MODS;

export const isStayMod = (id: string): id is StayMod => (STAY_MODS as readonly string[]).includes(id);
export const foldOf = (id: string): ModFold | null => (Object.hasOwn(FOLDED_MODS, id) ? FOLDED_MODS[id as FoldedMod] : null);
