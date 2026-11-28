import { describe, expect, test } from "bun:test";
import { missingToolsAction, toolChecks, toolLines } from "./setup-tools.ts";

const all = { git: "git version 2.47.1", gitLfs: "git-lfs/3.6.0 (GitHub; linux amd64; go 1.23)", agents: ["claude"], terminals: true };

describe("the setup's tools check", () => {
	for (const platform of ["win32", "linux", "darwin"] as const) {
		test(`${platform}: an agent CLI that was found never asks to install one`, () => {
			const checks = toolChecks(all, platform);
			expect(missingToolsAction(checks, "yard runner up")).toBeNull();
			expect(toolLines(checks).join("\n")).not.toContain("ACTION NEEDED");
		});

		test(`${platform}: no agent CLI found: ACTION NEEDED: install an agent CLI, with the commands`, () => {
			const block = missingToolsAction(toolChecks({ ...all, agents: [] }, platform), "yard runner up")!;
			expect(block).toContain("ACTION NEEDED: install an agent CLI");
			expect(block).toContain(platform === "win32" ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash");
			expect(block).toContain("npm install -g @openai/codex");
		});
	}

	test("each check is a line: ✓ found, ! missing recommended, ✗ missing required", () => {
		const lines = toolLines(toolChecks({ git: null, gitLfs: null, agents: ["claude", "codex"], terminals: true }, "linux"));
		expect(lines[0]).toMatch(/^✗ git\s+missing: repositories cannot be cloned$/);
		expect(lines[1]).toMatch(/^! git-lfs\s+missing: repositories that use Git LFS/);
		expect(lines[2]).toMatch(/^✓ agent CLI\s+claude, codex$/);
	});

	test("git-lfs missing on Windows: winget, then git lfs install; on Linux the package manager, not run for you", () => {
		const win = toolChecks({ ...all, gitLfs: null }, "win32").find((c) => c.id === "git-lfs")!;
		expect(win.install[0]).toMatchObject({ runnable: true });
		expect(win.install[0]!.command).toContain("winget install --id GitHub.GitLFS");
		const linux = toolChecks({ ...all, gitLfs: null }, "linux").find((c) => c.id === "git-lfs")!;
		expect(linux.install[0]).toMatchObject({ runnable: false });
		const block = missingToolsAction(toolChecks({ ...all, gitLfs: null }, "linux"), "yard runner up")!;
		expect(block).toContain("ACTION NEEDED: install git-lfs");
		expect(block).not.toContain("agent CLI");
	});
});
