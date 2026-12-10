/**
 * The modules this build ships: every `mods/<mod>/pages/**.svelte` in the repo, found at build time and loaded only
 * when a view draws one (`./modules.ts`). A mod folder copied in under another name is found the same way.
 */
import { modulesOf, type Load, type Modules } from "./modules.ts";

export const MODULES: Modules = modulesOf(import.meta.glob("../../../../../mods/*/pages/**/*.svelte") as Record<string, Load>);
