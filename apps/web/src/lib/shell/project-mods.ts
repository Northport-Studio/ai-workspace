/**
 * The open project's mods (O32), as the org layout loads them: what a mod's page (`[scope]/[app]/[...rest]`) waits
 * for before it says there is no page at an address.
 */
import { getContext, setContext } from "svelte";
import type { ModLoader } from "#lib/views/mods.svelte.ts";

const KEY = Symbol("yard:project-mods");

export interface ProjectMods {
	/** The loader of the project in scope; null with no project, or before it starts. */
	readonly loader: ModLoader | null;
}

export const setProjectMods = (mods: ProjectMods): ProjectMods => setContext(KEY, mods);

/** The open project's mods, or null outside the org layout. */
export const getProjectMods = (): ProjectMods | null => getContext<ProjectMods | undefined>(KEY) ?? null;
