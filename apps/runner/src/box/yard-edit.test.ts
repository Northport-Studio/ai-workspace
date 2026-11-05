import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyEdits, parseEdits } from "../../../../docker/box/yard-edit.ts";

/**
 * `yard edit` (`docker/box/yard-edit.ts`): checked edits for agents. The point of it is that a mismatch never leaves
 * half an edit behind, so most cases here check that nothing was written.
 */
const YARD = join(import.meta.dir, "..", "..", "..", "..", "docker", "box", "yard.ts");

function tree(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "yard-edit-"));
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	return dir;
}

const block = (path: string, old: string, next: string, all = false) => `<<<<edit ${all ? "--all " : ""}${path}\n${old}\n====edit\n${next}\n>>>>edit\n`;
const read = (dir: string, path: string) => readFileSync(join(dir, path), "utf8");

function edit(dir: string, request: string) {
	const parsed = parseEdits(request);
	expect(parsed.errors).toEqual([]);
	return applyEdits(parsed.blocks, dir);
}

/** The real command, as an agent runs it: no box session, and a PATH with bun on it but not python. */
function run(dir: string, request: string) {
	const res = Bun.spawnSync(["bun", YARD, "edit"], { cwd: dir, stdin: Buffer.from(request), env: { PATH: dirname(process.execPath) } });
	return { code: res.exitCode, out: res.stdout.toString(), err: res.stderr.toString() };
}

