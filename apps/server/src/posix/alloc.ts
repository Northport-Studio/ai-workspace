import type { StateFile } from "../state.ts";

export interface PosixState {
	nextGid: number;
	nextUid: number;
	/** orgId → group */
	groups: Record<string, { name: string; gid: number }>;
	/** workspaceId → user */
	users: Record<string, { name: string; uid: number; orgId: string }>;
	/**
	 * workspaceId → the workspace's own group: the workspace user and every member uid of the workspace have it as
	 * their primary group, so shared files are group-writable to them and to nobody else. Absent in state files written
	 * before member uids; filled in on the next `ensureWorkspace`.
	 */
	workspaceGroups?: Record<string, { name: string; gid: number }>;
	/** workspaceId → Yard user id → that person's uid in the workspace (one per person and workspace). */
	members?: Record<string, Record<string, { name: string; uid: number }>>;
	/** workspaceId → the version of the shared-files migration done in its home (`SHARED_FILES_VERSION`). */
	shared?: Record<string, number>;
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

	/** The workspace's own group (`ywg-…`), allocated once. */
	workspaceGroup(workspaceId: string): { name: string; gid: number } {
		const existing = this.state.get().workspaceGroups?.[workspaceId];
		if (existing) return existing;
		const taken = new Set([...Object.values(this.state.get().groups), ...Object.values(this.state.get().workspaceGroups ?? {})].map((g) => g.name));
		const name = uniqueName("ywg-", workspaceId, taken);
		let allocated!: { name: string; gid: number };
		this.state.update((s) => {
			allocated = { name, gid: s.nextGid++ };
			s.workspaceGroups = { ...(s.workspaceGroups ?? {}), [workspaceId]: allocated };
		});
		return allocated;
	}

	/**
	 * A person's uid in a workspace (`ym-<workspace>-<person>`), allocated once and never reused. Uids come from the
	 * same counter as workspace users, so a member uid can never own a file of another workspace.
	 */
	member(workspaceId: string, userId: string): { name: string; uid: number } {
		const existing = this.state.get().members?.[workspaceId]?.[userId];
		if (existing) return existing;
		const ws = shortId(workspaceId);
		const taken = new Set([...Object.values(this.state.get().users), ...Object.values(this.state.get().members ?? {}).flatMap((m) => Object.values(m))].map((u) => u.name));
		const name = uniqueName(`ym-${ws}-`, userId, taken);
		let allocated!: { name: string; uid: number };
		this.state.update((s) => {
			allocated = { name, uid: s.nextUid++ };
			s.members = { ...(s.members ?? {}), [workspaceId]: { ...(s.members?.[workspaceId] ?? {}), [userId]: allocated } };
		});
		return allocated;
	}

	/** Every member uid of a workspace, by Yard user id. */
	membersOf(workspaceId: string): Record<string, { name: string; uid: number }> {
		return this.state.get().members?.[workspaceId] ?? {};
	}

	sharedVersion(workspaceId: string): number {
		return this.state.get().shared?.[workspaceId] ?? 0;
	}

	setSharedVersion(workspaceId: string, version: number): void {
		this.state.update((s) => {
			s.shared = { ...(s.shared ?? {}), [workspaceId]: version };
		});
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
			// Member uids and the group stay retired with the counter; only the mapping goes.
			if (s.members) delete s.members[workspaceId];
			if (s.workspaceGroups) delete s.workspaceGroups[workspaceId];
			if (s.shared) delete s.shared[workspaceId];
		});
	}
}

function uniqueName(prefix: string, id: string, taken: Set<string>): string {
	// POSIX user and group names stay within 32 characters.
	for (const length of [8, 12, 16, 24].filter((l) => prefix.length + l <= 32)) {
		const name = prefix + shortId(id, length);
		if (!taken.has(name)) return name;
	}
	throw new Error(`could not derive a unique name for ${id}`);
}
