// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import { terminalTitle, worktreePath } from "./worktree.ts";

test("the code terminal's title names the machine, the worktree and its branch", () => {
	expect(terminalTitle({ machine: "studio-mac", container: "launch", repo: "app", branch: "launch" })).toBe("studio-mac ~/launch/app (launch)");
	expect(terminalTitle({ machine: null, container: "launch", repo: null, branch: null })).toBe("~/launch");
	expect(worktreePath({ container: null, repo: null })).toBe("~");
});
