import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { git, gitRepo, tempDir } from "@yard/shared/testing";
import type { BoxSpec } from "../box/driver.ts";
import { ProcessDriver } from "../box/process.ts";
import { RpcError } from "../rpc.ts";
import { GitOps } from "./ops.ts";
import { Git } from "./run.ts";

/*
 * git checks a branch out in one worktree only. A project whose branch another worktree has (one made outside Yard,
 * or another project's) is refused with `branch_checked_out`, the branch and where it is, so the API can give the
 * project another branch instead of stopping on git's own words.
 */
async function setup() {
	const base = tempDir("yard-busy-");
	const home = join(base, "ws");
	const primary = await gitRepo({ dir: join(home, "repos", "web"), files: { "a.txt": "a\n" } });
	const spec: BoxSpec = { id: "ws-busy", kind: "workspace", workspaceId: "ws_busy", container: null, user: "u", group: "g", uid: 0, gid: 0, home, workdir: home, runDir: join(base, "run"), gpu: false, env: {}, limits: {} };
	return { home, primary, spec, ops: new GitOps(new Git(new ProcessDriver(true))) };
}

describe("a branch another worktree has checked out", () => {
	test("is refused as branch_checked_out, naming the branch and where it is; a free one is checked out", async () => {
		const { home, primary, spec, ops } = await setup();
		const other = join(home, "parent", "web");
		await git(primary, "worktree", "add", "-q", "--no-track", "-b", "ui-2", other, "main");

		expect(await ops.checkedOutAt(spec, primary, "ui-2")).toBe(other);
		expect(await ops.checkedOutAt(spec, primary, "ui-3")).toBeNull();

		const target = join(home, "child", "web");
		const err = await ops.addWorktree(spec, primary, target, "ui-2", "main").catch((e: unknown) => e);
		expect(err).toBeInstanceOf(RpcError);
		expect((err as RpcError).code).toBe("branch_checked_out");
		expect((err as RpcError).detail).toMatchObject({ branch: "ui-2", path: other });
		expect(existsSync(join(target, ".git"))).toBe(false);

		await ops.addWorktree(spec, primary, target, "ui-2-2", "main");
		expect(await git(target, "rev-parse", "--abbrev-ref", "HEAD")).toBe("ui-2-2");
	});
});
