/**
 * Sync v2 on the runner link (DM30): a project's files kept the same on every Primary machine of its org, peer to peer,
 * with the bucket (`SyncEngine`, Yard Cloud backup) still written by the project's home machine.
 *
 * Every file carries a version vector `{[machineId]: n}`: a machine bumps its own counter when it changes the file.
 * Comparing two vectors says whether one copy is newer (`after` / `before`), the same (`equal`), or both changed apart
 * (`concurrent`): a conflict, kept as both (`name (conflict from <machine>).ext`, a `file_conflict` row).
 *
 * The API orchestrates and relays; it never reads the files. One round, from a machine whose files changed to a peer:
 * `sync.manifest` on the source (pages of entries), `sync.offer` on the target (what it wants), then per wanted file
 * the source's `fs.readStream` piped into the target's `sync.receive`, and `sync.apply` on the target. Bytes ride the
 * runner link as stream frames, as moves between machines do (`workspace/transfer.ts`).
 *
 * Also here: `layout.*`, which moves a project home to layout v2 (`apps/runner/src/migrate/layout-v2.ts`).
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";

/** Link protocol version that has `sync.*` and `layout.*` (LINK_PROTOCOL_VERSION 4). */
export const SYNC_V2_PROTOCOL = 4;

const WorkspaceId = z.string().min(1).max(64);
const MachineId = z.string().min(1).max(64);
const Sha256 = z.string().regex(/^[0-9a-f]{64}$/, "a sha256");
/** A path relative to the project home, never absolute, never `..`. */
const SyncPath = z
	.string()
	.min(1)
	.max(1024)
	.refine((p) => !p.startsWith("/") && !p.split("/").some((part) => part === ".." || part === "." || part === ""), "a relative path");

export const VersionVector = z.record(MachineId, z.number().int().min(0));
export type VersionVector = z.infer<typeof VersionVector>;

/** How copy `a` stands to copy `b`. */
export type VectorOrder = "equal" | "after" | "before" | "concurrent";

export function compareVectors(a: VersionVector, b: VersionVector): VectorOrder {
	let ahead = false;
	let behind = false;
	for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
		const x = a[id] ?? 0;
		const y = b[id] ?? 0;
		if (x > y) ahead = true;
		else if (x < y) behind = true;
	}
	if (ahead && behind) return "concurrent";
	if (ahead) return "after";
	if (behind) return "before";
	return "equal";
}

/** The vector that has seen both: the larger counter of each machine. */
export function mergeVectors(a: VersionVector, b: VersionVector): VersionVector {
	const out: VersionVector = { ...a };
	for (const [id, n] of Object.entries(b)) out[id] = Math.max(out[id] ?? 0, n);
	return out;
}

/** `v` with `machineId`'s counter one up: what a change on that machine makes. */
export const bumpVector = (v: VersionVector, machineId: string): VersionVector => ({ ...v, [machineId]: (v[machineId] ?? 0) + 1 });

/** Where the other side of a sync conflict is kept beside the file: `notes/plan (conflict from laptop).md`. */
export function conflictCopyPath(path: string, machineName: string): string {
	const name = machineName.replace(/[/\\\0]/g, "-").replace(/\s+/g, " ").trim().slice(0, 60) || "another computer";
	const slash = path.lastIndexOf("/");
	const dir = slash >= 0 ? path.slice(0, slash + 1) : "";
	const file = path.slice(slash + 1);
	const dot = file.lastIndexOf(".");
	const [stem, ext] = dot > 0 ? [file.slice(0, dot), file.slice(dot)] : [file, ""];
	return `${dir}${stem} (conflict from ${name})${ext}`;
}

/** One file of a project as a machine has it. A deleted file stays as a tombstone (`deleted`), so the delete travels. */
export const PeerEntry = z.object({
	path: SyncPath,
	size: z.number().int().min(0),
	/** Empty for a tombstone. */
	sha256: z.union([Sha256, z.literal("")]),
	mtimeMs: z.number().int().min(0),
	vv: VersionVector,
	deleted: z.literal(true).optional(),
});
export type PeerEntry = z.infer<typeof PeerEntry>;

