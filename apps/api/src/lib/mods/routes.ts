/**
 * The REST routes a By Yard mod brings: each `mods/<mod>/api/*.ts` (not its tests) default-exports
 * `register…Routes(v1, deps)`, found by folder like its pages (`scripts/mod-routes.ts` lists them, `bun run codegen`).
 * No list here names a mod or a file. Only the mods this Yard ships run code in the API; an imported or copied mod's
 * folder has no `api/` that runs, whatever it holds.
 *
 * Each route a file adds is the feature of its mod (`feature` in its `mod.json`), so turning the mod off answers 404 on
 * them (`../features.ts`) without a table of paths.
 */
import { featureOfMod, type FeatureKey } from "@yard/shared/mod";
import type { App } from "../../app.ts";
import type { AppDeps } from "../../deps.ts";
import { MOD_ROUTES } from "../../generated/mod-routes.ts";
import { byYardMods } from "./catalog.ts";

/** `METHOD /v1/path/{param}` of each route a mod added, to the feature of that mod. */
const owners = new Map<string, FeatureKey>();

const routeKey = (method: string, path: string): string => `${method.toUpperCase()} ${path.replace(/:(\w+)(\{[^}]*\})?/g, "{$1}")}`;

/** The feature whose mod added the route, or null for the core's (and for routes of a mod with no `feature`). */
export const featureOfModRoute = (method: string, path: string): FeatureKey | null => owners.get(routeKey(method, path)) ?? null;

/** The features that have routes of their mod's own. */
export const featuresWithModRoutes = (): Set<FeatureKey> => new Set(owners.values());

/**
 * Registers the routes of every By Yard mod this Yard has (its catalog: a folder missing from `YARD_MODS_DIR` brings
 * none) on `v1` (mounted at `/v1`), and notes whose each one is.
 */
export function installModRoutes(v1: App, deps: AppDeps): void {
	const mods = byYardMods();
	for (const { mod, register } of MOD_ROUTES) {
		const entry = mods.get(mod);
		if (!entry) continue;
		const feature = featureOfMod(entry.checked.manifest?.feature);
		const before = v1.routes.length;
		register(v1, deps);
		if (!feature) continue;
		for (const route of v1.routes.slice(before)) if (route.method !== "ALL") owners.set(routeKey(route.method, `/v1${route.path}`), feature);
	}
}
