/** A push GitHub refuses for a workflow file names the permission it needs (fixture: the stderr of a refused push). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { GitError, workflowRefusal } from "./run.ts";

const refused = readFileSync(join(import.meta.dir, "__fixtures__", "push-workflow-refused.txt"), "utf8");

test("a GitHub App without the Workflows permission is told so, with the file", () => {
	const err = new GitError(["push"], { code: 1, stdout: "", stderr: refused } as never);
	expect(err.code).toBe("github_workflow_permission");
	expect(err.message).toContain(".github/workflows/deploy.yml");
	expect(err.message).toContain("Workflows permission");
});

test("a token without the workflow scope is told to add it", () => {
	const message = workflowRefusal("! [remote rejected] main -> main (refusing to allow an OAuth App to create or update workflow `.github/workflows/ci.yml` without `workflow` scope)");
	expect(message).toContain("`workflow` scope");
});

test("any other refusal stays git_failed with git's words", () => {
	const err = new GitError(["push"], { code: 1, stdout: "", stderr: "remote: Permission to northport/atlas.git denied to alexkim." } as never);
	expect(err.code).toBe("git_failed");
	expect(err.message).toBe("git push failed: remote: Permission to northport/atlas.git denied to alexkim.");
});
