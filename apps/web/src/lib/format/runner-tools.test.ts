// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { runnerToolProblems } from "./runners.ts";

describe("runnerToolProblems", () => {
	test("a direct-mode runner without git-lfs or an agent CLI lists both, with this system's command", () => {
		const problems = runnerToolProblems({ os: "win32", tools: { git: "git version 2.47.1.windows.1", gitLfs: null, agents: [] } });
		expect(problems.map((p) => p.text)).toEqual(["No git-lfs: repositories that use Git LFS get pointer files instead of their files", "No agent CLI: agents cannot run on this computer"]);
		expect(problems[0]!.command).toContain("winget install --id GitHub.GitLFS");
		expect(problems[1]!.command).toBe("irm https://claude.ai/install.ps1 | iex");
	});
	test("nothing missing, Docker mode or an older runner: nothing to say", () => {
		expect(runnerToolProblems({ os: "linux", tools: { git: "git version 2.39.5", gitLfs: "git-lfs/3.3.0", agents: ["claude"] } })).toEqual([]);
		expect(runnerToolProblems({ os: "linux" })).toEqual([]);
		expect(runnerToolProblems(null)).toEqual([]);
	});
});
