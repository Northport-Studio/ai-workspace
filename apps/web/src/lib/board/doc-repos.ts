/**
 * The repositories of a doc, as its repository selector lists them: the ones it references (a repo or code block
 * placed in it or named in its text), on unless turned off, then the workspace's other repositories, off unless turned
 * on. The choices that differ from that are kept on the doc (`DocMeta.repos`).
 */
import type { BoardState } from "./board.svelte.ts";

export interface DocRepo {
	repoId: string;
	/** The repository's short name: `web`. */
	name: string;
	fullName: string;
	on: boolean;
	/** Why it is listed with the doc: "placed in it", "mentioned in it". Undefined for a workspace repository it does not reference. */
	reason?: string;
}

/** `mounted`: the workspace's repositories, listed after the referenced ones. Left out, only the referenced ones are. */
export function docRepos(board: BoardState, docId: string, mounted: { id: string; fullName: string }[] = []): DocRepo[] {
	const overrides = board.docs.find((meta) => meta.id === docId)?.repos ?? {};
	const placed = new Set(board.placed(docId));
	const out: DocRepo[] = [];
	for (const id of board.referenced(docId)) {
		const block = board.canvas.byId.get(id);
		if (!block || (block.type !== "repo" && block.type !== "code") || out.some((repo) => repo.repoId === block.repoId)) continue;
		const fullName = mounted.find((repo) => repo.id === block.repoId)?.fullName ?? (block.type === "repo" ? block.title : board.titleOf(block));
		out.push({ repoId: block.repoId, name: fullName.split("/").pop() ?? fullName, fullName, on: overrides[block.repoId] ?? true, reason: placed.has(id) ? "placed in it" : "mentioned in it" });
	}
	for (const repo of mounted) {
		if (out.some((other) => other.repoId === repo.id)) continue;
		out.push({ repoId: repo.id, name: repo.fullName.split("/").pop() ?? repo.fullName, fullName: repo.fullName, on: overrides[repo.id] ?? false });
	}
	// A repository turned on that is no longer mounted still counts for the doc's work, by its id.
	for (const [repoId, on] of Object.entries(overrides)) if (on && !out.some((repo) => repo.repoId === repoId)) out.push({ repoId, name: repoId, fullName: repoId, on });
	return out;
}
