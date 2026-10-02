import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { sweepDirectory } from "./trash.ts";

test("only entries past the grace period are removed", () => {
	const dir = mkdtempSync(join(tmpdir(), "horus-trash-"));
	const now = Date.now();
	const old = `hws-1-bulk-select-${now - 30 * 3600_000}`;
	const fresh = `hws-1-upload-flow-${now - 2 * 3600_000}`;
	for (const name of [old, fresh]) {
		mkdirSync(join(dir, name, "canvas"), { recursive: true });
		writeFileSync(join(dir, name, "canvas", "a.md"), "x");
	}
	expect(sweepDirectory(dir, 24 * 3600_000, now)).toEqual([old]);
	expect(existsSync(join(dir, old))).toBe(false);
	expect(existsSync(join(dir, fresh, "canvas", "a.md"))).toBe(true);
	// Zero means "never", and a missing directory is not an error.
	expect(sweepDirectory(dir, 0, now + 365 * 24 * 3600_000)).toEqual([]);
	expect(sweepDirectory(join(dir, "nope"), 1000)).toEqual([]);
});
