import { useSession } from "#lib/state/workspace.svelte.ts";
import type { WorkspaceFiles } from "./files.svelte.ts";

/**
 * The file actions of the surrounding workspace, for a tree that is mounted
 * somewhere inside it (the workbench, the repository explorer). Null outside
 * a workspace: the tree then only browses. Call at component setup.
 */
export function useFiles(): WorkspaceFiles | null {
	try {
		return useSession().files;
	} catch {
		return null;
	}
}
