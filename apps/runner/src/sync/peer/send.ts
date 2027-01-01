/** The sending side of a peer sync: the manifest in pages (`sync.manifest`). The bytes go out through `fs.readStream`. */
import type { PeerEntry } from "@yard/shared/protocol";
import type { PeerState } from "./scan.ts";

/** Entries after `cursor` (a path), in path order, at most `limit`; `next` is the cursor of the page after, or null. */
export function manifestPage(state: PeerState, cursor: string | undefined, limit: number): { entries: PeerEntry[]; next: string | null; files: number } {
	const paths = Object.keys(state.entries).sort();
	const start = cursor === undefined ? 0 : paths.findIndex((p) => p > cursor);
	const slice = start < 0 ? [] : paths.slice(start, start + limit);
	const next = start >= 0 && start + limit < paths.length ? (slice[slice.length - 1] ?? null) : null;
	return { entries: slice.map((p) => state.entries[p]!), next, files: paths.filter((p) => !state.entries[p]!.deleted).length };
}
