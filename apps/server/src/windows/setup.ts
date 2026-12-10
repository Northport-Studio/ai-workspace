import { win32 } from "node:path";
import type { WindowsToolsMissing } from "./tools.ts";

/** What `yard runner up --mode direct` says on Windows before the person types `direct`. */
export const windowsDirectWarning = (account: string) => `
  Direct mode on Windows is NOT containerized.

  Agents, terminals and everything a repository runs become ordinary
  Windows programs running as YOUR account (${account}). They can:
    - read, change and delete your files, not only the workspace folder;
    - use your network, your devices and everything installed here;
    - open windows on your desktop, take screenshots of your screen and
      send it keystrokes and clicks;
    - reuse sign-ins they find on this PC (git, browsers, agent CLIs).
  Workspaces are not separated from each other, and there are no memory or
  CPU limits per workspace.

  Use it on a PC where you are the only person with workspaces, for work
  that needs Windows itself (a game, a desktop app). Docker mode gives every
  workspace its own container and is safer.
`;

/**
 * A block that stands out from the step lines around it: something the person has to do before going on (install a
 * tool, add a folder to `Path`). Plain ASCII, so PowerShell 5's console shows it as written.
 */
export function actionBlock(title: string, lines: string[]): string {
	const rule = "=".repeat(72);
	return ["", rule, `  ACTION NEEDED: ${title}`, rule, ...lines.map((line) => (line ? `  ${line}` : "")), rule, ""].join("\n");
}

/** What is missing for direct mode on Windows, each with how to install it, as one action block. */
export function missingToolsBlock(missing: WindowsToolsMissing[], upCommand: string): string {
	const lines: string[] = [];
	for (const item of missing) {
		lines.push(`${item.tool} (for ${item.why})`);
		for (const line of item.install) lines.push(`  ${line}`);
		lines.push("");
	}
	lines.push("Then open a NEW PowerShell window (so it sees the new programs) and run:");
	lines.push(`  ${upCommand}`);
	return actionBlock(`install ${missing.map((m) => m.tool).join(" and ")}`, lines);
}

/** The folder for workspaces offered at the first direct `up` on Windows: short, because of the 260-character path limit. */
export const defaultWindowsHomeRoot = (env: Record<string, string | undefined>) => win32.join(env.USERPROFILE ?? env.HOMEDRIVE ?? "C:\\", "yard");

/** Why a folder cannot hold workspaces, or null. */
export function homeRootProblem(dir: string, platform: NodeJS.Platform = process.platform): string | null {
	const absolute = platform === "win32" ? /^[A-Za-z]:[\\/]/.test(dir) || /^\\\\/.test(dir) : dir.startsWith("/");
	if (!absolute) return `"${dir}" is not an absolute path${platform === "win32" ? " (like D:\\yard)" : ""}`;
	// Worktrees add their own depth (home\workspace\<project>\<repo>\…): leave room under MAX_PATH.
	if (platform === "win32" && dir.length > 60) return `"${dir}" is long: workspaces add folders under it and Windows paths stop at 260 characters. Pick a shorter folder, like D:\\yard`;
	return null;
}
