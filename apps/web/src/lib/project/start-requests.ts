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

/** A branch or pull request of a repository, as Make item starts from it (`WorktreeGit.source`). */
export interface GitSource {
	repoId: string;
	repo: string;
	branch: string;
	base?: string;
	pull: { number: number; title: string; url?: string | null } | null;
	commits?: readonly string[];
}

/** A repository of the project, as `pullSource` matches a pull request's repository to it. */
export interface PullRepo {
	id: string;
	slug: string;
	fullName: string;
	defaultBranch: string;
}

/** The project's repository a pull request names (by id, by its name or by `owner/name`); null when it is none of them. */
export function pullRepo(repos: readonly PullRepo[], name: string): PullRepo | null {
	const want = name.toLowerCase();
	return repos.find((r) => r.id === name || r.slug.toLowerCase() === want || r.fullName.toLowerCase() === want || r.fullName.toLowerCase().endsWith(`/${want}`)) ?? null;
}

/**
 * Make item from a pull request a chat message names: its branch and base from the repository's open pull requests,
 * else GitHub's head ref of it (`pull/<n>/head`, a closed or merged one) against the default branch.
 */
export function pullSource(pull: { number: number; url: string | null; label: string | null }, repo: PullRepo, open: readonly { number: number; title: string; url: string; branch: string; base: string }[]): GitSource {
	const listed = open.find((p) => p.number === pull.number);
	const title = listed?.title || (pull.label ?? "").replace(/^#\d+\s*/, "").trim() || `Pull request #${pull.number}`;
	const url = listed?.url ?? pull.url ?? `https://github.com/${repo.fullName}/pull/${pull.number}`;
	return { repoId: repo.id, repo: repo.fullName || repo.slug, branch: listed?.branch ?? `pull/${pull.number}/head`, base: listed?.base ?? repo.defaultBranch, pull: { number: pull.number, title, url } };
}

/** The repository at a branch or pull request as a chip, and as the key an item says it started from. */
export function gitLink(source: GitSource): StartLink {
	const at = source.pull ? { type: "pr" as const, name: source.branch, number: source.pull.number } : { type: "branch" as const, name: source.branch };
	const name = source.repo.split("/").pop() ?? source.repo;
	return { type: "branch", ref: entityKey({ kind: "repo", id: source.repoId, repo: { repoId: source.repoId, ref: at } }), title: source.pull ? `${name} #${source.pull.number}` : `${name} @ ${source.branch}`, href: source.pull?.url ?? null };
}

/** At most this many commits are listed in the description. */
const COMMITS_LISTED = 10;

/**
 * "Make item" in the Code app's Changes and on a pull request: the pull request's title (or the branch) as the title,
 * a description saying where it is from with its commits, the repository at that branch or pull request as the chip
 * and what the item starts from (`from`), the repository for its box. Only makes the item; nothing starts.
 */
export function gitItemRequest(source: GitSource): StartWorkRequest {
	const link = gitLink(source);
	const title = (source.pull?.title || source.branch).slice(0, 80);
	const where = source.pull ? `From pull request #${source.pull.number} in ${source.repo} (${source.branch}${source.base ? ` into ${source.base}` : ""}).` : `From the branch \`${source.branch}\` in ${source.repo}${source.base ? `, against ${source.base}` : ""}.`;
	const commits = (source.commits ?? []).filter(Boolean);
	const listed = commits.slice(0, COMMITS_LISTED).map((line) => `- ${line}`);
	if (commits.length > COMMITS_LISTED) listed.push(`- and ${commits.length - COMMITS_LISTED} more`);
	const description = [where, listed.length ? `Commits:\n${listed.join("\n")}` : ""].filter(Boolean).join("\n\n");
	return { text: `${title}\n\n${description}`, links: [link], repoIds: [source.repoId], planFirst: false, idle: true, heading: "Make item", from: { key: link.ref, title: link.title } };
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
