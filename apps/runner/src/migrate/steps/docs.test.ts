import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDocIndex } from "../../doc/docs-files.ts";
import { forgetLayoutVersion, layoutVersion } from "../../fs/layout.ts";
import { readJournal } from "../index.ts";
import { migrateProjectLayout, projectLayoutStatus, rollbackProjectLayout } from "../layout-v2.ts";
import { planDocs, rewriteLinks } from "./docs.ts";

let base: string;
let home: string;
let backupDir: string;

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-docs-v2-"));
	home = join(base, "home");
	backupDir = join(base, "backup");
	mkdirSync(home);
});
afterEach(() => {
	forgetLayoutVersion(home);
	rmSync(base, { recursive: true, force: true });
});

const put = (rel: string, data: string | Buffer) => {
	mkdirSync(join(home, rel, ".."), { recursive: true });
	writeFileSync(join(home, rel), data);
};
const read = (rel: string) => readFileSync(join(home, rel), "utf8");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]);

const docs = [
	{ id: "doc_aaaaaaaa11", title: "Launch plan", file: "docs/aaaaaaaa-launch-plan.md", position: 0 },
	{ id: "doc_bbbbbbbb22", title: "Launch plan", file: "docs/bbbbbbbb-launch-plan.md", position: 1 },
	{ id: "doc_cccccccc33", title: "Notes", file: "docs/cccccccc-notes.md", position: 2 },
];

/** A v1 home: three docs (two with the same title), one with images, the canvas state in `.yard/docs`. */
function seed() {
	put(".yard/docs.json", `${JSON.stringify(docs, null, 2)}\n`);
	put("docs/aaaaaaaa-launch-plan.md", "# Launch plan\n\nSee ![chart](img/chart.png) and ![logo](logo.png \"Logo\").\nAlso [notes](cccccccc-notes.md) and [up](../uploads/brief.pdf) and [web](https://example.com/x.png).\n");
	put("docs/bbbbbbbb-launch-plan.md", "# Launch plan\n\nThe other one, with ![chart](img/chart.png) too.\n");
	put("docs/cccccccc-notes.md", "# Notes\n\nPlain.\n");
	put("docs/img/chart.png", PNG);
	put("docs/logo.png", PNG);
	put("docs/stray.txt", "nobody links here");
	put(".yard/docs/canvas.ybin", "state-bytes");
	put(".yard/snapshot.json", "{}");
	put(".yard/userhome/.bashrc", "export A=1\n");
	put(".git/info/exclude", "old rules\n");
	put("uploads/brief.pdf", "pdf");
}

describe("docs step", () => {
	it("plans bundles named by title, -2 on a clash, and backs up docs/ and the index", () => {
		seed();
		const plan = planDocs(home);
		expect(plan.backup).toEqual(["docs", ".yard/docs.json"]);
		const moves = plan.ops.flatMap((op) => (op.op === "move" ? [`${op.from} -> ${op.to}`] : []));
		expect(moves).toContain("docs/aaaaaaaa-launch-plan.md -> .yard/docs/launch-plan.ydoc/index.md");
		expect(moves).toContain("docs/bbbbbbbb-launch-plan.md -> .yard/docs/launch-plan-2.ydoc/index.md");
		expect(moves).toContain("docs/cccccccc-notes.md -> .yard/docs/notes.ydoc/index.md");
		expect(moves).toContain("docs/img/chart.png -> .yard/docs/launch-plan.ydoc/assets/chart.png");
		expect(moves).toContain("docs/logo.png -> .yard/docs/launch-plan.ydoc/assets/logo.png");
		expect(moves.some((m) => m.startsWith("docs/stray.txt"))).toBe(false);
	});

	it("rewrites relative links from the bundle", () => {
		const moved = new Map([["docs/a.png", ".yard/docs/x.ydoc/assets/a.png"]]);
		expect(rewriteLinks("![a](a.png) [u](../uploads/b.pdf#p2) [w](http://x/a.png) [h](#top)", moved, ".yard/docs/x.ydoc")).toBe("![a](assets/a.png) [u](../../../uploads/b.pdf#p2) [w](http://x/a.png) [h](#top)");
	});
});

