/**
 * What a machine does with a peer's copy of a file, by their version vectors (DM31/DM32). Pure: no files.
 *
 * - newer there (`after`): take it (a tombstone deletes the file here);
 * - the same or older (`equal` / `before`): nothing;
 * - changed on both sides apart (`concurrent`): the same content (or both deleted) just merges the vectors; deleted
 *   there but changed here keeps ours (the change wins over the delete); deleted here but changed there takes theirs
 *   back; two different contents are a conflict: both are kept.
 */
import { bumpVector, compareVectors, mergeVectors, type PeerEntry } from "@yard/shared/protocol";

export type PeerDecision =
	/** Nothing to do. */
	| { action: "stale" }
	/** The content is the same: only the vector changes. */
	| { action: "same"; entry: PeerEntry }
	/** The file goes here; `entry` is the tombstone to keep. */
	| { action: "delete"; entry: PeerEntry }
	/** Ours stays and wins: `entry` is ours with a vector that has seen theirs (and is ahead of it). */
	| { action: "keep"; entry: PeerEntry }
	/** Their content is needed; `conflict` when ours changed too and must be kept beside it. */
	| { action: "want"; conflict: boolean };

const sameContent = (a: PeerEntry, b: PeerEntry) => (a.deleted && b.deleted) || (!a.deleted && !b.deleted && a.sha256 === b.sha256);

export function decide(local: PeerEntry | undefined, incoming: PeerEntry, self: string): PeerDecision {
	if (!local) return incoming.deleted ? { action: "same", entry: incoming } : { action: "want", conflict: false };
	const order = compareVectors(incoming.vv, local.vv);
	if (order === "equal" || order === "before") return { action: "stale" };
	if (sameContent(local, incoming)) return { action: "same", entry: { ...local, vv: mergeVectors(local.vv, incoming.vv) } };
	if (order === "after") return incoming.deleted ? { action: "delete", entry: incoming } : { action: "want", conflict: false };
	// Concurrent, different.
	if (incoming.deleted) return { action: "keep", entry: { ...local, vv: bumpVector(mergeVectors(local.vv, incoming.vv), self) } };
	if (local.deleted) return { action: "want", conflict: false };
	return { action: "want", conflict: true };
}
