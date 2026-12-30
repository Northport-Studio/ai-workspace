import { mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { git, gitRepo, tempDir } from "@yard/shared/testing";
import type { BoxSpec } from "../box/driver.ts";
import { ProcessDriver } from "../box/process.ts";
import { GitOps } from "./ops.ts";
import { Git } from "./run.ts";

/* DM22: a worktree the layout migration renamed into `.yard/worktrees/` works again after `repairWorktrees`. */
describe("repairWorktrees", () => {
	test("points git at a moved worktree, keeping its branch and its work", async () => {
		const base = tempDir("yard-wt-repair-");
		const home = join(base, "ws");
		const seed = await gitRepo({ files: { "a.txt": "a\n" }, dir: join(base, "seed") });
		const primary = join(home, "repos", "app");
		await git(base, "clone", "-q", seed, primary);
		const old = join(home, "fix-login", "app");
		mkdirSync(join(home, "fix-login"), { recursive: true });
		await git(primary, "worktree", "add", "-q", "-b", "ctr/fix-login", old);
		const spec: BoxSpec = { id: "ws-repair", kind: "workspace", workspaceId: "ws_repair", container: null, user: "u", group: "g", uid: 0, gid: 0, home, workdir: home, runDir: join(base, "run"), gpu: false, env: {}, limits: {} };
		const ops = new GitOps(new Git(new ProcessDriver(true)));

		const moved = join(home, ".yard", "worktrees", "SHED-41--app");
		mkdirSync(join(home, ".yard", "worktrees"), { recursive: true });
		renameSync(old, moved);
		expect(await ops.repairWorktrees(spec, primary, [moved])).toBe(true);

		expect(await git(moved, "rev-parse", "--abbrev-ref", "HEAD")).toBe("ctr/fix-login");
		const list = await git(primary, "worktree", "list", "--porcelain");
		expect(list).toContain(`worktree ${moved}`);
		expect(list).not.toContain(`worktree ${old}`);
		expect(await ops.repairWorktrees(spec, primary, [])).toBe(true);
	});
});
