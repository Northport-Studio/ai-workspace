/**
 * What dropping one thing on another row of the sidebar does, as pure functions: which kinds can take a drop, and
 * the closure a project takes with a dropped item (everything it references, each thing once, cycles included).
 * `NavItemActions.attach` (nav-items.svelte.ts) does the changes.
 */
import type { WorkRef } from "@yard/shared/ui";

/** The kinds of row something can be dropped on. */
export type AttachTarget = "doc" | "project" | "research";

/** What can take a drop: a doc, a project or research. Boards and the lower places are out of scope. */
export function attachTargetOf(ref: Pick<WorkRef, "kind">): AttachTarget | null {
	return ref.kind === "doc" || ref.kind === "project" || ref.kind === "research" ? ref.kind : null;
}

/** What a drop does: reference or link it in a doc, attach it to a project, a link card in research, or nothing. */
export type DropRoute = "doc" | "project" | "link" | "rejected";

/** How `source` dropped on `target` is handled. A thing is never dropped on itself. */
export function routeDrop(target: Pick<WorkRef, "kind" | "id">, source: Pick<WorkRef, "kind" | "id">): DropRoute {
	if (target.kind === source.kind && target.id === source.id) return "rejected";
	switch (attachTargetOf(target)) {
		case "doc":
			return source.kind === "board" || source.kind === "monitor" || source.kind === "chat" ? "rejected" : "doc";
		case "project":
			return source.kind === "project" || source.kind === "research" || source.kind === "monitor" || source.kind === "chat" || source.kind === "board" ? "rejected" : "project";
		case "research":
			return source.kind === "doc" || source.kind === "prototype" || source.kind === "block" || source.kind === "file" ? "link" : "rejected";
		default:
			return "rejected";
	}
}

/** The references of a board, as the closure walks them. */
export interface RefGraph {
	/** The ids of the blocks a doc places or mentions. */
	referenced(docId: string): readonly string[];
	/** The ids of the docs that place a block. */
	placedIn(blockId: string): readonly string[];
	/** The repository a block stands for (a repo or code block), if it is one. */
	repoOf(blockId: string): string | null;
}

export interface Closure {
	/** Blocks to link, in the order found, without the ones the project has. */
	blocks: string[];
	/** Docs reached on the way (they are not blocks, so they are named in the notice, not linked). */
	docs: string[];
	/** Repositories to add, by repo id, without the ones the project has. */
	repos: string[];
	/** Everything found was on the project already. */
	already: boolean;
}

/**
 * Breadth-first from `source` over doc ↔ block references. A visited set makes a cycle (A references B references
 * A) add each thing once. `has` is what the project has already; it is skipped but still walked through, so what
 * hangs off it is found.
 */
export function closure(graph: RefGraph, source: { kind: "doc" | "block"; id: string }, has: { blocks: ReadonlySet<string>; repos: ReadonlySet<string> }): Closure {
	const seen = new Set<string>();
	const out: Closure = { blocks: [], docs: [], repos: [], already: false };
	let found = 0;
	const queue: { kind: "doc" | "block"; id: string }[] = [source];
	while (queue.length) {
		const node = queue.shift()!;
		const key = `${node.kind}:${node.id}`;
		if (seen.has(key)) continue;
		seen.add(key);
		if (node.kind === "doc") {
			if (node.id !== source.id) out.docs.push(node.id);
			for (const id of graph.referenced(node.id)) queue.push({ kind: "block", id });
			continue;
		}
		found++;
		const repo = graph.repoOf(node.id);
		if (repo) {
			if (!has.repos.has(repo) && !out.repos.includes(repo)) out.repos.push(repo);
		}
		if (!has.blocks.has(node.id)) out.blocks.push(node.id);
		for (const id of graph.placedIn(node.id)) queue.push({ kind: "doc", id });
	}
	out.already = found > 0 && out.blocks.length === 0 && out.repos.length === 0;
	return out;
}
