import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join, win32 } from "node:path";
import { toMsysPath } from "./tools.ts";

/**
 * The commands a box's image puts on `PATH` (`/opt/yard/bin`: `yard`, `yard-canvas`, `yard-shot`, `yard-display`,
 * `yard-acp`), for a direct-mode runner: launchers in `<toolsDir>/bin`, which the process driver puts first on every
 * box command's `PATH`.
 *
 * The TypeScript tools run with Bun. A compiled runner is Bun itself: with `BUN_BE_BUN=1` its executable acts as the
 * `bun` command, so the machine needs no Bun install. From a checkout (`runner` null) the `bun` on `PATH` runs them.
 *
 * On Windows each command gets a `.cmd` (found by PowerShell, cmd and programs through `PATHEXT`) and an extension-less
 * `sh` script (found by Git Bash, which does not read `PATHEXT`).
 */
export const LAUNCHED_TOOLS = ["yard", "yard-canvas", "yard-shot", "yard-acp"] as const;

/** `<toolsDir>/bin`, joined the way the folder is written (a Windows path is joined with `\` on any host). */
export const launcherDir = (toolsDir: string) => (/^[A-Za-z]:[\\/]|^\\\\/.test(toolsDir) ? win32.join(toolsDir, "bin") : join(toolsDir, "bin"));

export interface LauncherOptions {
	platform: NodeJS.Platform;
	/** The compiled runner's executable, or null to use `bun` from `PATH`. */
	runner: string | null;
	/** Windows: Git's `sh.exe`, which runs `yard-display` and the `.sh` helpers. */
	sh?: string;
}

/** `bun <script>` as argv, for the runner's own calls: the compiled runner acting as Bun when there is no `bun`. */
export function bunArgv(runner: string | null): { argv: string[]; env: Record<string, string> } {
	return runner ? { argv: [runner], env: { BUN_BE_BUN: "1" } } : { argv: ["bun"], env: {} };
}

export function launcherFiles(toolsDir: string, options: LauncherOptions): Record<string, { text: string; mode: number }> {
	const files: Record<string, { text: string; mode: number }> = {};
	const windows = options.platform === "win32";
	const p = windows ? win32 : { join };
	const shPath = (path: string) => (windows ? toMsysPath(path) : path);
	const q = (path: string) => `'${path.replace(/'/g, `'\\''`)}'`;
	for (const tool of LAUNCHED_TOOLS) {
		const script = p.join(toolsDir, `${tool}.ts`);
		const bun = options.runner ? `BUN_BE_BUN=1 exec ${q(shPath(options.runner))}` : "exec bun";
		files[tool] = { text: `#!/bin/sh\n${bun} ${q(shPath(script))} "$@"\n`, mode: 0o755 };
		if (windows) {
			const run = options.runner ? `set "BUN_BE_BUN=1"\r\n"${options.runner}"` : "bun";
			files[`${tool}.cmd`] = { text: `@echo off\r\nsetlocal\r\n${run} "${script}" %*\r\nexit /b %ERRORLEVEL%\r\n`, mode: 0o644 };
		}
	}
	if (windows) {
		// No virtual display: windows open on the PC's own desktop. Nothing on stdout, so `DISPLAY=$(yard-display)` is harmless.
		const note = "yard-display: this is a Windows runner; programs open their windows on the PC's own desktop. Look at them with: yard-shot screen [--window <title>]";
		files["yard-display"] = { text: `#!/bin/sh\necho "${note}" >&2\nexit 0\n`, mode: 0o755 };
		files["yard-display.cmd"] = { text: `@echo off\r\necho ${note} 1>&2\r\nexit /b 0\r\n`, mode: 0o644 };
		// git's GIT_ASKPASS: a program Windows can start, which runs `askpass.sh` with Git Bash's sh.
		if (options.sh) files["askpass.cmd"] = { text: `@echo off\r\n"${options.sh}" "${toMsysPath(win32.join(toolsDir, "askpass.sh"))}" %*\r\n`, mode: 0o644 };
	} else files["yard-display"] = { text: `#!/bin/sh\nexec sh ${q(join(toolsDir, "yard-display.sh"))} "$@"\n`, mode: 0o755 };
	return files;
}

/** Writes the launchers into `<toolsDir>/bin`. Returns that directory. */
export function writeToolLaunchers(toolsDir: string, options: LauncherOptions): string {
	const dir = launcherDir(toolsDir);
	mkdirSync(dir, { recursive: true });
	for (const [name, file] of Object.entries(launcherFiles(toolsDir, options))) {
		writeFileSync(join(dir, name), file.text);
		chmodSync(join(dir, name), file.mode);
	}
	if (options.platform !== "win32") chmodSync(dir, 0o755);
	return dir;
}
