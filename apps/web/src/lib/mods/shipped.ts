/**
 * The modules this build ships: every `mods/<mod>/pages/**.svelte` in the repo, found at build time and loaded only
 * when a view draws one (`./modules.ts`). A mod folder copied in under another name is found the same way.
 */
import { MODULE_PREFIX } from "@yard/shared/view";
import { freshLoad } from "#lib/stale-reload.ts";
import { modulesOf, type Load, type Modules } from "./modules.ts";

/** Each loader reloads into the new build when it fails because the app was redeployed since the tab opened. */
const fresh = (loads: Record<string, Load>): Record<string, Load> => Object.fromEntries(Object.entries(loads).map(([path, load]) => [path, freshLoad(load)]));

export const MODULES: Modules = modulesOf(fresh(import.meta.glob("../../../../../mods/*/pages/**/*.svelte") as Record<string, Load>));

/**
 * What a module says in the workspace's navigation: `mods/<mod>/lib/Nav.svelte`, by module (`yard:<mod>`). A mod whose
 * views draw the module has it run while the mod is on (`ModNavHooks`), speaking for the mod's own nav rows.
 */
export const NAV_HOOKS: Record<string, Load> = Object.fromEntries(
	Object.entries(fresh(import.meta.glob("../../../../../mods/*/lib/Nav.svelte") as Record<string, Load>)).flatMap(([path, load]) => {
		const folder = /\/mods\/([^/]+)\/lib\/Nav\.svelte$/.exec(path)?.[1];
		return folder ? [[`${MODULE_PREFIX}${folder}`, load]] : [];
	}),
);
