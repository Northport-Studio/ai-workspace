/**
 * The REST routes an add-on mod shipped with Yard brings: each `mods/<mod>/api/*.ts` (not its tests) default-exports
 * `register…Routes(v1, deps)`, found by folder like its pages (`scripts/mod-routes.ts` lists them, `bun run codegen`).
 * No list here names a mod or a file. Only the mods this Yard ships run code in the API; an imported or copied mod's
 * folder has no `api/` that runs, whatever it holds. None does today: the routes that were By Yard mods' are the
 * core's (`v1/index.ts`, spec D5).
 */
import type { App } from "../../app.ts";
import type { AppDeps } from "../../deps.ts";
import { MOD_ROUTES } from "../../generated/mod-routes.ts";
import { byYardMods } from "./catalog.ts";

/**
 * Registers the routes of every mod this Yard ships (its catalog: a folder missing from `YARD_MODS_DIR` brings none)
 * on `v1` (mounted at `/v1`).
 */
export function installModRoutes(v1: App, deps: AppDeps): void {
	const mods = byYardMods();
	for (const { mod, register } of MOD_ROUTES) {
		if (mods.has(mod)) register(v1, deps);
	}
}
