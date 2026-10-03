import type { StateFile } from "../state.ts";

export interface PosixState {
	nextGid: number;
	nextUid: number;
	/** orgId → group */
	groups: Record<string, { name: string; gid: number }>;
	/** workspaceId → user */
	users: Record<string, { name: string; uid: number; orgId: string }>;
}

export const GID_BASE = 61_000;
export const UID_BASE = 62_000;

export const initialPosixState = (): PosixState => ({ nextGid: GID_BASE, nextUid: UID_BASE, groups: {}, users: {} });

/** Short, stable, POSIX-safe suffix from an id like `ws_3k9f…`. */
export function shortId(id: string, length = 8): string {
	const body = id.includes("_") ? id.slice(id.indexOf("_") + 1) : id;
	return body.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, length);
}

/**
 * Allocates ids locally and never reuses one, so files left behind by a
 * removed workspace can never be read by a new workspace's uid.
 */
export class PosixAllocator {
	constructor(private readonly state: StateFile<PosixState>) {}

	group(orgId: string): { name: string; gid: number } {
		const existing = this.state.get().groups[orgId];
		if (existing) return existing;
		const taken = new Set(Object.values(this.state.get().groups).map((g) => g.name));
		const name = uniqueName("yorg-", orgId, taken);
		let allocated!: { name: string; gid: number };
		this.state.update((s) => {
			allocated = { name, gid: s.nextGid++ };
			s.groups[orgId] = allocated;
		});
		return allocated;
	}

	user(workspaceId: string, orgId: string): { name: string; uid: number; orgId: string } {
		const existing = this.state.get().users[workspaceId];
		if (existing) return existing;
		const taken = new Set(Object.values(this.state.get().users).map((u) => u.name));
		const name = uniqueName("yws-", workspaceId, taken);
		let allocated!: { name: string; uid: number; orgId: string };
		this.state.update((s) => {
			allocated = { name, uid: s.nextUid++, orgId };
			s.users[workspaceId] = allocated;
		});
		return allocated;
	}

	/** Ids of every workspace with an account here. */
	workspaceIds(): string[] {
		return Object.keys(this.state.get().users);
	}

	lookupUser(workspaceId: string) {
		return this.state.get().users[workspaceId] ?? null;
	}

	/** Forgets the mapping but keeps the id retired. */
	releaseUser(workspaceId: string): void {
		this.state.update((s) => {
			delete s.users[workspaceId];
		});
	}
}

function uniqueName(prefix: string, id: string, taken: Set<string>): string {
	for (const length of [8, 12, 16, 24]) {
		const name = prefix + shortId(id, length);
		if (!taken.has(name)) return name;
	}
	throw new Error(`could not derive a unique name for ${id}`);
}
