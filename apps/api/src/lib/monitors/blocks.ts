import { addBlock, connectBlocks, DEFAULT_WIDTH, deleteBlocks, emptySpot, heightOf, isMonitorBlock, monitorIdOf, parseDocId, readBlocks, spotBeside, type Block } from "@yard/shared/canvas";
import type { MonitorKind } from "@yard/shared/contract";
import type { GitAuthor } from "@yard/shared/protocol";
import type { AppDeps } from "../../deps.ts";

/**
 * Monitor blocks the API puts on a canvas itself: a draft's block on the board tab it was drafted for, a project's
 * monitors on its own document, and merged ones on the tab they are merged onto. On a board tab the block is
 * connected to the block of each repository the monitor was written from, and a repository without a block there
 * gets one. The connector runs **from the monitor block to the repository block** ("this monitor is about that
 * repository"), which `isThinEdge(from, to)` draws thin. A project's document has no repository blocks, so there the
 * block stands alone.
 */

export interface PlacedMonitor {
	kind: MonitorKind;
	id: string;
	name: string;
	/** The repositories its linked files are in. */
	repos: { id: string; slug: string; fullName: string; branch: string }[];
}

/** Adds each monitor's block to a document (or finds the one already showing it) and connects it. Returns the block ids by monitor id. */
export async function placeMonitorBlocks(deps: Pick<AppDeps, "rooms">, runnerId: string, docId: string, items: PlacedMonitor[], author?: GitAuthor): Promise<Record<string, string>> {
	if (!items.length) return {};
	const onBoard = !parseDocId(docId)?.container;
	return deps.rooms.edit(
		docId,
		runnerId,
		(doc) => {
			const placed: Record<string, string> = {};
			for (const item of items) {
				const repoBlocks: Block[] = [];
				if (onBoard) {
					for (const r of item.repos) {
						const blocks = readBlocks(doc);
						let found = blocks.find((b) => b.type === "repo" && b.repoId === r.id);
						if (!found) {
							const w = DEFAULT_WIDTH.repo;
							const spot = emptySpot(blocks, w, heightOf({ type: "repo", x: 0, y: 0, w } as Block));
							found = addBlock(doc, { type: "repo", x: spot.x, y: spot.y, title: r.fullName, repoId: r.id, slug: r.slug, branch: r.branch }, "api");
						}
						repoBlocks.push(found);
					}
				}
				const blocks = readBlocks(doc);
				let block = blocks.find((b) => b.type === item.kind && isMonitorBlock(b) && monitorIdOf(b) === item.id);
				if (!block) {
					const w = DEFAULT_WIDTH[item.kind];
					const h = heightOf({ type: item.kind, x: 0, y: 0, w } as Block);
					const spot = repoBlocks[0] ? spotBeside(blocks, repoBlocks[0], w, h) : emptySpot(blocks, w, h);
					const ref = item.kind === "environment" ? { environmentId: item.id } : { monitorId: item.id };
					block = addBlock(doc, { type: item.kind, x: spot.x, y: spot.y, title: item.name.slice(0, 200), ...ref, by: "Agent" } as Parameters<typeof addBlock>[1], "api");
				}
				for (const repoBlock of repoBlocks) connectBlocks(doc, block.id, repoBlock.id, { by: "Agent" }, "api");
				placed[item.id] = block.id;
			}
			return placed;
		},
		author,
	);
}

/** Takes the blocks of monitors that no longer exist off a document (a project's monitors deleted with it). */
export async function removeMonitorBlocks(deps: Pick<AppDeps, "rooms">, runnerId: string, docId: string, monitorIds: string[]): Promise<void> {
	if (!monitorIds.length) return;
	await deps.rooms.edit(docId, runnerId, (doc) => {
		const gone = readBlocks(doc).filter((b) => isMonitorBlock(b) && monitorIds.includes(monitorIdOf(b)));
		if (gone.length) deleteBlocks(doc, gone.map((b) => b.id), "api");
	});
}
