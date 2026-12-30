import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "bun:test";
import { tempDir } from "@yard/shared/testing";
import { forgetLayoutVersion } from "./fs/layout.ts";
import type { Owner } from "./fs/ops.ts";
import { trashBundle } from "./objects/rename.ts";
import { listTrash, purgeTrash, putInTrash, restoreFromTrash, sweepDirectory, trashName } from "./trash.ts";

test("only entries past the grace period are removed", () => {
	const dir = tempDir("yard-trash-");
	const now = Date.now();
	const old = `yws-1-bulk-select-${now - 30 * 3600_000}`;
	const fresh = `yws-1-upload-flow-${now - 2 * 3600_000}`;
	for (const name of [old, fresh]) {
		mkdirSync(join(dir, name, "canvas"), { recursive: true });
		writeFileSync(join(dir, name, "canvas", "a.md"), "x");
	}
	expect(sweepDirectory(dir, 24 * 3600_000, now)).toEqual([old]);
	expect(existsSync(join(dir, old))).toBe(false);
	expect(existsSync(join(dir, fresh, "canvas", "a.md"))).toBe(true);
	// Zero means "never", and a missing directory is not an error.
	expect(sweepDirectory(dir, 0, now + 365 * 24 * 3600_000)).toEqual([]);
	expect(sweepDirectory(join(dir, "nope"), 1000)).toEqual([]);
});

describe("a project's trash", () => {
	const owner: Owner = { uid: 0, gid: 0, chown: false };
	let home = "";
	const put = (rel: string, text: string) => {
		mkdirSync(join(home, rel, ".."), { recursive: true });
		writeFileSync(join(home, rel), text);
	};
	const fresh = () => {
		home = tempDir("yard-ptrash-");
		put(".yard/layout.json", JSON.stringify({ v: 2 }));
		forgetLayoutVersion(home);
		put("shed/plan.md", "# Plan");
		put("shed/photos/a.jpg", "jpg");
	};
	afterEach(() => forgetLayoutVersion(home));

	test("names fit the trash's pattern", () => {
		expect(trashName("My notes (2).md")).toBe("My-notes-2-.md");
		expect(trashName(".env")).toBe("env");
		expect(trashName("???")).toBe("file");
	});

	test("put, list and restore a file and a folder", () => {
		fresh();
		const now = 1_767_000_000_000;
		const res = putInTrash(home, owner, ["shed/plan.md", "shed/photos", "shed/missing.md"], "Ada", now);
		expect(res.trashed.map((t) => [t.id, t.from, t.dir, t.by])).toEqual([
			[`plan.md-${now}`, "shed/plan.md", false, "Ada"],
			[`photos-${now}`, "shed/photos", true, "Ada"],
		]);
		expect(res.failed.map((f) => [f.id, f.code])).toEqual([["shed/missing.md", "not_found"]]);
		expect(existsSync(join(home, "shed/plan.md"))).toBe(false);
		expect(listTrash(home).entries.map((e) => e.name).sort()).toEqual(["photos", "plan.md"]);

		// Something new in the old place: that one waits, the other goes back.
		put("shed/plan.md", "new");
		const back = restoreFromTrash(home, owner, [`plan.md-${now}`, `photos-${now}`]);
		expect(back.restored).toEqual([{ id: `photos-${now}`, path: "shed/photos" }]);
		expect(back.failed.map((f) => f.code)).toEqual(["exists"]);
		expect(readFileSync(join(home, "shed/photos/a.jpg"), "utf8")).toBe("jpg");
		expect(listTrash(home).entries.map((e) => e.id)).toEqual([`plan.md-${now}`]);
	});

	test("the same name twice gets two entries; purge deletes for good", () => {
		fresh();
		const now = 1_767_000_000_000;
		putInTrash(home, owner, ["shed/plan.md"], "Ada", now);
		put("shed/plan.md", "again");
		putInTrash(home, owner, ["shed/plan.md"], "Ada", now);
		const ids = listTrash(home).entries.map((e) => e.id).sort();
		expect(ids).toEqual([`plan.md-${now}`, `plan.md-${now + 1}`]);
		expect(purgeTrash(home, owner, [ids[0]!]).removed).toEqual([ids[0]!]);
		expect(existsSync(join(home, ".yard/trash", ids[0]!))).toBe(false);
		expect(listTrash(home).entries.map((e) => e.id)).toEqual([ids[1]!]);
	});

	test("objects are not put away from Files, and a trashed bundle goes back where its kind lives", () => {
		fresh();
		put(".yard/prototypes/remap.yproto/prototype.json", JSON.stringify({ schema: "yard/proto@2", title: "Remap" }));
		expect(putInTrash(home, owner, [".yard/prototypes/remap.yproto"], "Ada").failed[0]?.code).toBe("invalid_path");
		const { trashed } = trashBundle(home, owner, ".yard/prototypes/remap.yproto");
		const entry = listTrash(home).entries.find((e) => e.bundle);
		expect(entry?.from).toBe(".yard/prototypes/remap.yproto");
		expect(restoreFromTrash(home, owner, [trashed.slice(".yard/trash/".length)]).restored[0]?.path).toBe(".yard/prototypes/remap.yproto");
	});

	test("a link planted in place of a folder is moved as a link, never followed", () => {
		fresh();
		const outside = tempDir("yard-ptrash-out-");
		writeFileSync(join(outside, "secret.txt"), "secret");
		symlinkSync(outside, join(home, "shed/out"));
		putInTrash(home, owner, ["shed/out"], "Ada", 1_767_000_000_000);
		const entry = listTrash(home).entries[0]!;
		expect(purgeTrash(home, owner, [entry.id]).removed).toEqual([entry.id]);
		expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("secret");
	});
});
