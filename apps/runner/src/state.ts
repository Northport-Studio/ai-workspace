import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { log } from "./log.ts";
import { writeFileAtomic } from "./persist.ts";

/** What a file looked like when this process last read or wrote it. */
const stamp = (file: string): string | null => {
	try {
		const st = statSync(file);
		return `${st.mtimeMs}:${st.size}:${st.ino}`;
	} catch {
		return null;
	}
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Two versions of one state document, joined so neither loses an entry: maps keep every key (the disk's copy wins
 * where both have one), numbers take the larger value (counters such as `nextUid` never go back and hand an id out twice).
 */
export function mergeState<T>(mine: T, disk: T): T {
	if (!isRecord(mine) || !isRecord(disk)) return disk;
	const out: Record<string, unknown> = { ...mine };
	for (const [key, theirs] of Object.entries(disk)) {
		const ours = out[key];
		if (isRecord(ours) && isRecord(theirs)) out[key] = { ...ours, ...theirs };
		else if (typeof ours === "number" && typeof theirs === "number") out[key] = Math.max(ours, theirs);
		else out[key] = theirs;
	}
	return out as T;
}

/**
 * A small JSON document persisted atomically under `<dataDir>/state/`.
 *
 * Only one process should ever write a data directory (`instance-lock.ts`, `data-dir-owner.ts`). Should another one
 * write the same file anyway, it is read again and joined with this copy before anything is written, so a workspace
 * mapping the other process made is never dropped by this one's next write (last writer wins lost workspaces before).
 */
export class StateFile<T> {
	private value: T;
	private seen: string | null = null;
	private warned = false;

	constructor(
		private readonly file: string,
		private readonly initial: T,
	) {
		this.value = initial;
		const read = this.readDisk();
		if (read !== null) this.value = read;
		this.seen = stamp(file);
	}

	private readDisk(): T | null {
		if (!existsSync(this.file)) return null;
		try {
			return { ...this.initial, ...(JSON.parse(readFileSync(this.file, "utf8")) as T) };
		} catch {
			// A corrupt state file must not take the runner down; the caller revalidates what it reads.
			return null;
		}
	}

	/** Takes in what another process wrote since this one last looked. */
	private refresh(): void {
		const now = stamp(this.file);
		if (now === this.seen) return;
		const disk = this.readDisk();
		this.seen = now;
		if (disk === null) return;
		if (!this.warned) {
			this.warned = true;
			log.error("state_file_changed_underneath", { file: this.file, note: "another process wrote this runner's state; both copies are kept. Two runners must never share a data directory." });
		}
		this.value = mergeState(this.value, disk);
	}

	get(): T {
		this.refresh();
		return this.value;
	}

	update(mutate: (value: T) => void): void {
		this.refresh();
		mutate(this.value);
		writeFileAtomic(this.file, `${JSON.stringify(this.value, null, 2)}\n`);
		this.seen = stamp(this.file);
	}
}

export const stateFile = <T>(stateDir: string, name: string, initial: T) => new StateFile<T>(join(stateDir, `${name}.json`), initial);
