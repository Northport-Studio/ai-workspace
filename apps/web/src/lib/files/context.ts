import { maybeProject } from "#lib/project/project-context.svelte.ts";
import type { WorkspaceFiles } from "./files.svelte.ts";

/**
 * The file actions of the surrounding project, for a tree that is mounted
 * somewhere inside it (the workbench, the repository explorer). Null outside
 * a project: the tree then only browses. Call at component setup.
 */
export function useFiles(): WorkspaceFiles | null {
	return maybeProject()()?.files ?? null;
}
