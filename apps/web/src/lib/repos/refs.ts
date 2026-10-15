/** The references a repository, a branch, a pull request and a file of one make: one `WorkRef` shape with a `ref`. */
import { itemOfWorkRef, type DragItem, type WorkRef, type WorkRepoRef } from "@yard/shared/ui";

export const repoRef = (repoId: string, name: string, ref?: WorkRepoRef, path?: string): WorkRef => ({
	kind: ref || path ? (path ? "file" : "repo") : "repo",
	id: path ? `${repoId}:${path}` : repoId,
	repoId,
	label: path ? (path.split("/").pop() ?? path) : ref ? (ref.type === "pr" ? `${name}#${ref.number ?? ref.name}` : `${name}@${ref.name}`) : name,
	...(path ? { path } : {}),
	...(ref ? { ref } : {}),
});

/** The drag item of a repository reference; `slug` is the directory name doc references use. */
export function repoDragItem(ref: WorkRef, slug: string): DragItem {
	const item = itemOfWorkRef(ref);
	return { ...item, data: { ...(item.data as object | undefined), slug, ...(ref.ref ? { ref: ref.ref } : {}) } };
}
