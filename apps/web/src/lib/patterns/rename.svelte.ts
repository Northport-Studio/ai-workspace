/**
 * F2 renames in place. A page says which object is renamable (`target`); the "rename" command (F2)
 * bumps that object's request count, and the page passes `requestOf(key)` to its InlineEdit's
 * `requested` prop, which opens the edit each time the count goes up.
 */

/** What the registry needs from the command system. */
export interface RenameHost {
	provide(id: string, run: () => void): () => void;
}

export class RenameTarget {
	/** The key of the object F2 renames now, or null when nothing on screen can be renamed. */
	key = $state<string | null>(null);
	/** How many renames each key has been asked for. */
	counts = $state<Record<string, number>>({});

	/** Point F2 at `key` (null: nothing). */
	target(key: string | null) {
		this.key = key;
	}

	/** Open the rename of the current target, or of `key`. Returns whether one was asked for. */
	request(key: string | null = this.key): boolean {
		if (!key) return false;
		this.counts = { ...this.counts, [key]: (this.counts[key] ?? 0) + 1 };
		return true;
	}

	/** The count to pass to InlineEdit's `requested`. */
	requestOf(key: string): number {
		return this.counts[key] ?? 0;
	}

	/** Run "rename" while a page holds this target; returns the release. */
	provide(host: RenameHost): () => void {
		return host.provide("rename", () => void this.request());
	}
}
