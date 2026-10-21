/**
 * Pinned blocks as the chat counts them: two pinned repository blocks of the same repository at the same branch (one
 * on the workspace's own doc, one on a canvas, say) are one pin. Pure, so `PinnedIndex.refsFor`, the work composer and
 * the sidebar's Pinned rows collapse them the same way.
 */
import type { Block } from "@yard/shared/canvas";

/** Pinned blocks that count as one: the first in document order, and every block it stands for. */
export interface PinnedGroup<E extends { block: Block }> {
	/** The block it is listed as. */
	head: E;
	/** Every block of the group, `head` first: unselecting it leaves all of them out, and each keeps its own highlights. */
	ids: string[];
	/** The other blocks of the group (pinned again elsewhere). */
	also: E[];
}

/** What two pins have in common when they count as one: a repository at a branch. Null for a block that is always its own. */
export function pinKeyOf(block: Block): string | null {
	return block.type === "repo" && block.repoId ? `repo:${block.repoId}@${block.branch || "main"}` : null;
}

/** `entries` with the pins of one repository at one branch collapsed into the first of them, the order kept. */
export function collapsePinned<E extends { block: Block }>(entries: readonly E[]): PinnedGroup<E>[] {
	const groups: PinnedGroup<E>[] = [];
	const byKey = new Map<string, PinnedGroup<E>>();
	for (const entry of entries) {
		const key = pinKeyOf(entry.block);
		const same = key ? byKey.get(key) : undefined;
		if (same) {
			same.ids.push(entry.block.id);
			same.also.push(entry);
			continue;
		}
		const group: PinnedGroup<E> = { head: entry, ids: [entry.block.id], also: [] };
		groups.push(group);
		if (key) byKey.set(key, group);
	}
	return groups;
}

/** A pinned item the chat's context line and "Write spec" name. */
export interface PinnedRef {
	id: string;
	/** Every pinned block it stands for (`id` first). */
	ids: string[];
	label: string;
	repoId?: string;
}

/** One ref per pin as the chat counts them (`collapsePinned`), with the repository it brings. */
export function pinnedRefs(entries: readonly { block: Block; title: string }[]): PinnedRef[] {
	return collapsePinned(entries).map(({ head: { block, title }, ids }) => ({ id: block.id, ids, label: title, ...((block.type === "repo" || block.type === "code") && block.repoId ? { repoId: block.repoId } : {}) }));
}
