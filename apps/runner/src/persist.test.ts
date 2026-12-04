import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFileAtomic } from "./persist";

test("writeFileAtomic writes a bare file name in the current folder", () => {
	const dir = mkdtempSync(join(tmpdir(), "persist-"));
	const cwd = process.cwd();
	try {
		process.chdir(dir);
		writeFileAtomic("port.json", "{}\n");
		expect(readFileSync(join(dir, "port.json"), "utf8")).toBe("{}\n");
	} finally {
		process.chdir(cwd);
		rmSync(dir, { recursive: true, force: true });
	}
});

test("writeFileAtomic creates missing folders", () => {
	const dir = mkdtempSync(join(tmpdir(), "persist-"));
	try {
		writeFileAtomic(join(dir, "a", "b", "c.json"), "x");
		expect(readFileSync(join(dir, "a", "b", "c.json"), "utf8")).toBe("x");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
