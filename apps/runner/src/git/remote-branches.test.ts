/** `repo.branches`' details: the parser against what `git for-each-ref` prints (fixture captured from git 2.39). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { parseRemoteBranches } from "./ops.ts";

test("each remote branch with its last commit, newest first, without origin/HEAD", () => {
	const found = parseRemoteBranches(readFileSync(join(import.meta.dir, "__fixtures__", "remote-branches.txt"), "utf8"));
	expect(found.map((b) => b.name)).toEqual(["main", "ctr/docs-board-access-controls", "ctr/fix-yard-canvas-prototype-command"]);
	expect(found[0]).toEqual({ name: "main", commit: "cf2cb895", date: "2026-10-12T01:12:22+02:00", subject: "Define access controls for boards, not tabs (#158)" });
});
