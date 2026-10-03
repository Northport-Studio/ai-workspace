import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireInstanceLock, lockPath, releaseInstanceLock, runningInstance } from "./instance-lock.ts";

const dirs: string[] = [];
const fresh = () => {
	const dir = mkdtempSync(join(tmpdir(), "yard-lock-"));
	dirs.push(dir);
	return dir;
};
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("one runner per data directory", () => {
	test("the first start takes the lock, and gives it up when it stops", () => {
		const dir = fresh();
		expect(acquireInstanceLock(dir)).toBeNull();
		expect(runningInstance(dir)).toBe(process.pid);
		releaseInstanceLock(dir);
		expect(runningInstance(dir)).toBeNull();
	});

	test("a second start is refused while the first one runs", () => {
		const dir = fresh();
		const other = Bun.spawn(["sleep", "30"]);
		try {
			writeFileSync(lockPath(dir), `${other.pid}\n`);
			expect(acquireInstanceLock(dir)).toBe(other.pid);
			// Refused, so it leaves the other's lock alone.
			releaseInstanceLock(dir);
			expect(runningInstance(dir)).toBe(other.pid);
		} finally {
			other.kill();
		}
	});

	test("a lock left by a runner that was killed is taken over", async () => {
		const dir = fresh();
		const gone = Bun.spawn(["true"]);
		await gone.exited;
		writeFileSync(lockPath(dir), `${gone.pid}\n`);
		expect(acquireInstanceLock(dir)).toBeNull();
		expect(runningInstance(dir)).toBe(process.pid);
		writeFileSync(lockPath(dir), "not a pid\n");
		expect(acquireInstanceLock(dir)).toBeNull();
	});
});
