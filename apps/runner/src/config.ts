import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import { loadPersistedConfig } from "./persist.ts";

/** Root on a Unix host: real accounts and /var/lib are available. */
export const isRoot = () => process.platform !== "win32" && process.getuid?.() === 0;

/** `/var/lib/yard` as root on Linux, `~/.yard` for a person's own machine (macOS, Windows, unprivileged Linux). */
export function defaultDataDir(): string {
	return process.platform === "linux" && isRoot() ? "/var/lib/yard" : join(homedir(), ".yard");
}

/**
 * `host` needs root and a Linux userland (useradd). Everywhere else the
 * workspace files stay owned by the account running the runner and boxes
 * run as that uid: fine for a machine with one person on it, which is what
 * a desktop runner is.
 */
export function defaultPosixMode(driver: z.infer<typeof Driver>): z.infer<typeof PosixMode> {
	if (driver === "process") return "off";
	return process.platform === "linux" && isRoot() ? "host" : "off";
}

export const Driver = z.enum(["docker", "process"]);
export const PosixMode = z.enum(["host", "numeric", "off"]);

export interface RunnerConfig {
	/** Root for everything the runner owns. */
	dataDir: string;
	/** Workspace homes live here, one directory per workspace POSIX user. */
	homeRoot: string;
	driver: z.infer<typeof Driver>;
	posixMode: z.infer<typeof PosixMode>;
	boxImage: string;
	boxIdleMinutes: number;
	agentConcurrency: number;
	apiUrl: string | null;
	token: string | null;
	/** Lets the process driver start. It runs commands with no isolation. */
	unsafeNoIsolation: boolean;
	enableFakeAgent: boolean;
	/** Hours a deleted container's directory stays in trash, and days an archived workspace's local copy is kept. 0 = never removed. */
	trashHours: number;
	archiveDays: number;
	/** Desktop runners only: boxes use the machine's own X display instead of a virtual one. Weakens isolation. */
	shareHostDisplay: boolean;
}

const flag = (v: string | undefined) => v === "1" || v?.toLowerCase() === "true";

/** Environment first, then the config persisted by `enroll`. */
export function loadConfig(env: Record<string, string | undefined> = process.env): RunnerConfig {
	const dataDir = resolve(env.RUNNER_DATA_DIR ?? defaultDataDir());
	const persisted = loadPersistedConfig(dataDir);
	const driver = Driver.parse(env.RUNNER_DRIVER ?? "docker");
	const config: RunnerConfig = {
		dataDir,
		homeRoot: resolve(env.RUNNER_HOME_ROOT ?? join(dataDir, "home")),
		driver,
		posixMode: PosixMode.parse(env.RUNNER_POSIX_MODE ?? defaultPosixMode(driver)),
		boxImage: env.RUNNER_BOX_IMAGE ?? persisted?.boxImage ?? "yard-box:latest",
		boxIdleMinutes: Number(env.RUNNER_BOX_IDLE_MINUTES ?? 30),
		agentConcurrency: Number(env.RUNNER_AGENT_CONCURRENCY ?? 4),
		apiUrl: env.RUNNER_API_URL ?? persisted?.apiUrl ?? null,
		token: env.RUNNER_TOKEN ?? persisted?.token ?? null,
		unsafeNoIsolation: flag(env.RUNNER_UNSAFE_NO_ISOLATION),
		enableFakeAgent: flag(env.RUNNER_ENABLE_FAKE_AGENT),
		shareHostDisplay: flag(env.RUNNER_SHARE_HOST_DISPLAY),
		trashHours: Number(env.RUNNER_TRASH_HOURS ?? 24),
		archiveDays: Number(env.RUNNER_ARCHIVE_DAYS ?? 30),
	};
	if (config.driver === "process" && !config.unsafeNoIsolation) {
		throw new Error(
			"RUNNER_DRIVER=process runs agents and code with no isolation. It is for tests only; set RUNNER_UNSAFE_NO_ISOLATION=1 to allow it.",
		);
	}
	return config;
}

/** Layout under `dataDir`. */
export const paths = (config: Pick<RunnerConfig, "dataDir">) => ({
	state: join(config.dataDir, "state"),
	run: join(config.dataDir, "run"),
	archive: join(config.dataDir, "archive"),
	trash: join(config.dataDir, "trash"),
});
