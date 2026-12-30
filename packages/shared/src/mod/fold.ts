/**
 * Which By Yard mods stay mods and which fold into a core object (plan D, DM42; default D5). The fold mechanism itself
 * (`mod.folded_into`, the fold path in `v1/mods.ts`, folded ids that keep resolving) is O59's; each fold step owns
 * its importer. This table is the one place that says where a folded mod's data goes.
 */

/** Mods that stay mods after the model change. Only the meaning of their `workspace_id` keys changes (a project). */
export const STAY_MODS = ["studio", "feedback", "insights", "calendar", "local-models", "jira", "checklist", "composer", "messages", "preview", "sidebar"] as const;
export type StayMod = (typeof STAY_MODS)[number];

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
