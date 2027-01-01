/**
 * DM44 rollback rehearsal from the CLI side: a fixture home moved to layout v2, then `yard runner layout rollback`'s
 * path, gives back every byte of v1 (the per-step proofs are in `migrate/steps/*.test.ts` and `migrate/migrate.test.ts`).
 * And `prune-backups` removes only backups of homes on v2 that are past the soak.
 */
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forgetLayoutVersion, layoutVersion } from "../fs/layout.ts";
import { readJournal, saveJournal } from "../migrate/index.ts";
import { layoutBackupDir, migrateProjectLayout } from "../migrate/layout-v2.ts";
import { BACKUP_KEEP_DAYS, planPrune, pruneLayoutBackups, rollbackLayout } from "./layout.ts";

const WS = "ws_layoutcli1";
const WS2 = "ws_layoutcli2";
let base: string;
let orgDir: string;

beforeEach(() => {
	base = mkdtempSync(join(tmpdir(), "yard-layout-cli-"));
	orgDir = join(base, "org");
	mkdirSync(orgDir);
});
afterEach(() => {
	for (const name of ["home1", "home2"]) forgetLayoutVersion(join(base, name));
	rmSync(base, { recursive: true, force: true });
});

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]);

/** A v1 home: docs with an image, the doc index, runtime state, a canvas state and git info. */
function seed(name: string): string {
	const home = join(base, name);
	const put = (rel: string, data: string | Buffer) => {
		mkdirSync(join(home, rel, ".."), { recursive: true });
		writeFileSync(join(home, rel), data);
	};
	put(".yard/docs.json", `${JSON.stringify([{ id: "doc_aaaaaaaa11", title: "Plan", file: "docs/aaaaaaaa-plan.md", position: 0 }], null, 2)}\n`);
	put("docs/aaaaaaaa-plan.md", "# Plan\n\nSee ![chart](img/chart.png).\n");
	put("docs/img/chart.png", PNG);
	put(".yard/docs/canvas.ybin", "state-bytes");
	put(".yard/snapshot.json", "{}");
	put(".yard/userhome/.bashrc", "export A=1\n");
	put(".git/info/exclude", "old rules\n");
	put("README.md", "hello\n");
	return home;
}

function snapshot(home: string): Record<string, string> {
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

/** Moves the journal's finish back `days` days, as if the move were that old. */
function age(workspaceId: string, days: number) {
	const dir = layoutBackupDir(orgDir, workspaceId);
	const journal = readJournal(dir)!;
	const at = new Date(Date.now() - days * 86_400_000).toISOString();
	saveJournal(dir, { ...journal, startedAt: at, finishedAt: at });
}

describe("yard runner layout rollback", () => {
	it("puts a home moved to v2 back to v1 byte for byte, and queues the reverse moves for the sync", () => {
		const home = seed("home1");
		const before = snapshot(home);
		migrateProjectLayout({ home, backupDir: layoutBackupDir(orgDir, WS), workspaceId: WS });
		expect(layoutVersion(home)).toBe(2);
		expect(snapshot(home)).not.toEqual(before);

		const result = rollbackLayout(orgDir, WS);
		expect(result.home).toBe(home);
		expect(result.reversed).toBeGreaterThan(0);
		expect(layoutVersion(home)).toBe(1);
		expect(snapshot(home)).toEqual(before);
		expect(existsSync(join(orgDir, "state", "sync"))).toBe(true);
		// A second rollback (the API's, once the computer is back) changes nothing.
		rollbackLayout(orgDir, WS);
		expect(snapshot(home)).toEqual(before);
	});

	it("says so when there is no backup", () => {
		expect(() => rollbackLayout(orgDir, WS)).toThrow(/no layout v2 backup/);
	});
});

describe("yard runner layout prune-backups", () => {
	it("keeps every backup younger than the soak, and never removes without --confirm", () => {
		const home = seed("home1");
		migrateProjectLayout({ home, backupDir: layoutBackupDir(orgDir, WS), workspaceId: WS });
		const [young] = planPrune(orgDir);
		expect(young).toMatchObject({ id: WS, remove: [] });
		expect(young!.keep).toMatch(/moved 0 days ago/);

		age(WS, BACKUP_KEEP_DAYS + 1);
		const [old] = pruneLayoutBackups(orgDir, false);
		expect(old).toMatchObject({ id: WS, keep: null, remove: [layoutBackupDir(orgDir, WS)] });
		expect(existsSync(layoutBackupDir(orgDir, WS))).toBe(true);
	});

	it("keeps the backup of a home rolled back, and removes an old one of a home on v2 with --confirm", () => {
		const home1 = seed("home1");
		const home2 = seed("home2");
		migrateProjectLayout({ home: home1, backupDir: layoutBackupDir(orgDir, WS), workspaceId: WS });
		migrateProjectLayout({ home: home2, backupDir: layoutBackupDir(orgDir, WS2), workspaceId: WS2 });
		rollbackLayout(orgDir, WS2);
		age(WS, BACKUP_KEEP_DAYS + 1);
		age(WS2, BACKUP_KEEP_DAYS + 1);

		const plan = pruneLayoutBackups(orgDir, true);
		expect(plan.find((d) => d.id === WS2)!.keep).toMatch(/not on layout v2/);
		expect(existsSync(layoutBackupDir(orgDir, WS))).toBe(false);
		expect(existsSync(layoutBackupDir(orgDir, WS2))).toBe(true);
		// The home itself is untouched: still on v2, files in place.
		expect(layoutVersion(home1)).toBe(2);
		expect(readFileSync(join(home1, "README.md"), "utf8")).toBe("hello\n");
	});
});
