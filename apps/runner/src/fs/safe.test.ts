import { describe, expect, test } from "bun:test";
import { copyFileSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "@yard/shared/testing";
import { moveDir, type ReplaceIo, replaceWith, safeWrite, safeWriteStream } from "./safe.ts";

const fresh = () => tempDir("yard-safe-");

const leftovers = (dir: string) => readdirSync(dir).filter((n) => n.startsWith(".yard-tmp-"));

/** Real files, with `rename` failing as it can on Windows. */
function windowsIo(overrides: Partial<ReplaceIo> = {}): ReplaceIo & { slept: number[] } {
	const slept: number[] = [];
	return {
		platform: "win32",
		rename: (from, to) => {
			throw Object.assign(new Error(`ENOENT: no such file or directory, rename '${from}' -> '${join(from, "..", to)}'`), { code: "ENOENT" });
		},
		copy: copyFileSync,
		remove: (path) => rmSync(path, { force: true }),
		sleep: (ms) => void slept.push(ms),
		slept,
		...overrides,
	};
}

describe("safeWrite", () => {
	test("creates a missing file and replaces an existing one, leaving no temporary file", async () => {
		const root = fresh();
		safeWrite(root, ".git/info/exclude", "one\n");
		expect(readFileSync(join(root, ".git/info/exclude"), "utf8")).toBe("one\n");
		safeWrite(root, ".git/info/exclude", "two\n");
		expect(readFileSync(join(root, ".git/info/exclude"), "utf8")).toBe("two\n");
		await safeWriteStream(root, ".git/info/blob", (async function* () {
			yield new TextEncoder().encode("abc");
		})());
		expect(readFileSync(join(root, ".git/info/blob"), "utf8")).toBe("abc");
		expect(leftovers(join(root, ".git/info"))).toEqual([]);
	});
});

describe("moving a directory", () => {
	const busy = (times: number, code = "EPERM") => {
		let tries = 0;
		const waited: number[] = [];
		return { waited, tries: () => tries, io: (platform: string) => ({ platform, rename: () => { if (++tries <= times) throw Object.assign(new Error(code), { code }); }, sleep: async (ms: number) => void waited.push(ms) }) };
	};

	test("Windows: a folder in use is tried again, and one that stays in use says so", async () => {
		const brief = busy(2);
		await moveDir("a", "b", brief.io("win32"));
		expect([brief.tries(), brief.waited]).toEqual([3, [50, 100]]);
		const stuck = busy(99);
		await expect(moveDir("a", "b", stuck.io("win32"))).rejects.toThrow("could not move a (another program");
	});

	test("anything else fails at once: another error, or another system", async () => {
		for (const [io, tries] of [[busy(1, "ENOENT"), "win32"], [busy(1), "linux"]] as const) {
			await expect(moveDir("a", "b", io.io(tries))).rejects.toThrow();
			expect(io.tries()).toBe(1);
		}
	});
});

describe("replaceWith", () => {
	test("POSIX: a plain rename", () => {
		const dir = fresh();
		writeFileSync(join(dir, ".yard-tmp-1"), "new");
		writeFileSync(join(dir, "exclude"), "old");
		replaceWith(join(dir, ".yard-tmp-1"), join(dir, "exclude"), { platform: "linux", rename: renameSync, copy: () => expect.unreachable(), remove: (p) => rmSync(p, { force: true }), sleep: () => {} });
		expect(readFileSync(join(dir, "exclude"), "utf8")).toBe("new");
		expect(leftovers(dir)).toEqual([]);
	});

	test("POSIX: a failed rename throws and removes the temporary file", () => {
		const dir = fresh();
		writeFileSync(join(dir, ".yard-tmp-1"), "new");
		expect(() => replaceWith(join(dir, ".yard-tmp-1"), join(dir, "exclude"), { ...windowsIo(), platform: "linux" })).toThrow(/ENOENT/);
		expect(leftovers(dir)).toEqual([]);
	});

	test("Windows: a failing rename falls back to a copy, over an existing file or a missing one", () => {
		const dir = fresh();
		for (const existing of [true, false]) {
			if (existing) writeFileSync(join(dir, "exclude"), "old");
			else rmSync(join(dir, "exclude"), { force: true });
			writeFileSync(join(dir, ".yard-tmp-1"), `new ${existing}`);
			replaceWith(join(dir, ".yard-tmp-1"), join(dir, "exclude"), windowsIo());
			expect(readFileSync(join(dir, "exclude"), "utf8")).toBe(`new ${existing}`);
			expect(leftovers(dir)).toEqual([]);
		}
	});

	test("Windows: a rename that works is used as it is", () => {
		const dir = fresh();
		writeFileSync(join(dir, ".yard-tmp-1"), "new");
		replaceWith(join(dir, ".yard-tmp-1"), join(dir, "exclude"), windowsIo({ rename: renameSync, copy: () => expect.unreachable() }));
		expect(readFileSync(join(dir, "exclude"), "utf8")).toBe("new");
	});

	test("Windows: a target another program holds is retried, then succeeds", () => {
		const dir = fresh();
		writeFileSync(join(dir, ".yard-tmp-1"), "new");
		let tries = 0;
		const io = windowsIo({
			copy: (from, to) => {
				if (++tries < 3) throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
				copyFileSync(from, to);
			},
		});
		replaceWith(join(dir, ".yard-tmp-1"), join(dir, "exclude"), io);
		expect(readFileSync(join(dir, "exclude"), "utf8")).toBe("new");
		expect(io.slept).toEqual([50, 100]);
		expect(leftovers(dir)).toEqual([]);
	});

	test("Windows: a target held open for good fails with a clear message naming it, not a mangled path", () => {
		const dir = fresh();
		writeFileSync(join(dir, ".yard-tmp-1"), "new");
		const target = join(dir, "exclude");
		const io = windowsIo({
			copy: () => {
				throw Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" });
			},
		});
		expect(() => replaceWith(join(dir, ".yard-tmp-1"), target, io)).toThrow(new Error(`EPERM: could not replace ${target} (another program has it open; close it and try again)`));
		expect(io.slept).toHaveLength(5);
		expect(leftovers(dir)).toEqual([]);
	});
});
