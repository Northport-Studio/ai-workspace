/**
 * Yard's switchable features (`FEATURES`: insights, feedback, photos…; spec D5) answer 404 where Settings › Features
 * turned them off (`feature-switch.ts`, docs/public/features/features.md). A route is a feature's when
 * `FEATURE_DEFS[…].routes` in `@yard/shared/mod` names it; the place is the one the tenant check already resolved
 * from the request's rows (the workspace, the org, the person, and the project for `/containers/{id}/…`), so a
 * request field never picks where a feature is on. `requireWorkspace`, `requireSheet` and `requireOrgMember` call
 * this after they authorised the caller; the public routes of a feature call it with their row's workspace.
 */
import { RequestError } from "@yard/shared";
import { featureOffMessage, featureOfRoute, type FeatureKey } from "@yard/shared/mod";
import type { Context, MiddlewareHandler } from "hono";
import { routePath } from "hono/route";
import type { AppEnv } from "../app.ts";
import { featuresOff, type ModPlace } from "./mods/catalog.ts";

/** What is off, once per request and place: a handler may pass the tenant check more than once. */
const seen = new WeakMap<Request, Map<string, Promise<FeatureKey[]>>>();
/** Requests refused because their feature is off. */
const refused = new WeakMap<Request, FeatureKey>();

function offAt(c: Context<AppEnv>, place: ModPlace): Promise<FeatureKey[]> {
	let byPlace = seen.get(c.req.raw);
	if (!byPlace) seen.set(c.req.raw, (byPlace = new Map()));
	// The org and the project decide (Settings › Features), and a person's own switch can hide it for them.
	const key = `${place.orgId}|${place.workspaceId}|${place.userId}`;
	let found = byPlace.get(key);
	if (!found) byPlace.set(key, (found = featuresOff(c.get("deps").db, place)));
	return found;
}

/** The route being handled, as the OpenAPI document writes it (`/v1/actions/{id}`); empty outside a handler. */
const currentRoute = (c: Context<AppEnv>): string => {
	try {
		return routePath(c).replace(/:(\w+)(\{[^}]*\})?/g, "{$1}");
	} catch {
		return "";
	}
};

/** The feature a route belongs to: `FEATURE_DEFS[…].routes` (insights, feedback, research and photos routes). */
export const featureOfApiRoute = (method: string, route: string): FeatureKey | null => featureOfRoute(method, route);

/**
 * Refuses with 404 `feature_off` when the route being handled belongs to a feature that is off at `place`. A route of
 * the core passes without a lookup. `_sheetKind` is kept for callers; no sheet kind is a feature any more.
 */
export async function requireFeatureOn(c: Context<AppEnv>, place: Omit<ModPlace, "projectId"> & { projectId?: string | null }, _sheetKind?: string): Promise<void> {
	const route = currentRoute(c);
	if (!route) return;
	const feature = featureOfApiRoute(c.req.method, route);
	if (!feature) return;
	// A project's routes are where its own installs decide too.
	const projectId = place.projectId ?? (/^\/v1\/containers\/\{id\}(\/|$)/.test(route) ? (c.req.param("id") ?? null) : null);
	await requireFeatureAt(c, feature, { ...place, projectId });
}

/**
 * The same refusal for a route the table cannot place by itself: a public page found by its slug or token (nobody is
 * signed in, so only the org's, workspace's and project's installs count) and its HTML twin outside `/v1`.
 */
export async function requireFeatureAt(c: Context<AppEnv>, feature: FeatureKey, place: { orgId: string; workspaceId: string; userId?: string; projectId?: string | null }): Promise<void> {
	const off = await offAt(c, { userId: "", ...place, projectId: place.projectId ?? null });
	if (off.includes(feature)) {
		refused.set(c.req.raw, feature);
		throw new RequestError(404, "feature_off", featureOffMessage(feature));
	}
}

/**
 * Around every `/v1` route: a request refused above answers `feature_off`, also where a handler turned the tenant
 * check's 404 into its own "not found" (`container_not_found`, the public status page's HTML). The refusal was
 * thrown, so the handler did nothing; only the answer is put right.
 */
export const featureGate = (): MiddlewareHandler<AppEnv> => async (c, next) => {
	await next();
	const feature = refused.get(c.req.raw);
	if (feature) c.res = c.json({ error: featureOffMessage(feature), code: "feature_off" }, 404);
};
