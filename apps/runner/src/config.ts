import { join, resolve } from "node:path";
import { z } from "zod";
import { loadPersistedConfig } from "./persist.ts";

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
	const dataDir = resolve(env.HORUS_DATA_DIR ?? "/var/lib/horus");
	const persisted = loadPersistedConfig(dataDir);
	const driver = Driver.parse(env.HORUS_RUNNER_DRIVER ?? "docker");
	const config: RunnerConfig = {
		dataDir,
		homeRoot: resolve(env.HORUS_HOME_ROOT ?? join(dataDir, "home")),
		driver,
		posixMode: PosixMode.parse(env.HORUS_POSIX_MODE ?? (driver === "process" ? "off" : "host")),
		boxImage: env.HORUS_BOX_IMAGE ?? "horus-box:latest",
		boxIdleMinutes: Number(env.HORUS_BOX_IDLE_MINUTES ?? 30),
		agentConcurrency: Number(env.HORUS_AGENT_CONCURRENCY ?? 4),
		apiUrl: env.HORUS_API_URL ?? persisted?.apiUrl ?? null,
		token: env.HORUS_RUNNER_TOKEN ?? persisted?.token ?? null,
		unsafeNoIsolation: flag(env.HORUS_UNSAFE_NO_ISOLATION),
		enableFakeAgent: flag(env.HORUS_ENABLE_FAKE_AGENT),
		shareHostDisplay: flag(env.HORUS_SHARE_HOST_DISPLAY),
		trashHours: Number(env.HORUS_TRASH_HOURS ?? 24),
		archiveDays: Number(env.HORUS_ARCHIVE_DAYS ?? 30),
	};
	if (config.driver === "process" && !config.unsafeNoIsolation) {
		throw new Error(
			"HORUS_RUNNER_DRIVER=process runs agents and code with no isolation. It is for tests only; set HORUS_UNSAFE_NO_ISOLATION=1 to allow it.",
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
