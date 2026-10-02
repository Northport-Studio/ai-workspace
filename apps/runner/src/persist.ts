import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

/** How workspaces run on this machine: each in its own Docker container, or as plain processes on the machine itself. */
export const RunnerMode = z.enum(["docker", "direct"]);
export type RunnerMode = z.infer<typeof RunnerMode>;

const PersistedConfig = z.object({
	/** Absent until `enroll`: the mode is chosen first. */
	apiUrl: z.string().optional(),
	token: z.string().optional(),
	enrolledAt: z.string().optional(),
	/** Set by `setup` when it builds the GPU image, so `start` uses it without an environment variable. */
	boxImage: z.string().optional(),
	/** Chosen at install. `direct` was confirmed by a person who read that it is not containerized. */
	mode: RunnerMode.optional(),
});
export type PersistedConfig = z.infer<typeof PersistedConfig>;

export const configPath = (dataDir: string) => join(dataDir, "config.json");

export function loadPersistedConfig(dataDir: string): PersistedConfig | null {
	const file = configPath(dataDir);
	if (!existsSync(file)) return null;
	try {
		return PersistedConfig.parse(JSON.parse(readFileSync(file, "utf8")));
	} catch {
		return null;
	}
}

/** Write-then-rename so a crash never leaves a half-written file. Mode 0600: it holds the runner token. */
export function writeFileAtomic(file: string, contents: string, mode = 0o600): void {
	mkdirSync(dirname(file), { recursive: true });
	const tmp = `${file}.${process.pid}.tmp`;
	writeFileSync(tmp, contents, { mode });
	chmodSync(tmp, mode);
	renameSync(tmp, file);
}

export function savePersistedConfig(dataDir: string, config: PersistedConfig): void {
	writeFileAtomic(configPath(dataDir), `${JSON.stringify(config, null, 2)}\n`);
}

/** Changes some fields and keeps the rest. */
export function updatePersistedConfig(dataDir: string, patch: Partial<PersistedConfig>): PersistedConfig {
	const next = { ...(loadPersistedConfig(dataDir) ?? {}), ...patch };
	savePersistedConfig(dataDir, next);
	return next;
}
