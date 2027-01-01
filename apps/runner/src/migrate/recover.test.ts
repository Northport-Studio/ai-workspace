/**
 * Layout v2 on the runner's start (`recoverLayout`): a move cut off half way (here: the process dies while the ops are
 * applied) is finished from its saved plan, and the home ends exactly as an uncut move leaves it; a run that cannot
 * finish is undone, that run only. A second start finds nothing to do.
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { forgetLayoutVersion, layoutVersion } from "../fs/layout.ts";
import { readJournal } from "./index.ts";
import { interruptedLayoutRun, migrateProjectLayout, recoverLayout } from "./layout-v2.ts";

let base: string;
let home: string;
let backupDir: string;

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-recover-v2-"));
	home = join(base, "home");
	backupDir = join(base, "backup");
	mkdirSync(home);
});
afterEach(() => {
	forgetLayoutVersion(home);
	rmSync(base, { recursive: true, force: true });
});

const put = (root: string, rel: string, data: string) => {
	mkdirSync(join(root, rel, ".."), { recursive: true });
	writeFileSync(join(root, rel), data);
};

/** A v1 home with docs, canvas, two containers (one with a worktree), a closed one and a unicode name. */
function seed(root: string) {
	put(root, ".yard/canvas/canvas.json", '{"blocks":[]}');
	put(root, ".yard/canvas/edges.json", "[]");
	put(root, "notes/idée ✓.md", "# Zoë 漢字\n");
	for (const slug of ["fix-login", "add-search"]) {
		put(root, `${slug}/.git/HEAD`, "ref: refs/heads/main\n");
		put(root, `${slug}/spec.md`, `# ${slug}\n`);
		put(root, `${slug}/.yard/report.md`, "x".repeat(50_000));
	}
	put(root, "fix-login/app/.git", "gitdir: /elsewhere\n");
	put(root, "fix-login/app/src/x.ts", "x");
	put(root, ".archived/old-thing/spec.md", "# Old\n");
}
const items = [
	{ slug: "fix-login", key: "SHED", n: 41, title: "Fix login" },
	{ slug: "add-search", key: "SHED", n: 42, title: "Add search" },
	{ slug: "old-thing", key: "SHED", n: 7 },
];

/** Every file under `root` with its content, the marker's time left out. */
function tree(root: string): Record<string, string> {
	const out: Record<string, string> = {};
	const walk = (dir: string) => {
		for (const name of readdirSync(dir)) {
			const abs = join(dir, name);
			if (statSync(abs).isDirectory()) walk(abs);
			else out[relative(root, abs)] = readFileSync(abs, "utf8").replace(/"migratedAt":"[^"]+"/, "");
		}
	};
	walk(root);
	return out;
}

/** Runs the move and dies after `n` files or directories were made (the chown hook is called on each). */
function crashAfter(n: number) {
	let made = 0;
	expect(() =>
		migrateProjectLayout({
			home,
			backupDir,
			items,
			chown: () => {
				if (++made > n) throw new Error("killed");
			},
		}),
	).toThrow("killed");
	forgetLayoutVersion(home);
}

describe("layout v2 recovery on start", () => {
	it("a move cut off half way is finished from its plan, and the home is what an uncut move makes", () => {
		// The same home moved without a cut, for comparison.
		const ref = join(base, "ref");
		seed(ref);
		migrateProjectLayout({ home: ref, backupDir: join(base, "ref-backup"), items });
		forgetLayoutVersion(ref);

		seed(home);
		crashAfter(3);
		expect(readJournal(backupDir)?.state).toBe("applying");
		expect(layoutVersion(home)).toBe(1);
		expect(interruptedLayoutRun({ home, backupDir })).toEqual({ dir: backupDir, incremental: false });

		const r = recoverLayout({ home, backupDir });
		expect(r.outcome).toBe("finished");
		expect(r.outcome === "finished" && r.result.resumed).toBe(true);
		expect(layoutVersion(home)).toBe(2);
		expect(tree(home)).toEqual(tree(ref));

		// A second start: nothing to do, nothing changes.
		expect(interruptedLayoutRun({ home, backupDir })).toBeNull();
		expect(recoverLayout({ home, backupDir }).outcome).toBe("none");
		expect(tree(home)).toEqual(tree(ref));
	});

	it("a cut at any point finishes the same way", () => {
		const ref = join(base, "ref");
		seed(ref);
		migrateProjectLayout({ home: ref, backupDir: join(base, "ref-backup"), items });
		forgetLayoutVersion(ref);
		const want = tree(ref);
		for (const n of [0, 1, 5, 9, 14]) {
			rmSync(home, { recursive: true, force: true });
			rmSync(backupDir, { recursive: true, force: true });
			mkdirSync(home);
			seed(home);
			let cut = true;
			try {
				crashAfter(n);
			} catch {
				// Past the last op: the move was not cut.
				cut = false;
			}
			if (cut) expect(recoverLayout({ home, backupDir }).outcome).toBe("finished");
			forgetLayoutVersion(home);
			expect(tree(home)).toEqual(want);
		}
	});

	it("a run that cannot finish is undone: the home is as it was before the move", () => {
		seed(home);
		const before = tree(home);
		crashAfter(3);
		// The cause is still there on the next start: every directory the move makes fails.
		const r = recoverLayout({
			home,
			backupDir,
			chown: () => {
				throw new Error("disk full");
			},
		});
		expect(r).toMatchObject({ outcome: "rolled-back", error: "disk full" });
		forgetLayoutVersion(home);
		expect(layoutVersion(home)).toBe(1);
		expect(tree(home)).toEqual(before);
		expect(interruptedLayoutRun({ home, backupDir })).toBeNull();
		// The next move starts afresh and works.
		expect(migrateProjectLayout({ home, backupDir, items }).migrated).toBe(true);
		expect(existsSync(join(home, ".yard/items/SHED-41.item/spec.md"))).toBe(true);
	});
});
