/**
 * Reveal (since 0.74.0): shows a project file in this computer's file manager (Finder, Explorer, the Linux file
 * manager). Only a desktop runner does it, since a server has no one at its screen; the path goes through the jail,
 * and the program gets its arguments as argv, never through a shell.
 */
import { dirname } from "node:path";
import { assertUnderRoot } from "../fs/jail.ts";
import { RpcError } from "../rpc.ts";

/** The program that shows `abs` selected in the file manager. Linux has no common "select" flag, so it opens the folder. */
export function revealArgv(abs: string, platform: NodeJS.Platform = process.platform): string[] {
	if (platform === "darwin") return ["open", "-R", abs];
	if (platform === "win32") return ["explorer.exe", `/select,${abs}`];
	return ["xdg-open", dirname(abs)];
}

export interface RevealDeps {
	desktop: boolean;
	exec: (argv: string[]) => Promise<{ code: number }>;
	platform?: NodeJS.Platform;
}

export async function revealFile(home: string, path: string, deps: RevealDeps): Promise<{ shown: true }> {
	if (!deps.desktop) throw new RpcError("not_desktop", "this machine is not running the desktop app, so it has no screen to show the file on");
	const abs = assertUnderRoot(home, path);
	const res = await deps.exec(revealArgv(abs, deps.platform));
	// Explorer exits 1 even when it opened the window, so only a missing program counts as a failure there.
	if (res.code !== 0 && !(deps.platform ?? process.platform).startsWith("win")) throw new RpcError("reveal_failed", "the file manager did not open");
	return { shown: true };
}
