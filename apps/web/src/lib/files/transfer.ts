/** Copying a file between the roots of a workspace, for the views that only need the copy's path. */
import { api, unwrap } from "#lib/api.ts";
import { type CodeRoot, rootQuery } from "#lib/code/roots.ts";

/** A copy of `path` (under `root`) in the workspace's `uploads` folder; resolves to the copy's path there. */
export async function copyToUploads(workspaceId: string, root: CodeRoot, path: string): Promise<string> {
	const result = await unwrap(api.POST("/v1/workspaces/{ws}/fs/transfer", { params: { path: { ws: workspaceId } }, body: { from: { ...rootQuery(root), path }, to: { scope: "workspace" }, dir: "uploads", move: false } }));
	return result.path;
}
