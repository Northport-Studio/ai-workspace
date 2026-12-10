/**
 * The modules this build ships: every `mods/<mod>/pages/**.svelte` in the repo, found at build time and loaded only
 * when a view draws one (`./modules.ts`). A mod folder copied in under another name is found the same way.
 */
import { MODULE_PREFIX } from "@yard/shared/view";
import { modulesOf, type Load, type Modules } from "./modules.ts";

export const MODULES: Modules = modulesOf(import.meta.glob("../../../../../mods/*/pages/**/*.svelte") as Record<string, Load>);

/**
 * What a module says in the workspace's navigation: `mods/<mod>/lib/Nav.svelte`, by module (`yard:<mod>`). A mod whose
 * views draw the module has it run while the mod is on (`ModNavHooks`), speaking for the mod's own nav rows.
 */
export const NAV_HOOKS: Record<string, Load> = Object.fromEntries(
	Object.entries(import.meta.glob("../../../../../mods/*/lib/Nav.svelte") as Record<string, Load>).flatMap(([path, load]) => {
		const folder = /\/mods\/([^/]+)\/lib\/Nav\.svelte$/.exec(path)?.[1];
		return folder ? [[`${MODULE_PREFIX}${folder}`, load]] : [];
	}),
);
