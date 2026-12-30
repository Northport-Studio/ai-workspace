import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forgetLayoutVersion, layoutVersion } from "../fs/layout.ts";
import { rehearseProjectLayout, skeletonCopy } from "./rehearse.ts";

let base: string;
let home: string;

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-rehearse-"));
	home = join(base, "home");
	mkdirSync(home);
});
afterEach(() => {
	forgetLayoutVersion(home);
	rmSync(base, { recursive: true, force: true });
});

const put = (rel: string, data: string) => {
	mkdirSync(join(home, rel, ".."), { recursive: true });
	writeFileSync(join(home, rel), data);
};
const items = [{ slug: "fix-login", key: "SHED", n: 41, title: "Fix login" }];

function seed() {
	put(".yard/canvas/canvas.json", '{"blocks":[]}');
	put("fix-login/.git/HEAD", "ref: refs/heads/main\n");
	put("fix-login/spec.md", "# Fix login\n");
	put("fix-login/app/.git", "gitdir: /elsewhere\n");
	put("fix-login/app/src/x.ts", "x");
	put("fix-login/app/node_modules/a/index.js", "a");
	put("repos/app/.git/HEAD", "ref: refs/heads/main\n");
	put("repos/app/big.bin", "b");
	symlinkSync("../repos/app", join(home, "fix-login/web"));
}

describe("layout v2 rehearsal", () => {
	it("moves and rolls back a copy, leaving the home as it was", () => {
		seed();
		const scratch = join(base, "scratch");
		const result = rehearseProjectLayout({ home, scratch, items });
		expect(result).toMatchObject({ ok: true, incremental: false, missing: [] });
		expect(result.moved).toBeGreaterThan(0);
		expect(existsSync(scratch)).toBe(false);
		// Nothing in the home changed.
		expect(layoutVersion(home)).toBe(1);
		expect(readFileSync(join(home, "fix-login/spec.md"), "utf8")).toBe("# Fix login\n");
		expect(existsSync(join(home, ".yard/items"))).toBe(false);
	});

	it("copies the shape only: a checkout's .git, not its files; no clone insides", () => {
		seed();
		const copy = join(base, "copy");
		skeletonCopy(home, copy);
		expect(existsSync(join(copy, "fix-login/app/.git"))).toBe(true);
		expect(existsSync(join(copy, "fix-login/app/src"))).toBe(false);
		expect(readdirSync(join(copy, "repos"))).toEqual([]);
		expect(readFileSync(join(copy, "fix-login/spec.md"), "utf8")).toBe("# Fix login\n");
		expect(existsSync(join(copy, "fix-login/.git"))).toBe(true);
	});
});

describe("layout v2 rehearsal of a home with its own history", () => {
	it("brings the home's .git back (the demo's project stayed on v1 with one item pending)", () => {
		seed();
		put(".git/HEAD", "ref: refs/heads/main\n");
		put(".git/info/exclude", "repos/\n");
		put(".yard/docs/canvas.ybin", "");
		const result = rehearseProjectLayout({ home, scratch: join(base, "scratch"), items });
		expect(result).toMatchObject({ ok: true, missing: [] });
	});
});
