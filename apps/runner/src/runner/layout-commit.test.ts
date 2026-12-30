import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import type { RootRef, WorkspaceAccount } from "@yard/shared/protocol";
import { git, gitRepo, tempDir } from "@yard/shared/testing";
import type { BoxSpec } from "../box/driver.ts";
import { ProcessDriver } from "../box/process.ts";
import { GitOps } from "../git/ops.ts";
import { Git } from "../git/run.ts";
import { commitLayoutMove, LAYOUT_COMMIT } from "./layout-handlers.ts";

const DOC = (n: number) => `# Plan\n\n${Array.from({ length: 40 }, (_, i) => `Line ${i} of the plan, a line long enough to be its own.`).join("\n")}\n\nRevision ${n}.\n`;

/* DM26: the layout v2 move is one home commit, and a doc's history follows it from its new path to its old one. */
describe("commitLayoutMove", () => {
	test("commits the moved home once and keeps each doc's history", async () => {
		const base = tempDir("yard-layout-commit-");
		const home = join(base, "ws");
		await gitRepo({ files: { "docs/plan.md": DOC(1) }, dir: home });
		writeFileSync(join(home, "docs/plan.md"), DOC(2));
		await git(home, "commit", "-q", "-am", "Edit plan");

		mkdirSync(join(home, ".yard", "docs", "plan"), { recursive: true });
		renameSync(join(home, "docs/plan.md"), join(home, ".yard/docs/plan/index.md"));

		const spec: BoxSpec = { id: "ws-layout", kind: "workspace", workspaceId: "ws_layout", container: null, user: "u", group: "g", uid: 0, gid: 0, home, workdir: home, runDir: join(base, "run"), gpu: false, env: {}, limits: {} };
		const ops = new GitOps(new Git(new ProcessDriver(true)));
		const announced: { ref: RootRef; head: string }[] = [];
		const runner = {
			boxes: { spec: () => spec, ensure: async (s: BoxSpec) => s },
			commitHistory: (s: BoxSpec, dir: string, message: string, author: { name: string; email: string }) => ops.commitAll(s, dir, message, author),
			committed: (_account: WorkspaceAccount, ref: RootRef, head: string) => void announced.push({ ref, head }),
		} as unknown as Parameters<typeof commitLayoutMove>[0];
		const account = { workspaceId: "ws_layout", home } as WorkspaceAccount;

		const head = await commitLayoutMove(runner, account);
		expect(head).toBe(await git(home, "rev-parse", "HEAD"));
		expect(announced).toEqual([{ ref: { workspaceId: "ws_layout", scope: "workspace" }, head: head as string }]);
		expect((await git(home, "log", "--follow", "--format=%s", "--", ".yard/docs/plan/index.md")).split("\n")).toEqual([LAYOUT_COMMIT, "Edit plan", "init"]);
		expect(await git(home, "status", "--porcelain")).toBe("");

		// Nothing more moved: no second commit, nothing announced.
		expect(await commitLayoutMove(runner, account)).toBeNull();
		expect(announced.length).toBe(1);
	});

	test("a home without a history repo is left alone", async () => {
		const home = tempDir("yard-layout-nogit-");
		const runner = { boxes: { spec: () => { throw new Error("no box needed"); } } } as unknown as Parameters<typeof commitLayoutMove>[0];
		expect(await commitLayoutMove(runner, { workspaceId: "ws_x", home } as WorkspaceAccount)).toBeNull();
	});
});