describe("yard edit", () => {
	test("several blocks across several files apply in one call, each file reported", () => {
		const dir = tree({ "a.ts": "const a = 1;\nconst b = 2;\n", "src/b.ts": "export function old() {}\n" });
		const res = run(dir, block("a.ts", "const a = 1;", "const a = 10;\nconst a2 = 11;") + block("a.ts", "const b = 2;", "const b = 20;") + block("src/b.ts", "old()", "renamed()"));
		expect(res).toEqual({ code: 0, out: "a.ts: 2 edits, +3 -2\nsrc/b.ts: 1 edit, +1 -1\n", err: "" });
		expect(read(dir, "a.ts")).toBe("const a = 10;\nconst a2 = 11;\nconst b = 20;\n");
		expect(read(dir, "src/b.ts")).toBe("export function renamed() {}\n");
	});

	test("one block that does not match leaves every file as it was, with exit code 1", () => {
		const dir = tree({ "a.ts": "one\n", "b.ts": "two\n" });
		const res = run(dir, block("a.ts", "one", "ONE") + block("b.ts", "three", "THREE"));
		expect(res.code).toBe(1);
		expect(res.err).toContain("nothing written");
		expect(res.err).toContain("b.ts: block 2 (line 6): old text not found");
		expect(read(dir, "a.ts")).toBe("one\n");
		expect(read(dir, "b.ts")).toBe("two\n");
	});

	test("more than one match without --all is refused, with the lines it matched", () => {
		const dir = tree({ "a.ts": "x\ny\nx\n" });
		const res = edit(dir, block("a.ts", "x", "z"));
		expect(res).toEqual({ ok: false, errors: ["a.ts: block 1 (line 1): old text matches 2 times (lines 1, 3); add surrounding lines to make it unique, or use --all"] });
		expect(read(dir, "a.ts")).toBe("x\ny\nx\n");
	});

	test("a miss names the line that matches apart from whitespace", () => {
		const dir = tree({ "a.ts": "if (a) {\n\treturn  b;\n}\n" });
		const res = edit(dir, block("a.ts", "    return b;", "return c;"));
		expect(res).toEqual({ ok: false, errors: ["a.ts: block 1 (line 1): old text not found; line 2 matches its first line apart from whitespace"] });
	});

	test("a missing file is an error: new files are the write tool's job", () => {
		const dir = tree({});
		expect(edit(dir, block("new.ts", "a", "b"))).toEqual({ ok: false, errors: ["new.ts: block 1 (line 1): no such file (use your write tool for a new file)"] });
	});

	test("--all with a glob replaces every match, skips .git and node_modules, and fails when nothing matches", () => {
		const dir = tree({ "src/a.ts": "oldName(oldName)\n", "src/deep/b.ts": "oldName\n", "src/c.ts": "other\n", "node_modules/x/i.ts": "oldName\n", ".git/hooks/h.ts": "oldName\n" });
		expect(edit(dir, block("**/*.ts", "oldName", "newName", true))).toEqual({
			ok: true,
			files: [
				{ path: "src/a.ts", edits: 2, added: 2, removed: 2 },
				{ path: "src/deep/b.ts", edits: 1, added: 1, removed: 1 },
			],
		});
		expect(read(dir, "src/a.ts")).toBe("newName(newName)\n");
		expect(read(dir, "node_modules/x/i.ts")).toBe("oldName\n");
		expect(read(dir, ".git/hooks/h.ts")).toBe("oldName\n");
		expect(edit(dir, block("**/*.ts", "oldName", "x", true))).toEqual({ ok: false, errors: ["**/*.ts: block 1 (line 1): --all found no match"] });
		expect(edit(dir, block("**/*.rs", "a", "b", true))).toEqual({ ok: false, errors: ["**/*.rs: block 1 (line 1): no file matches"] });
	});

	test("text is literal: markers that are not whole lines, and regular expression characters", () => {
		const text = "<<<<<<< HEAD\n====\nconst re = /^(a|b)$.*/;\nconst s = '$1 \\\\n';\n";
		const dir = tree({ "a.ts": text });
		const res = edit(dir, block("a.ts", "<<<<<<< HEAD\n====", "# merged\n====") + block("a.ts", "/^(a|b)$.*/", "/[$]/") + block("a.ts", "'$1 \\\\n'", "'$$'"));
		expect(res.ok).toBe(true);
		expect(read(dir, "a.ts")).toBe("# merged\n====\nconst re = /[$]/;\nconst s = '$$';\n");
	});

	test("blocks apply in order: a later block sees an earlier one's result", () => {
		const dir = tree({ "a.ts": "a\n" });
		expect(edit(dir, block("a.ts", "a", "b") + block("a.ts", "b", "c")).ok).toBe(true);
		expect(read(dir, "a.ts")).toBe("c\n");
	});

	test("CRLF files keep their line endings", () => {
		const dir = tree({ "a.txt": "one\r\ntwo\r\nthree\r\n" });
		expect(edit(dir, block("a.txt", "one\ntwo", "1\n2")).ok).toBe(true);
		expect(read(dir, "a.txt")).toBe("1\r\n2\r\nthree\r\n");
	});

	test("the file's mode is kept and a symlink stays a symlink", () => {
		const dir = tree({ "run.sh": "echo old\n", "real.ts": "old\n" });
		chmodSync(join(dir, "run.sh"), 0o755);
		symlinkSync("real.ts", join(dir, "link.ts"));
		expect(edit(dir, block("run.sh", "old", "new") + block("link.ts", "old", "new")).ok).toBe(true);
		expect(statSync(join(dir, "run.sh")).mode & 0o777).toBe(0o755);
		expect(lstatSync(join(dir, "link.ts")).isSymbolicLink()).toBe(true);
		expect(read(dir, "real.ts")).toBe("new\n");
		expect(existsSync(join(dir, ".real.ts.yard-edit-" + process.pid))).toBe(false);
	});

	test("a request it cannot read is refused whole", () => {
		expect(parseEdits("<<<<edit a.ts\nold\n>>>>edit\n").errors).toEqual(['line 1: block is not closed (it needs a "====edit" line and then a ">>>>edit" line)']);
		expect(parseEdits("rm -rf /\n").errors).toEqual(['line 1: expected "<<<<edit <path>", found "rm -rf /"']);
		expect(parseEdits(block("a.ts", "", "x")).errors).toEqual(["line 1: the old text is empty (a new file is your write tool's job)"]);
		expect(parseEdits("\n").errors).toEqual(["no edit blocks given"]);
		const dir = tree({});
		expect(run(dir, "garbage\n").code).toBe(1);
	});

	test("--help prints the format", () => {
		const res = Bun.spawnSync(["bun", YARD, "edit", "--help"], { env: { PATH: dirname(process.execPath) } });
		expect(res.exitCode).toBe(0);
		expect(res.stdout.toString()).toContain("<<<<edit --all <path|glob>");
	});
});