/** Manifest v2 of a project on one machine. */
export const PeerManifest = z.object({ version: z.literal(2), workspaceId: WorkspaceId, machineId: MachineId, entries: z.array(PeerEntry) });
export type PeerManifest = z.infer<typeof PeerManifest>;

/** The most entries one `sync.manifest` page or `sync.offer` carries: well inside a link frame. */
export const PEER_PAGE = 2000;

/** What a machine did with a file it was sent. */
export const PeerOutcome = z.enum(["applied", "deleted", "stale", "same", "conflict"]);
export type PeerOutcome = z.infer<typeof PeerOutcome>;

/** A machine as the other end names it: its id (in vectors) and what people call it (in conflict copies). */
const Peer = z.object({ machineId: MachineId, name: z.string().max(200) });

export const LayoutItem = z.object({
	/** The container's slug: its directory today. */
	slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
	/** The project key and the item's number: its bundle `KEY-n.item`. */
	key: z.string().regex(/^[A-Z][A-Z0-9]{0,9}$/),
	n: z.number().int().min(1),
	title: z.string().max(300).optional(),
});
export type LayoutItem = z.infer<typeof LayoutItem>;

/** A machine's storage mode for one project, as the API sends it with `sync.pull` and `sync.evict`. */
export const StoragePolicyParams = z.object({
	mode: z.enum(["full", "newest", "on_demand", "runner_only"]),
	keep: z.array(z.string().max(1024)).max(500).default([]),
	budgetBytes: z.number().min(0).optional(),
	openedAt: z.number().nullable().optional(),
	keepDays: z.number().int().min(1).max(365).optional(),
});
export type StoragePolicyParams = z.input<typeof StoragePolicyParams>;

