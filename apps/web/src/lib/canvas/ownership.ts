/** Who made which block, for the ownership markers ("Show who made what"). */

export interface Member {
	id: string;
	name: string;
}

const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? "";

/**
 * The user id of the person who made `block`: its `byId`, or for a block from before that was kept, the one member
 * whose first name is its `by`. Blocks an agent made, and names no member or several members share, have none.
 */
export function blockAuthor(block: { by?: string; byId?: string }, members: readonly Member[] | null): string | null {
	if (block.byId) return block.byId;
	const by = block.by?.trim().toLowerCase();
	if (!by || !members) return null;
	const matches = members.filter((member) => firstName(member.name).toLowerCase() === by);
	return matches.length === 1 ? matches[0]!.id : null;
}

/** The distinct people who made the given blocks (agents leave none). Markers show once there are two or more. */
export function authorsOf(blocks: readonly { by?: string; byId?: string }[], members: readonly Member[] | null): Set<string> {
	const authors = new Set<string>();
	for (const block of blocks) {
		const id = blockAuthor(block, members);
		if (id) authors.add(id);
	}
	return authors;
}

/** Some block only has a first name to go by, so the workspace's members are needed to tell whose it is. */
export function needsMembers(blocks: readonly { by?: string; byId?: string }[]): boolean {
	return blocks.some((block) => !block.byId && !!block.by && block.by !== "Agent");
}
