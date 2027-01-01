import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import { archivedDir, CANVAS_BUNDLE, containerDir, forgetLayoutVersion, itemBundles, layoutVersion } from "../../fs/layout.ts";
import { migrateProjectLayout, rollbackProjectLayout } from "../layout-v2.ts";

let base: string;
let home: string;
let backupDir: string;

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-items-v2-"));
	home = join(base, "home");
	backupDir = join(base, "backup");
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
const read = (rel: string) => readFileSync(join(home, rel), "utf8");
const account = () => ({ workspaceId: "ws_test", home }) as WorkspaceAccount;

/** A v1 home: the home canvas files, a live container with a worktree, a closed one. */
function seed() {
	put(".yard/canvas/canvas.json", '{"blocks":[]}');
	put(".yard/canvas/edges.json", "[]");
	put("notes/idea.md", "# Idea\n");
	put("fix-login/.git/HEAD", "ref: refs/heads/main\n");
	put("fix-login/spec.md", "# Fix login\n");
	put("fix-login/canvas/a.md", "note");
	put("fix-login/app/.git", "gitdir: /elsewhere\n");
	put("fix-login/app/src/x.ts", "x");
	put(".archived/old-thing/.git/HEAD", "ref: refs/heads/main\n");
	put(".archived/old-thing/spec.md", "# Old\n");
}

const items = [
	{ slug: "fix-login", key: "SHED", n: 41, title: "Fix login" },
	{ slug: "old-thing", key: "SHED", n: 7 },
	{ slug: "not-here", key: "SHED", n: 9 },
];

describe("layout v2: canvas and items", () => {
	it("moves the canvas into main.ycanvas and containers into item bundles, and back", () => {
		seed();
		const result = migrateProjectLayout({ home, backupDir, items });
		expect(result.migrated).toBe(true);
		expect(layoutVersion(home)).toBe(2);
		// DM19: the canvas files are in the bundle; notes stay.
		expect(read(`${CANVAS_BUNDLE}/canvas.json`)).toBe('{"blocks":[]}');
		expect(JSON.parse(read(`${CANVAS_BUNDLE}/.meta/meta.json`))).toMatchObject({ schema: "yard/canvas@1" });
		expect(read("notes/idea.md")).toBe("# Idea\n");
		// DM21: the live container's own files and git in its bundle, the checkout where it was.
		expect(read(".yard/items/SHED-41.item/spec.md")).toBe("# Fix login\n");
		expect(read(".yard/items/SHED-41.item/canvas/a.md")).toBe("note");
		expect(existsSync(join(home, ".yard/items/SHED-41.item/.git/HEAD"))).toBe(true);
		expect(read(".yard/items/SHED-41.item/item.md")).toContain("Fix login");
		expect(JSON.parse(read(".yard/items/SHED-41.item/.meta/item.json"))).toMatchObject({ schema: "yard/item@1", key: "SHED", n: 41 });
		// DM22: its worktree moved out of the container's old directory, named by the bundle's pointer file.
		expect(read(".yard/worktrees/SHED-41--app/src/x.ts")).toBe("x");
		expect(read(".yard/items/SHED-41.item/worktree")).toBe("repo=app\npath=.yard/worktrees/SHED-41--app\nmode=worktree\n");
		expect(existsSync(join(home, "fix-login/app"))).toBe(false);
		expect(existsSync(join(home, "fix-login/spec.md"))).toBe(false);
		// The closed one moved whole; one that is not there is skipped.
		expect(read(".yard/archive/items/SHED-7.item/spec.md")).toBe("# Old\n");
		expect(itemBundles(home)).toEqual({ "fix-login": "SHED-41.item", "old-thing": "SHED-7.item" });
		expect(containerDir(account(), "fix-login")).toBe(join(home, ".yard/items/SHED-41.item"));
		expect(archivedDir(account(), "old-thing")).toBe(join(home, ".yard/archive/items/SHED-7.item"));
		expect(result.moved["fix-login/spec.md"]).toBe(".yard/items/SHED-41.item/spec.md");

		// A second run changes nothing.
		expect(migrateProjectLayout({ home, backupDir, items }).migrated).toBe(false);

		rollbackProjectLayout({ home, backupDir });
		expect(layoutVersion(home)).toBe(1);
		expect(read("fix-login/spec.md")).toBe("# Fix login\n");
		expect(read("fix-login/app/src/x.ts")).toBe("x");
		expect(existsSync(join(home, ".yard/worktrees/SHED-41--app"))).toBe(false);
		expect(read(".archived/old-thing/spec.md")).toBe("# Old\n");
		expect(read(".yard/canvas/canvas.json")).toBe('{"blocks":[]}');
		expect(existsSync(join(home, ".yard/items/SHED-41.item/spec.md"))).toBe(false);
	});

	it("picks up an item added to a v2 home later, and rolls the increment back first", () => {
		seed();
		expect(migrateProjectLayout({ home, backupDir, items }).migrated).toBe(true);
		// A container made after the move, with a worktree and a direct-mode link.
		put("add-auth/.git/HEAD", "ref: refs/heads/main\n");
		put("add-auth/spec.md", "# Add auth\n");
		put("add-auth/api/.git", "gitdir: /elsewhere\n");
		put("add-auth/api/main.ts", "m");
		mkdirSync(join(home, "repos/web"), { recursive: true });
		symlinkSync("../repos/web", join(home, "add-auth/web"));
		const more = [...items, { slug: "add-auth", key: "SHED", n: 50, title: "Add auth" }];

		const inc = migrateProjectLayout({ home, backupDir, items: more });
		expect(inc).toMatchObject({ migrated: true, incremental: true });
		expect(existsSync(`${backupDir}.inc-1`)).toBe(true);
		expect(read(".yard/items/SHED-50.item/spec.md")).toBe("# Add auth\n");
		expect(read(".yard/worktrees/SHED-50--api/main.ts")).toBe("m");
		expect(read(".yard/items/SHED-50.item/worktree")).toBe(
			"repo=api\npath=.yard/worktrees/SHED-50--api\nmode=worktree\n\nrepo=web\npath=add-auth/web\nmode=direct\n",
		);
		expect(lstatSync(join(home, "add-auth/web")).isSymbolicLink()).toBe(true);
		expect(itemBundles(home)["add-auth"]).toBe("SHED-50.item");
		expect(containerDir(account(), "add-auth")).toBe(join(home, ".yard/items/SHED-50.item"));
		// Nothing new: no run, no backup directory.
		expect(migrateProjectLayout({ home, backupDir, items: more })).toMatchObject({ migrated: false, incremental: true });
		expect(existsSync(`${backupDir}.inc-2`)).toBe(false);

		const back = rollbackProjectLayout({ home, backupDir });
		expect(back.reversed).toBeGreaterThan(0);
		expect(layoutVersion(home)).toBe(1);
		expect(read("add-auth/spec.md")).toBe("# Add auth\n");
		expect(read("add-auth/api/main.ts")).toBe("m");
		expect(read("fix-login/app/src/x.ts")).toBe("x");
		expect(existsSync(join(home, ".yard/worktrees/SHED-50--api"))).toBe(false);
	});
});
