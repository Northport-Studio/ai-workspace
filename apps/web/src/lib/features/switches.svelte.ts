/**
 * Settings › Features (D5): insights, feedback, preview, research and photos can be switched on or off for the org, and
 * a project can follow the org or set its own. Photos is off until it is switched on, or the project has photos. Off hides the feature's places, commands, agent tools and inbox sources; what it kept
 * stays. Composer, sidebar, messages and checklist are always on and are not listed.
 *
 * `featureSwitches.changed` counts the switches made in this tab, so the shell reloads what is off after one.
 */
import type { FeatureState } from "@yard/shared/contract";
import type { FeatureKey } from "@yard/shared/mod";
import { api, unwrap } from "#lib/api.ts";

/** The org's features, with the project's own switch when `project` is given. */
export async function loadFeatures(org: string, project?: string | null): Promise<FeatureState[]> {
	const res = await unwrap(api.GET("/v1/orgs/{org}/features", { params: { path: { org }, query: project ? { project } : {} } }));
	return res.features;
}

/** Sets a feature on or off for the org, or for a project (`enabled: null` makes the project follow the org again). */
export async function setFeature(org: string, feature: FeatureKey, enabled: boolean | null, project?: string | null): Promise<FeatureState[]> {
	const res = await unwrap(api.PUT("/v1/orgs/{org}/features/{feature}", { params: { path: { org, feature } }, body: { enabled, project: project ?? null } }));
	featureSwitches.changed += 1;
	return res.features;
}

/** Hides a feature for the signed-in person alone (`hidden: false` takes their own switch away again). */
export async function setMine(org: string, feature: FeatureKey, hidden: boolean): Promise<FeatureState[]> {
	const res = await unwrap(api.PUT("/v1/orgs/{org}/features/{feature}", { params: { path: { org, feature } }, body: { enabled: hidden ? false : null, me: true } }));
	featureSwitches.changed += 1;
	return res.features;
}

/** The features that are off for the person, from a list: off here, or hidden by their own switch. */
export const offOf = (features: readonly FeatureState[]): FeatureKey[] => features.filter((f) => !f.enabled || f.user === false).map((f) => f.key);

class FeatureSwitches {
	changed = $state(0);
}

export const featureSwitches = new FeatureSwitches();
