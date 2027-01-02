/**
 * The old mods of the switchable core features (spec D5: insights, feedback, preview), for clients from
 * before (the `yard` CLI ≤ 0.73 and its `yard mod on|off|show`). They have no mod here any more: migration 0178 copied
 * their installs to `feature_switch`, and this keeps writes and reads made under the old ids going there too, so a
 * switch made the old way still works and nothing is written to `mod_install` again.
 *
 *   scope org        -> the org's switch
 *   scope workspace  -> the project's switch (a workspace is a project)
 *   scope project    -> the switch of the project the old container-project is in
 *   scope user       -> the person's own switch (it can only hide the feature for them)
 */
import { and, eq, inArray } from "drizzle-orm";
import type { ModDetail } from "@yard/shared/contract";
import { FEATURE_DEFS, isCoreFeatureMod, isFeature, type FeatureKey } from "@yard/shared/mod";
import type { Db } from "../../db/client.ts";
import { featureSwitch } from "../../db/schema/index.ts";
import { featureStates, setFeature } from "../feature-switch.ts";

/** Where the old client stands. */
export interface CompatPlace {
	orgId: string;
	workspaceId: string;
	userId: string;
}

/** A switchable feature named by its old mod id; null for any other id. */
export const featureOfModId = (id: string): FeatureKey | null => (isCoreFeatureMod(id) && isFeature(id) ? id : null);

/** Turns the feature on or off where the old mod switch said. */
export async function setFeatureAsMod(db: Db, place: CompatPlace, feature: FeatureKey, scope: "org" | "workspace" | "project" | "user", enabled: boolean): Promise<void> {
	await setFeature(db, {
		orgId: place.orgId,
		feature,
		project: scope === "workspace" || scope === "project" ? place.workspaceId : null,
		user: scope === "user" ? place.userId : null,
		enabled,
		by: place.userId,
	});
}

/** The feature drawn as the mod it was: By Yard's, on where the switches say, its switches as its installs. */
export async function featureAsMod(db: Db, place: CompatPlace, feature: FeatureKey, can: { canEdit: boolean; canAdmin: boolean }): Promise<ModDetail> {
	const state = (await featureStates(db, place)).find((s) => s.key === feature)!;
	const rows = await db
		.select({ scope: featureSwitch.scope, scopeId: featureSwitch.scopeId, enabled: featureSwitch.enabled, settings: featureSwitch.settings })
		.from(featureSwitch)
		.where(and(eq(featureSwitch.orgId, place.orgId), eq(featureSwitch.feature, feature), inArray(featureSwitch.scopeId, [place.orgId, place.workspaceId, place.userId])));
	const def = FEATURE_DEFS[feature];
	return {
		id: feature,
		name: def.name,
		description: `${def.description} Part of Yard now: switch it in Settings › Features.`,
		by: "Yard",
		icon: null,
		version: "core",
		source: "byyard",
		home: "byyard",
		projectId: null,
		on: state.enabled,
		feature,
		foldedInto: null,
		installs: rows.map((r) => ({ scope: r.scope === "project" ? "workspace" : r.scope, scopeId: r.scopeId, enabled: r.enabled, version: "core", settings: r.settings ?? null })),
		surfaces: [],
		copiedTo: null,
		copiedFrom: null,
		origin: null,
		openDrafts: 0,
		problems: [],
		manifest: null,
		files: {},
		rev: 0,
		history: [],
		drafts: [],
		...can,
	};
}
