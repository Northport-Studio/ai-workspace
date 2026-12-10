import type { PersistedConfig } from "../persist.ts";
import type { WindowsBoxContext } from "./exec.ts";
import { loadSharedFolders, loadWindowsAccounts, WorkspaceAccounts } from "./account.ts";
import { findWindowsTools, type WindowsTools, type WindowsToolsMissing, type WindowsToolsProbe } from "./tools.ts";

/** What a Windows direct-mode runner needs of its config to find its tools. */
export interface WindowsToolsConfig {
	dataDir: string;
	mode: "direct" | "docker";
	windowsTools: WindowsTools | null;
}

export interface WindowsToolsDeps {
	probe: WindowsToolsProbe;
	/** Saves the tools found into `config.json` (`updatePersistedConfig`). */
	save: (dataDir: string, patch: Partial<PersistedConfig>) => void;
	platform?: NodeJS.Platform;
}

/** Whether the saved tools are all still where they were found (Git for Windows moved or uninstalled since). */
const stillThere = (tools: WindowsTools, exists: (path: string) => boolean) => [tools.bash, tools.sh, tools.python, tools.tar].every((p) => exists(p));

/**
 * The Git Bash, Python and tar a direct-mode runner on Windows runs its commands with: the ones saved at setup while
 * they are still there, else found again (and saved, and set on `config`). `yard runner up` and every start call this,
 * so a runner started without them (a config from before, a failed setup step, a service) never falls back to running
 * a bare `sh` that PowerShell does not have. Not Windows, or not direct mode: nothing to find.
 */
export async function ensureWindowsTools(config: WindowsToolsConfig, deps: WindowsToolsDeps): Promise<{ tools: WindowsTools | null; missing: WindowsToolsMissing[] }> {
	if ((deps.platform ?? process.platform) !== "win32" || config.mode !== "direct") return { tools: config.windowsTools, missing: [] };
	if (config.windowsTools && stillThere(config.windowsTools, deps.probe.exists)) return { tools: config.windowsTools, missing: [] };
	const found = await findWindowsTools(deps.probe);
	if (found.tools) {
		deps.save(config.dataDir, { windowsTools: found.tools });
		config.windowsTools = found.tools;
	}
	return found;
}

/**
 * The Windows context of the process driver: set exactly when the runner runs in direct mode on Windows. Throws when
 * it would be needed but the tools are unknown, instead of handing the driver nothing and letting it run POSIX
 * commands (`sh -c …`) that a Windows PC cannot start.
 */
export function windowsDriverContext(
	config: WindowsToolsConfig,
	opts: { toolsDir: string; runner: string | null; host: Record<string, string | undefined>; platform?: NodeJS.Platform; dataDir?: string; live?: () => string[] | null },
): WindowsBoxContext | undefined {
	if ((opts.platform ?? process.platform) !== "win32" || config.mode !== "direct") return undefined;
	if (!config.windowsTools) throw new Error('direct mode on Windows needs Git for Windows, Python 3 and tar, and they were not found. Install them, then run "yard runner up" in a new PowerShell window.');
	// The hidden workspace accounts, when the owner set them up: started through the compiled runner (`yard __runas`).
	const pool = opts.dataDir ? loadWindowsAccounts(opts.dataDir) : null;
	if (pool && !opts.runner) throw new Error("the workspace accounts need the installed runner (yard.exe), not a checkout");
	const accounts = pool && opts.dataDir ? new WorkspaceAccounts(opts.dataDir, pool, opts.live) : null;
	return { tools: config.windowsTools, toolsDir: opts.toolsDir, runner: opts.runner, host: opts.host, accounts, shared: opts.dataDir ? loadSharedFolders(opts.dataDir) : [], dataDir: opts.dataDir };
}
