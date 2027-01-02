/**
 * Settings › Features (spec D5): where each switchable core feature (`@yard/shared/mod` FEATURES) is on or off. A
 * project's switch wins over its org's; no switch means on, except for the features that are off by default
 * (`OFF_BY_DEFAULT`: Photos), which are on only in a project that already holds something of theirs. A person's own switch (scope `user`, from a personal
 * install of the old mod) can only hide a feature for them. Off hides the feature (its routes answer 404 through
 * `features.ts`, its commands are refused, the agent's prompt leaves it out, the web leaves its places out); nothing
 * it kept is touched. The rows started as copies of the old mods' installs (migration 0178).
 */
import { and, eq, inArray } from "drizzle-orm";
import { FEATURES, isFeature, OFF_BY_DEFAULT, type FeatureKey } from "@yard/shared/mod";
import type { Db } from "../db/client.ts";
import { featureSwitch, object, photo } from "../db/schema/index.ts";

/** Where a feature is asked about: the org, and the project (the new project; a workspace's id) when there is one. */
export interface FeaturePlace {
	orgId: string;
	/** The project in view: `workspaceId` of a `ModPlace`. Empty for the org alone. */
	workspaceId?: string | null;
	/** The person asking: their own switch, when they have one, can turn a feature off for them alone. */
	userId?: string | null;
}

export interface FeatureState {
	key: FeatureKey;
	/** On here: `on`, and not hidden by the person's own switch. */
	enabled: boolean;
	/** On here for everyone: the project's switch, else the org's, else the default (and in use, when that is off). */
	on: boolean;
	/** The org's own switch (without one: the feature's default). */
	org: boolean;
	/** The project's own switch; null when the project has none (it follows the org) or there is no project. */
	project: boolean | null;
	/** The person's own switch; null without one (or without a person). */
	user: boolean | null;
}

/**
 * Whether the project has photos or an album: Photos stays on there though nobody switched it on. Two index lookups of
 * one row, asked only where neither the project nor the org has a switch for it.
 */
async function hasPhotos(db: Db, projectId: string): Promise<boolean> {
	const [photos, albums] = await Promise.all([
		db.select({ id: photo.id }).from(photo).where(eq(photo.projectId, projectId)).limit(1),
		db
			.select({ id: object.id })
			.from(object)
			.where(and(eq(object.projectId, projectId), eq(object.kind, "album")))
			.limit(1),
	]);
	return photos.length > 0 || albums.length > 0;
}

/** Every switchable feature's state at a place. */
export async function featureStates(db: Db, place: FeaturePlace): Promise<FeatureState[]> {
	const scopeIds = [place.orgId, ...(place.workspaceId ? [place.workspaceId] : []), ...(place.userId ? [place.userId] : [])];
	const rows = await db
		.select({ feature: featureSwitch.feature, scope: featureSwitch.scope, scopeId: featureSwitch.scopeId, enabled: featureSwitch.enabled })
		.from(featureSwitch)
		.where(and(eq(featureSwitch.orgId, place.orgId), inArray(featureSwitch.scopeId, scopeIds)));
	const switchOf = (key: FeatureKey, scope: string, id: string | null | undefined): boolean | null => (id ? (rows.find((r) => r.feature === key && r.scope === scope && r.scopeId === id)?.enabled ?? null) : null);
	const states: FeatureState[] = [];
	for (const key of FEATURES) {
		const own = switchOf(key, "org", place.orgId);
		const org = own ?? !OFF_BY_DEFAULT.has(key);
		const project = switchOf(key, "project", place.workspaceId);
		const user = switchOf(key, "user", place.userId);
		const inUse = key === "photos" && own === null && project === null && !!place.workspaceId && (await hasPhotos(db, place.workspaceId));
		const on = project ?? (org || inUse);
		states.push({ key, enabled: on && user !== false, on, org, project, user });
	}
	return states;
}

/** The switchable features that are off at a place. */
export async function featuresOffAt(db: Db, place: FeaturePlace): Promise<FeatureKey[]> {
	return (await featureStates(db, place)).filter((s) => !s.enabled).map((s) => s.key);
}

/**
 * Turns a feature on or off for the org (`project` and `user` left out), one project, or one person (`user`: their own
 * switch). `enabled: null` on a project or a person takes its own switch away, so it follows the org again; on the org
 * it goes back to the feature's default.
 */
export async function setFeature(db: Db, input: { orgId: string; feature: string; project?: string | null; user?: string | null; enabled: boolean | null; by: string | null }): Promise<void> {
	if (!isFeature(input.feature)) throw new Error(`not a feature: ${input.feature}`);
	const scope = input.user ? "user" : input.project ? "project" : "org";
	const scopeId = input.user ?? input.project ?? input.orgId;
	const where = and(eq(featureSwitch.orgId, input.orgId), eq(featureSwitch.feature, input.feature), eq(featureSwitch.scope, scope), eq(featureSwitch.scopeId, scopeId));
	if (input.enabled === null) {
		if (scope !== "org" || OFF_BY_DEFAULT.has(input.feature)) await db.delete(featureSwitch).where(where);
		else await db.update(featureSwitch).set({ enabled: true, updatedBy: input.by, updatedAt: new Date() }).where(where);
		return;
	}
	await db
		.insert(featureSwitch)
		.values({ orgId: input.orgId, feature: input.feature, scope, scopeId, enabled: input.enabled, updatedBy: input.by })
		.onConflictDoUpdate({ target: [featureSwitch.orgId, featureSwitch.feature, featureSwitch.scope, featureSwitch.scopeId], set: { enabled: input.enabled, updatedBy: input.by, updatedAt: new Date() } });
}
