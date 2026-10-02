import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "bun:test";
import { assertChildOfRoot, assertUnderRoot } from "./jail.ts";
import { listDir, readFile, removePath, writeFile } from "./ops.ts";

let root: string;
let outside: string;
const owner = { uid: 0, gid: 0, chown: false };

beforeAll(() => {
	const base = mkdtempSync(join(tmpdir(), "horus-jail-"));
	root = join(base, "home");
	outside = join(base, "outside");
	mkdirSync(join(root, "canvas"), { recursive: true });
	mkdirSync(outside);
	writeFileSync(join(root, "canvas", "note.md"), "hello");
	writeFileSync(join(outside, "secret.txt"), "TOP SECRET");
	// What a hostile repository could commit:
	symlinkSync(outside, join(root, "evil-dir"));
	symlinkSync(join(outside, "secret.txt"), join(root, "evil-file"));
	symlinkSync("/", join(root, "slash"));
	symlinkSync(join(root, "canvas"), join(root, "inner-link"));
	symlinkSync(join(root, "nowhere"), join(root, "dangling"));
});

describe("path jail", () => {
	test("plain paths inside the root resolve", () => {
		expect(assertUnderRoot(root, "canvas/note.md")).toEndWith("/home/canvas/note.md");
		expect(assertUnderRoot(root, "")).toEndWith("/home");
		expect(assertUnderRoot(root, "canvas/new/deep/file.md")).toEndWith("/home/canvas/new/deep/file.md");
	});

	test("lexical escapes are refused", () => {
		for (const bad of ["..", "../outside/secret.txt", "canvas/../../outside/secret.txt", "/etc/passwd", "a\0b"]) {
			expect(() => assertUnderRoot(root, bad)).toThrow();
		}
	});

	test("symlinks that leave the root are refused at any depth", () => {
		for (const bad of ["evil-dir", "evil-dir/secret.txt", "evil-file", "slash/etc/passwd", "slash", "dangling", "evil-dir/new-file.txt"]) {
			expect(() => assertUnderRoot(root, bad)).toThrow(/outside|broken/);
		}
	});

	test("symlinks that stay inside the root are followed", () => {
		expect(assertUnderRoot(root, "inner-link/note.md")).toEndWith("/home/canvas/note.md");
	});

	test("the root itself cannot be read, written or removed as a file", () => {
		expect(() => assertChildOfRoot(root, "")).toThrow();
		expect(() => assertChildOfRoot(root, ".")).toThrow();
	});
});

describe("file operations stay in the jail", () => {
	test("read and write through a hostile symlink fail and leave the target untouched", () => {
		expect(() => readFile(root, "evil-file")).toThrow();
		expect(() => readFile(root, "evil-dir/secret.txt")).toThrow();
		expect(() => writeFile(root, "evil-dir/planted.txt", "x", "utf8", owner)).toThrow();
		expect(() => writeFile(root, "evil-file", "overwritten", "utf8", owner)).toThrow();
		expect(() => removePath(root, "evil-dir/secret.txt")).toThrow();
		expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("TOP SECRET");
	});

	test("removing a hostile symlink removes the link and leaves its target alone", () => {
		removePath(root, "evil-file");
		removePath(root, "evil-dir");
		expect(existsSync(join(root, "evil-file"))).toBe(false);
		expect(existsSync(join(root, "evil-dir"))).toBe(false);
		expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("TOP SECRET");
		expect(() => removePath(root, "")).toThrow();
		expect(() => removePath(root, "canvas/..")).toThrow();
	});

	test("write creates parents; read round-trips text and binary", () => {
		writeFile(root, "uploads/a/b.txt", "héllo", "utf8", owner);
		expect(readFile(root, "uploads/a/b.txt")).toMatchObject({ content: "héllo", encoding: "utf8", truncated: false });
		writeFile(root, "uploads/bin.dat", Buffer.from([0, 1, 2, 255]).toString("base64"), "base64", owner);
		const bin = readFile(root, "uploads/bin.dat");
		expect(bin.encoding).toBe("base64");
		expect([...Buffer.from(bin.content, "base64")]).toEqual([0, 1, 2, 255]);
	});

	test("listing does not descend into symlinked directories", () => {
		const { entries } = listDir(root, "", { recursive: true, includeHidden: false });
		const paths = entries.map((e) => e.path);
		expect(paths).toContain("canvas/note.md");
		expect(paths).toContain("slash");
		expect(paths.some((p) => p.startsWith("evil-dir/") || p.startsWith("slash/"))).toBe(false);
	});
});
