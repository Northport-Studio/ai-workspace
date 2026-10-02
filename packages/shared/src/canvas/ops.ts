/** Pure operations on a canvas document. Shared by the web app and the runner. */
import * as Y from "yjs";
import type { z } from "zod";
import { newId } from "../ids.ts";
import { Block, DEFAULT_HEIGHT, DEFAULT_WIDTH, noteFragmentName } from "./model.ts";

export const blocksMap = (doc: Y.Doc): Y.Map<Block> => doc.getMap<Block>("blocks");

/** Blocks in the document that pass validation; anything malformed is skipped rather than crashing a canvas. */
export function readBlocks(doc: Y.Doc): Block[] {
	const out: Block[] = [];
	for (const value of blocksMap(doc).values()) {
		const parsed = Block.safeParse(value);
		if (parsed.success) out.push(parsed.data);
	}
	return out;
}

export function getBlock(doc: Y.Doc, id: string): Block | null {
	const parsed = Block.safeParse(blocksMap(doc).get(id));
	return parsed.success ? parsed.data : null;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A block to add: any block shape, with the id and width optional (defaults come from the design). */
export type NewBlock = DistributiveOmit<z.input<typeof Block>, "id" | "w"> & { id?: string; w?: number };

export function addBlock(doc: Y.Doc, input: NewBlock, origin?: unknown): Block {
	const id = input.id ?? newId("blk");
	const block = Block.parse({ w: DEFAULT_WIDTH[input.type], h: DEFAULT_HEIGHT[input.type], createdAt: new Date().toISOString(), ...input, id });
	doc.transact(() => blocksMap(doc).set(id, block), origin);
	return block;
}

/** Shallow-merges `patch` into a block. Blocks are replaced whole, so concurrent edits to one block are last-writer-wins. */
export function updateBlock(doc: Y.Doc, id: string, patch: Partial<Block>, origin?: unknown): Block | null {
	const current = getBlock(doc, id);
	if (!current) return null;
	const next = Block.safeParse({ ...current, ...patch, id: current.id, type: current.type });
	if (!next.success) return null;
	doc.transact(() => blocksMap(doc).set(id, next.data), origin);
	return next.data;
}

export function moveBlocks(doc: Y.Doc, moves: { id: string; x: number; y: number }[], origin?: unknown): void {
	doc.transact(() => {
		for (const move of moves) {
			const block = getBlock(doc, move.id);
			if (block) blocksMap(doc).set(move.id, { ...block, x: Math.round(move.x), y: Math.round(move.y) });
		}
	}, origin);
}

/**
 * Deletes blocks. Children of a deleted context go with it, code blocks go
 * with their repo, and container links to deleted blocks are dropped.
 */
export function deleteBlocks(doc: Y.Doc, ids: string[], origin?: unknown): string[] {
	const map = blocksMap(doc);
	const doomed = new Set(ids);
	for (const block of readBlocks(doc)) {
		if (block.parent && doomed.has(block.parent)) doomed.add(block.id);
		if (block.type === "code" && doomed.has(block.repoBlockId)) doomed.add(block.id);
	}
	doc.transact(() => {
		for (const id of doomed) {
			map.delete(id);
			const fragment = doc.getXmlFragment(noteFragmentName(id));
			if (fragment.length > 0) fragment.delete(0, fragment.length);
		}
		for (const block of readBlocks(doc)) {
			if (block.type === "container" && block.links.some((l) => doomed.has(l))) {
				map.set(block.id, { ...block, links: block.links.filter((l) => !doomed.has(l)) });
			}
		}
	}, origin);
	return [...doomed];
}

/** Moves blocks into a context: they leave the canvas and show inside the context. Frames cannot be nested. */
export function moveIntoContext(doc: Y.Doc, ids: string[], contextId: string, origin?: unknown): number {
	const context = getBlock(doc, contextId);
	if (context?.type !== "context") return 0;
	let moved = 0;
	doc.transact(() => {
		for (const id of ids) {
			const block = getBlock(doc, id);
			if (!block || block.id === contextId || block.type === "context" || block.type === "container" || block.type === "setup" || block.type === "chatlog") continue;
			blocksMap(doc).set(id, { ...block, parent: contextId });
			moved++;
		}
	}, origin);
	return moved;
}

/** Takes a block back out of its context and places it at `x`,`y`. */
export function moveOutOfContext(doc: Y.Doc, id: string, x: number, y: number, origin?: unknown): void {
	const block = getBlock(doc, id);
	if (!block?.parent) return;
	const { parent: _parent, ...rest } = block;
	doc.transact(() => blocksMap(doc).set(id, { ...rest, x, y } as Block), origin);
}

/** Links blocks to a container block. They stay where they are on the canvas. Returns how many were newly linked. */
export function linkToContainer(doc: Y.Doc, containerBlockId: string, ids: string[], origin?: unknown): number {
	const container = getBlock(doc, containerBlockId);
	if (container?.type !== "container") return 0;
	const add = ids.filter((id) => {
		const block = getBlock(doc, id);
		return block && block.type !== "container" && block.type !== "setup" && block.type !== "chatlog" && !container.links.includes(id);
	});
	if (add.length) doc.transact(() => blocksMap(doc).set(containerBlockId, { ...container, links: [...container.links, ...add] }), origin);
	return add.length;
}

export function unlinkFromContainer(doc: Y.Doc, containerBlockId: string, id: string, origin?: unknown): void {
	const container = getBlock(doc, containerBlockId);
	if (container?.type !== "container") return;
	doc.transact(() => blocksMap(doc).set(containerBlockId, { ...container, links: container.links.filter((l) => l !== id) }), origin);
}

export interface Edge {
	id: string;
	kind: "source" | "link";
	from: string;
	to: string;
}

/**
 * Connector lines to draw. A code block is always tied to its repo; the
 * dashed container links only show while either end is selected.
 */
export function edgesFor(blocks: Block[], selection: ReadonlySet<string>): Edge[] {
	const visible = new Map(blocks.filter((b) => !b.parent).map((b) => [b.id, b]));
	const edges: Edge[] = [];
	for (const block of visible.values()) {
		if (block.type === "code" && visible.has(block.repoBlockId)) edges.push({ id: `s:${block.id}`, kind: "source", from: block.repoBlockId, to: block.id });
		if (block.type === "container") {
			for (const linked of block.links) {
				// A linked block that sits inside a context is reached through the context.
				const target = visible.get(linked) ?? visible.get(blocks.find((b) => b.id === linked)?.parent ?? "");
				if (target && (selection.has(block.id) || selection.has(target.id))) edges.push({ id: `l:${block.id}:${linked}`, kind: "link", from: block.id, to: target.id });
			}
		}
	}
	return edges;
}

/** How many containers link each block. */
export function usageCounts(blocks: Block[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const block of blocks) if (block.type === "container") for (const id of block.links) counts.set(id, (counts.get(id) ?? 0) + 1);
	return counts;
}

/** A free spot for a new block near `x`,`y`: steps down and right until it does not sit exactly on another block. */
export function freeSpot(blocks: Block[], x: number, y: number): { x: number; y: number } {
	let spot = { x: Math.round(x), y: Math.round(y) };
	const taken = (p: { x: number; y: number }) => blocks.some((b) => !b.parent && Math.abs(b.x - p.x) < 24 && Math.abs(b.y - p.y) < 24);
	for (let i = 0; i < 40 && taken(spot); i++) spot = { x: spot.x + 28, y: spot.y + 28 };
	return spot;
}

/** Height to assume for a block that sizes itself to its content. */
const ASSUMED_HEIGHT: Partial<Record<Block["type"], number>> = { note: 220, image: 200, code: 220, repo: 140, link: 90, file: 90, chatlog: 110, setup: 220 };
const heightOf = (b: Block): number => b.h ?? DEFAULT_HEIGHT[b.type] ?? ASSUMED_HEIGHT[b.type] ?? 160;

/**
 * A place for a new block of the given size that covers nothing: the first
 * gap inside the area the canvas already uses, scanning row by row, or else
 * just to the right of everything. For blocks nobody positioned by hand
 * (a note an agent wrote, a screenshot, a new container).
 */
export function emptySpot(blocks: Block[], w = 280, h = 200): { x: number; y: number } {
	const top = blocks.filter((b) => !b.parent);
	if (top.length === 0) return { x: 60, y: 60 };
	const gap = 28;
	const hits = (x: number, y: number) => top.some((b) => x < b.x + b.w + gap && x + w + gap > b.x && y < b.y + heightOf(b) + gap && y + h + gap > b.y);
	const minX = Math.min(...top.map((b) => b.x));
	const minY = Math.min(...top.map((b) => b.y));
	const maxRight = Math.max(...top.map((b) => b.x + b.w));
	const maxBottom = Math.max(...top.map((b) => b.y + heightOf(b)));
	for (let y = minY; y + h <= maxBottom; y += 20) {
		for (let x = minX; x + w <= maxRight; x += 20) if (!hits(x, y)) return { x, y };
	}
	return { x: maxRight + 40, y: minY };
}