export const syncMethods = {
	/**
	 * Moves a project home to layout v2 (runtime state under `.yard/runtime/`, docs as `.ydoc`, the canvas as a
	 * `.ycanvas` bundle, the containers in `items` as `.item` bundles), backed up and journalled; resumes an unfinished
	 * run. The runner stops the workspace's boxes and writes out its canvas first, refuses other changes while it runs,
	 * and records the moves for the bucket sync, which follows them with copies inside the bucket. On a home on v2
	 * already it moves what was added since (items not yet bundled, worktrees still in `<slug>/`, DM22) and answers
	 * `incremental: true`; `migrated: false` when there was nothing to move. Moved worktrees are repaired in the box.
	 */
	"layout.migrate": defineMethod(
		z.object({
			workspaceId: WorkspaceId,
			items: z.array(LayoutItem).max(5000).default([]),
			/** Rehearse only (DM24): move and roll back a copy of the home's shape; the home itself is not touched. */
			rehearse: z.boolean().optional(),
		}),
		z.object({
			migrated: z.boolean(),
			resumed: z.boolean(),
			moved: z.number().int(),
			version: z.union([z.literal(1), z.literal(2)]),
			bundles: z.record(z.string(), z.string()),
			/** The home was on v2 already: what was added since (items, worktrees) was moved. Absent from older runners. */
			incremental: z.boolean().optional(),
			/** `git worktree repair` after the worktrees moved (DM22). */
			worktrees: z.object({ repaired: z.number().int(), failed: z.number().int() }).optional(),
			/** Set for a rehearsal: whether the copy moved and came back whole. */
			rehearsal: z
				.object({ ok: z.boolean(), entries: z.number().int(), moved: z.number().int(), incremental: z.boolean(), missing: z.array(z.string()), skipped: z.string().optional(), error: z.string().optional() })
				.optional(),
		}),
	),
	/** The home's layout, and the state of its last layout migration (null: none ran here). */
	"layout.status": defineMethod(
		z.object({ workspaceId: WorkspaceId }),
		z.object({ version: z.union([z.literal(1), z.literal(2)]), state: z.string().nullable(), moves: z.number().int() }),
	),
	/** Puts a home moved to layout v2 back as it was, from its backup; the bucket follows on the next sync. */
	"layout.rollback": defineMethod(z.object({ workspaceId: WorkspaceId }), z.object({ reversed: z.number().int(), restored: z.number().int() })),
	/**
	 * A page of the project's manifest v2 on this machine, scanned now (files whose size or mtime changed are hashed;
	 * a change bumps `self`'s counter). `cursor` is the last path of the previous page.
	 */
	"sync.manifest": defineMethod(
		z.object({ workspaceId: WorkspaceId, self: MachineId, cursor: z.string().max(1024).optional(), limit: z.number().int().min(1).max(PEER_PAGE).default(PEER_PAGE) }),
		z.object({ entries: z.array(PeerEntry), next: z.string().nullable(), files: z.number().int() }),
	),
	/**
	 * A peer's entries, offered: answers the paths whose content this machine wants (newer there, or concurrent with
	 * other content). Tombstones it takes are applied at once (the file goes); stale entries are ignored.
	 */
	"sync.offer": defineMethod(
		z.object({ workspaceId: WorkspaceId, self: MachineId, from: Peer, entries: z.array(PeerEntry).max(PEER_PAGE) }),
		z.object({ want: z.array(SyncPath), deleted: z.number().int(), conflicts: z.number().int() }),
	),
	/**
	 * Applies a file `sync.receive` put aside: checks its hash, compares vectors again (the file may have changed
	 * since the offer) and either puts it in place, keeps both (a conflict), or drops it as stale.
	 */
	"sync.apply": defineMethod(
		z.object({ workspaceId: WorkspaceId, self: MachineId, from: Peer, entry: PeerEntry, receipt: z.string().regex(/^[0-9a-f]{32}$/) }),
		z.object({ outcome: PeerOutcome, conflictPath: z.string().optional() }),
	),
	/** Which of the project's files this machine has, by count, and the bytes they take (for `sync_peer_state`). */
	"sync.status": defineMethod(z.object({ workspaceId: WorkspaceId }), z.object({ files: z.number().int(), bytes: z.number().int(), scannedAt: z.string().nullable() })),
	/**
	 * Fills this machine's copy of a project from the bucket as its storage mode wants (plan O, O22), or all of it
	 * when `opened` (an on-demand machine where someone opened the project). `paths`: only these (a file or a
	 * directory). Since 0.71.0.
	 */
	"sync.pull": defineMethod(
		z.object({ workspaceId: WorkspaceId, policy: StoragePolicyParams, opened: z.boolean().default(false), paths: z.array(SyncPath).max(500).optional() }),
		z.object({ pulled: z.number().int(), bytes: z.number(), present: z.number().int(), missing: z.number().int() }),
	),
	/** Lets go of what the storage mode no longer wants; `.yard/` and the keep list never go. Since 0.71.0. */
	"sync.evict": defineMethod(z.object({ workspaceId: WorkspaceId, policy: StoragePolicyParams }), z.object({ evicted: z.number().int(), freedBytes: z.number() })),
} as const;

export const syncStreams = {
	/**
	 * Takes a file a peer sends, in chunks (as `fs.writeStream`: `data`, `end`; out `ack`s then `end` or `error`), into
	 * the runner's own staging directory, never the home: `sync.apply` with the same `receipt` puts it in place.
	 */
	"sync.receive": z.object({ workspaceId: WorkspaceId, receipt: z.string().regex(/^[0-9a-f]{32}$/), size: z.number().int().min(0).max(512 * 1024 * 1024) }),
} as const;

export const syncEvents = {
	/** Files of a project changed on this machine (debounced): the API runs a sync round to its peers. */
	"sync.changed": z.object({ workspaceId: WorkspaceId, at: z.string() }),
	/** A sync kept both sides of a file: `conflictPath` holds the other machine's copy. */
	"sync.conflict": z.object({ workspaceId: WorkspaceId, path: z.string(), conflictPath: z.string(), from: z.string() }),
} as const;
