/**
 * What each canvas action fills the Start work dialog with (`StartWorkDialog.compose`): the words, the blocks and
 * the repository as link chips, the repositories the item's box works in, and Plan first. Pure.
 */
import type { Block } from "@yard/shared/canvas";
import { contextual, entityKey } from "@yard/shared/entity";
import { projectRequest, type ProjectIntent, type ProjectSource } from "#lib/canvas/repo-refs.ts";
import type { StartLink, StartWorkRequest } from "./start-work-dialog.svelte.ts";

type Flow = "spec" | "direct";
type TitleOf = (block: Block) => string;

const repoOf = (block: Block): string | null => {
	const id = (block as { repoId?: unknown }).repoId;
	return (block.type === "repo" || block.type === "code") && typeof id === "string" && id ? id : null;
};

/** A block as a chip: `block:<id>`, the entity key chat and Ask read. */
export const blockLink = (block: Block, title: string): StartLink => ({ type: "canvas", ref: `block:${block.id}`, title: title || "Untitled" });

function fromBlocks(blocks: readonly Block[], titleOf: TitleOf): { links: StartLink[]; repoIds: string[] } {
	const seen = new Set<string>();
	const kept = blocks.filter((block) => contextual(block) && !seen.has(block.id) && !!seen.add(block.id));
	return { links: kept.map((block) => blockLink(block, titleOf(block))), repoIds: [...new Set(kept.flatMap((block) => repoOf(block) ?? []))] };
}

/** "Create spec →" (or "Work →", direct) on a selection: the blocks as chips, the words left to write. */
export function selectionRequest(blocks: readonly Block[], titleOf: TitleOf, flow: Flow = "spec"): StartWorkRequest {
	return { text: "", ...fromBlocks(blocks, titleOf), planFirst: flow !== "direct" };
}

/** "Write spec" (or "Start work", direct) on a spec block: its title is the item's, the block and what it is about are chips. */
export function specBlockRequest(block: Block, links: readonly Block[], titleOf: TitleOf, flow: Flow = "spec"): StartWorkRequest {
	return { text: titleOf(block) || "Untitled spec", ...fromBlocks([block, ...links], titleOf), planFirst: flow !== "direct" };
}

/**
 * "New project from this" on a branch or pull request of a repo block: the pull request's title (or the branch) and
 * the intent's instructions as the words, the block and the repository at that branch or pull request as chips.
 */
export function repoSourceRequest(block: Block, source: ProjectSource, intent: ProjectIntent, titleOf: TitleOf): StartWorkRequest {
	const { instructions, flow, idle } = projectRequest(source, intent);
	const title = (source.pull ? source.pull.title : source.branch).slice(0, 80);
	const at = source.pull ? { type: "pr" as const, name: source.branch, number: source.pull.number } : { type: "branch" as const, name: source.branch };
	const name = source.repo.split("/").pop() ?? source.repo;
	const repo: StartLink = { type: "branch", ref: entityKey({ kind: "repo", id: source.repoId, repo: { repoId: source.repoId, ref: at } }), title: source.pull ? `${name} #${source.pull.number}` : `${name} @ ${source.branch}` };
	return {
		text: [title, instructions].filter(Boolean).join("\n\n"),
		links: [blockLink(block, titleOf(block) || source.repo), repo],
		repoIds: [source.repoId],
		planFirst: flow !== "direct",
		...(idle ? { idle: true } : {}),
	};
}
