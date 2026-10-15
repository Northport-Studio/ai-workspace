import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { listDir, listFiles, movePath, readFile, removePath, statPath, transferPath } from "./ops.ts";
import { safeRead, safeWrite } from "./safe.ts";

const owner = { uid: 0, gid: 0, chown: false };
const base = mkdtempSync(join(tmpdir(), "yard-ops-"));
let root: string;
let outside: string;

beforeEach(() => {
	const dir = mkdtempSync(join(base, "case-"));
	root = join(dir, "home");
	outside = join(dir, "outside");
	mkdirSync(join(root, "canvas"), { recursive: true });
	mkdirSync(join(outside, "nested"), { recursive: true });
	writeFileSync(join(root, "canvas", "secret.txt"), "inside");
	writeFileSync(join(outside, "secret.txt"), "OUTSIDE");
	writeFileSync(join(outside, "nested", "deep.txt"), "OUTSIDE");
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

describe("a symlink planted at the target", () => {
	test("is never read, statted as its target, listed into or moved through", () => {
		symlinkSync(join(outside, "secret.txt"), join(root, "canvas", "link.txt"));
		symlinkSync(outside, join(root, "canvas", "dir-link"));
		expect(() => readFile(root, "canvas/link.txt")).toThrow();
		expect(safeRead(root, "canvas/link.txt")).toBeNull();
		// The link itself, as a link: not a directory, never followed.
		expect(statPath(root, "canvas/dir-link")).toMatchObject({ name: "dir-link", dir: false });
		const { entries } = listDir(root, "canvas", { recursive: true, includeHidden: true });
		expect(entries.map((e) => e.path)).not.toContain("canvas/dir-link/secret.txt");
		// A rename moves the link, not what it points at.
		movePath(root, "canvas/dir-link", "moved-link", owner);
		expect(lstatSync(join(root, "moved-link")).isSymbolicLink()).toBe(true);
		expect(existsSync(join(outside, "secret.txt"))).toBe(true);
		// Transfer refuses a link and leaves its target alone.
		expect(() => transferPath(root, "canvas/link.txt", root, "copies", { move: true, owner })).toThrow(/link/);
		expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("OUTSIDE");
	});

	test("a FIFO is refused without hanging the runner", () => {
		Bun.spawnSync(["mkfifo", join(root, "canvas", "pipe")]);
		expect(() => readFile(root, "canvas/pipe")).toThrow(/not a file/);
	});
});

describe("a parent directory swapped for a symlink to /etc", () => {
	test("is refused by every operation", () => {
		rmSync(join(root, "canvas"), { recursive: true });
		symlinkSync("/etc", join(root, "canvas"));
		expect(() => readFile(root, "canvas/hostname")).toThrow();
		expect(() => statPath(root, "canvas/hostname")).toThrow();
		expect(() => listDir(root, "canvas", { recursive: false, includeHidden: true })).toThrow();
		expect(() => movePath(root, "canvas/hostname", "stolen", owner)).toThrow();
		expect(() => transferPath(root, "canvas/hostname", root, "copies", { move: false, owner })).toThrow();
		expect(() => safeWrite(root, "canvas/planted", "x")).toThrow();
		expect(() => removePath(root, "canvas/hostname")).toThrow();
		expect(existsSync("/etc/planted")).toBe(false);
	});

	test("transferring a directory copies only what is inside the root", () => {
		mkdirSync(join(root, "docs"));
		writeFileSync(join(root, "docs", "a.md"), "a");
		symlinkSync(outside, join(root, "docs", "escape"));
		const result = transferPath(root, "docs", root, "copies", { move: false, owner });
		expect(result.files).toBe(1);
		expect(listFiles(join(root, "copies")).files).toEqual(["docs/a.md"]);
	});
});

/**
 * Swaps `slot` between a real directory inside the root and a symlink to a directory outside it, as fast as it can,
 * in another process. Every operation below runs while it does; none may ever return or touch the outside files.
 */
function startSwapper(dir: string): { stop(): void } {
	const script = `
		const { renameSync } = require("node:fs");
		const d = ${JSON.stringify(dir)};
		for (;;) {
			try { renameSync(d + "/slot", d + "/real"); renameSync(d + "/evil", d + "/slot"); } catch {}
			try { renameSync(d + "/slot", d + "/evil"); renameSync(d + "/real", d + "/slot"); } catch {}
		}`;
	const child = Bun.spawn([process.execPath, "-e", script], { stdout: "ignore", stderr: "ignore" });
	return { stop: () => child.kill() };
}

describe("a symlink swapped in while operations run", () => {
	test("10,000 reads, stats and listings never return an outside file", async () => {
		mkdirSync(join(root, "slot"));
		writeFileSync(join(root, "slot", "secret.txt"), "inside");
		symlinkSync(outside, join(root, "evil"));
		const swapper = startSwapper(root);
		// Let the swapper get going.
		await Bun.sleep(50);
		let reads = 0;
		try {
			for (let i = 0; i < 10_000; i++) {
				try {
					const { content } = readFile(root, "slot/secret.txt");
					expect(content).toBe("inside");
					reads++;
				} catch (err) {
					expect((err as Error).message).not.toContain("OUTSIDE");
				}
				const raw = safeRead(root, "slot/secret.txt");
				if (raw) expect(raw.toString()).toBe("inside");
				try {
					const names = listDir(root, "slot", { recursive: true, includeHidden: true }).entries.map((e) => e.name);
					expect(names).not.toContain("nested");
				} catch {
					// Refused mid-swap: fine.
				}
				try {
					const stat = statPath(root, "slot/nested");
					expect(stat).toBeNull();
				} catch {
					// Refused mid-swap: fine.
				}
			}
		} finally {
			swapper.stop();
		}
		// The loop must have raced the swapper rather than been refused every time.
		expect(reads).toBeGreaterThan(0);
		expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("OUTSIDE");
	}, 120_000);

	test("moves and writes never land outside the root", async () => {
		mkdirSync(join(root, "slot"));
		symlinkSync(outside, join(root, "evil"));
		const swapper = startSwapper(root);
		await Bun.sleep(50);
		try {
			for (let i = 0; i < 2_000; i++) {
				try {
					safeWrite(root, `slot/w-${i}.txt`, "x");
				} catch {}
				try {
					movePath(root, "slot/secret.txt", "slot/renamed.txt", owner);
					movePath(root, "slot/renamed.txt", "slot/secret.txt", owner);
				} catch {}
			}
		} finally {
			swapper.stop();
		}
		const leaked = listFiles(outside).files.filter((f) => f.startsWith("w-") || f.startsWith(".yard-tmp"));
		expect(leaked).toEqual([]);
		expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("OUTSIDE");
	}, 120_000);
});
