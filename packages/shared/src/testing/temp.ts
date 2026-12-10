import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const made: string[] = [];
let hooked = false;

/**
 * A new empty directory under the system temp directory, for a test's files. A test does not clean up after itself
 * (remove one early with `rmSync` when the test needs it gone): the apps' test preload (`./cleanup.ts`) removes them all
 * after the tests, and any other process removes them when it exits.
 */
export function tempDir(prefix = "yard-test-"): string {
	const dir = mkdtempSync(join(tmpdir(), prefix));
	made.push(dir);
	if (!hooked) {
		hooked = true;
		// `bun test` does not emit `exit`, hence the preload; a script (a dev stack with the fake GitHub) does.
		process.once("exit", removeTempDirs);
	}
	return dir;
}

/** Removes every directory `tempDir` made so far. */
export function removeTempDirs(): void {
	for (const path of made.splice(0)) {
		try {
			rmSync(path, { recursive: true, force: true });
		} catch {
			// A file a box made as another user: the temp directory's own cleanup takes it.
		}
	}
}