describe("layout v2 migration", () => {
	it("moves the runtime state and the docs, writes meta and the index, then the marker", () => {
		seed();
		expect(layoutVersion(home)).toBe(1);
		const result = migrateProjectLayout({ home, backupDir, workspaceId: "ws_1" });
		expect(result.migrated).toBe(true);
		expect(layoutVersion(home)).toBe(2);
		expect(read(".yard/runtime/docs/canvas.ybin")).toBe("state-bytes");
		expect(read(".yard/runtime/snapshot.json")).toBe("{}");
		expect(read(".yard/runtime/userhome/.bashrc")).toBe("export A=1\n");
		expect(read(".git/info/exclude")).toContain("/.yard/runtime/");

		const page = read(".yard/docs/launch-plan.ydoc/index.md");
		expect(page).toContain("![chart](assets/chart.png)");
		expect(page).toContain('![logo](assets/logo.png "Logo")');
		expect(page).toContain("[notes](../notes.ydoc/index.md)");
		expect(page).toContain("[up](../../../uploads/brief.pdf)");
		expect(page).toContain("[web](https://example.com/x.png)");
		// The second doc's image went with the first: it points there.
		expect(read(".yard/docs/launch-plan-2.ydoc/index.md")).toContain("![chart](../launch-plan.ydoc/assets/chart.png)");
		expect(readFileSync(join(home, ".yard/docs/launch-plan.ydoc/assets/chart.png"))).toEqual(PNG);
		expect(JSON.parse(read(".yard/docs/launch-plan-2.ydoc/.meta/meta.json"))).toEqual({ schema: "yard/doc@1", id: "doc_bbbbbbbb22", title: "Launch plan" });
		expect(read(".yard/docs/notes.ydoc/index.md")).toBe("# Notes\n\nPlain.\n");

		const index = parseDocIndex(read(".yard/docs.json"))!;
		expect(index.map((e) => e.file)).toEqual([".yard/docs/launch-plan.ydoc/index.md", ".yard/docs/launch-plan-2.ydoc/index.md", ".yard/docs/notes.ydoc/index.md"]);
		expect(read("docs/stray.txt")).toBe("nobody links here");
		expect(existsSync(join(home, "docs/aaaaaaaa-launch-plan.md"))).toBe(false);

		const moved = JSON.parse(readFileSync(join(backupDir, "moved.json"), "utf8"));
		expect(moved.workspaceId).toBe("ws_1");
		expect(moved.moves).toContainEqual({ from: "docs/cccccccc-notes.md", to: ".yard/docs/notes.ydoc/index.md" });
		expect(projectLayoutStatus({ home, backupDir }).done).toBe(true);
		// Run again: the marker is there, nothing happens.
		expect(migrateProjectLayout({ home, backupDir }).migrated).toBe(false);
	});

	it("a run stopped part way is finished by the next one", () => {
		seed();
		migrateProjectLayout({ home, backupDir });
		// Undo the end of a run as a crash would leave it: marker not written, journal mid-way.
		rmSync(join(home, ".yard/layout.json"));
		const journal = readJournal(backupDir)!;
		journal.state = "applying";
		journal.next = journal.plan.ops.length - 1;
		writeFileSync(join(backupDir, "migration.json"), JSON.stringify(journal));
		forgetLayoutVersion(home);
		const again = migrateProjectLayout({ home, backupDir });
		expect(again).toMatchObject({ migrated: true, resumed: true });
		expect(layoutVersion(home)).toBe(2);
		expect(parseDocIndex(read(".yard/docs.json"))![2]!.file).toBe(".yard/docs/notes.ydoc/index.md");
	});

	it("rollback restores every byte as it was", () => {
		seed();
		const before = snapshot();
		migrateProjectLayout({ home, backupDir });
		rollbackProjectLayout({ home, backupDir });
		expect(layoutVersion(home)).toBe(1);
		expect(snapshot()).toEqual(before);
	});
});

/** Every file under the home with its bytes, as base64. */
function snapshot(): Record<string, string> {
	const out: Record<string, string> = {};
	const walk = (rel: string) => {
		for (const entry of readdirSync(join(home, rel), { withFileTypes: true })) {
			const child = rel ? `${rel}/${entry.name}` : entry.name;
			if (entry.isDirectory()) walk(child);
			else out[child] = readFileSync(join(home, child)).toString("base64");
		}
	};
	walk("");
	return out;
}
