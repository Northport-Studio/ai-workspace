/**
 * The tools a direct-mode runner needs from its machine, as `yard runner up` and `yard runner doctor --fix` check them:
 * git (required), git-lfs (recommended: repositories that use LFS get only pointer files without it) and an agent CLI
 * (needed to run agents). Each check says what it is for and, when it is missing, the command that installs it on this
 * platform, which the setup offers to run. Pure, so it can be tested; cli.ts runs the commands and prints these lines.
 */
import type { RunnerTools } from "./capabilities.ts";
import { actionBlock } from "./windows/setup.ts";

export type ToolId = "git" | "git-lfs" | "agent";

export interface ToolCheck {
	id: ToolId;
	label: string;
	/** Setup stops without it. */
	required: boolean;
	ok: boolean;
	/** What was found ("git version 2.47.1", "claude, codex"), or what goes wrong without it. */
	detail: string;
	/** Commands that install it here, one per choice (Claude Code, Codex for the agent CLI); empty when there is none to run. */
	install: { label: string; command: string; runnable: boolean }[];
}

type Platform = NodeJS.Platform;

/** How each tool is installed, by platform. `runnable`: the setup may run it when the person says yes (no root needed). */
export function installCommands(id: ToolId, platform: Platform): ToolCheck["install"] {
	const windows = platform === "win32";
	const mac = platform === "darwin";
	switch (id) {
		case "git":
			if (windows) return [{ label: "Git for Windows", command: "winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements", runnable: true }];
			if (mac) return [{ label: "Git (Xcode command line tools)", command: "xcode-select --install", runnable: true }];
			return [{ label: "Git", command: "sudo apt-get install -y git   (or your distribution's package manager)", runnable: false }];
		case "git-lfs":
			if (windows) return [{ label: "Git LFS", command: "winget install --id GitHub.GitLFS -e --accept-source-agreements --accept-package-agreements; git lfs install", runnable: true }];
			if (mac) return [{ label: "Git LFS (Homebrew)", command: "brew install git-lfs && git lfs install", runnable: true }];
			return [{ label: "Git LFS", command: "sudo apt-get install -y git-lfs && git lfs install   (or your distribution's package manager)", runnable: false }];
		case "agent":
			return [
				windows ? { label: "Claude Code", command: "irm https://claude.ai/install.ps1 | iex", runnable: true } : { label: "Claude Code", command: "curl -fsSL https://claude.ai/install.sh | bash", runnable: true },
				{ label: "Codex (needs Node.js)", command: "npm install -g @openai/codex", runnable: true },
			];
	}
}

/** The checks for what was found on this machine. */
export function toolChecks(tools: RunnerTools, platform: Platform): ToolCheck[] {
	return [
		{ id: "git", label: "git", required: true, ok: !!tools.git, detail: tools.git ?? "missing: repositories cannot be cloned", install: tools.git ? [] : installCommands("git", platform) },
		{
			id: "git-lfs",
			label: "git-lfs",
			required: false,
			ok: !!tools.gitLfs,
			detail: tools.gitLfs ? (tools.gitLfs.split(" (")[0] ?? tools.gitLfs) : "missing: repositories that use Git LFS get pointer files instead of their files",
			install: tools.gitLfs ? [] : installCommands("git-lfs", platform),
		},
		{
			id: "agent",
			label: "agent CLI",
			required: false,
			ok: tools.agents.length > 0,
			detail: tools.agents.length ? tools.agents.join(", ") : "none found (claude, codex, cursor-agent, grok, gemini): agents cannot run here until one is installed",
			install: tools.agents.length ? [] : installCommands("agent", platform),
		},
	];
}

/** One line per check, under the setup's step: `✓ git        git version 2.47.1`, `! git-lfs    missing: …`, `✗ …` for a required one. */
export function toolLines(checks: ToolCheck[]): string[] {
	const width = Math.max(...checks.map((c) => c.label.length)) + 2;
	return checks.map((c) => `${c.ok ? "✓" : c.required ? "✗" : "!"} ${c.label.padEnd(width)}${c.detail}`);
}

/**
 * The ACTION NEEDED block for what is still missing, or null when nothing is. Only a missing tool gets one: an agent
 * CLI that was found never asks to install one.
 */
export function missingToolsAction(checks: ToolCheck[], then: string): string | null {
	const missing = checks.filter((c) => !c.ok);
	if (!missing.length) return null;
	const lines: string[] = [];
	for (const check of missing) {
		lines.push(`${check.label}${check.required ? " (required)" : ""}: ${check.detail.replace(/^missing: /, "without it, ")}`);
		for (const choice of check.install) lines.push(`  ${choice.label}:`, `    ${choice.command}`);
		lines.push("");
	}
	lines.push(`Then: ${then}`);
	const title = missing.length === 1 && missing[0]!.id === "agent" ? "install an agent CLI" : `install ${missing.map((c) => (c.id === "agent" ? "an agent CLI" : c.label)).join(" and ")}`;
	return actionBlock(title, lines);
}
