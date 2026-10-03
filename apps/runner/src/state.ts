import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./persist.ts";

/** A small JSON document persisted atomically under `<dataDir>/state/`. */
export class StateFile<T> {
	private value: T;

	constructor(
		private readonly file: string,
		initial: T,
	) {
		this.value = initial;
		if (existsSync(file)) {
			try {
				this.value = { ...initial, ...(JSON.parse(readFileSync(file, "utf8")) as T) };
			} catch {
				// A corrupt state file must not take the runner down; the caller revalidates what it reads.
			}
		}
	}

	get(): T {
		return this.value;
	}

	update(mutate: (value: T) => void): void {
		mutate(this.value);
		writeFileAtomic(this.file, `${JSON.stringify(this.value, null, 2)}\n`);
	}
}

export const stateFile = <T>(stateDir: string, name: string, initial: T) => new StateFile<T>(join(stateDir, `${name}.json`), initial);
