import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { ControlLevel, RequestedBy } from "@yard/shared/protocol";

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
	/** Folder that holds the workspace homes (`yard runner up --home-root`, `yard runner config set home-root`). RUNNER_HOME_ROOT wins. */
	homeRoot: z.string().optional(),
	/** `yard runner config set debug git`: what the runner logs in more detail (`setDebug`); YARD_DEBUG wins. */
	debug: z.string().max(100).optional(),
	/** `yard runner config set gpu <name>|off`: the GPU reported instead of what is detected (a name: direct mode only); RUNNER_GPU wins. */
	gpu: z.string().max(200).optional(),
	/** `yard runner config set display on|off`: a desktop session reported instead of what is detected; RUNNER_DISPLAY wins. */
	display: z.enum(["on", "off"]).optional(),
	/** Windows direct mode: where setup found Git Bash, its Unix tools, Python 3 and tar (`apps/runner/src/windows/tools.ts`). */
	windowsTools: z.object({ bash: z.string(), sh: z.string(), coreutils: z.string(), python: z.string(), tar: z.string() }).optional(),
	/** The setup's answer to "run as a background service", so `yard runner up` run again does not ask it again. */
	service: z.boolean().optional(),
	/**
	 * sha256 of tokens this runner was given a replacement for over the link. A runner configured with RUNNER_TOKEN
	 * (a compose file) still has the old token in its environment after a rotation: when that token is one of these,
	 * the saved `token` is the one to use. Hashes only, never the tokens.
	 */
	replacedTokens: z.array(z.string()).optional(),
	/** Further orgs served by this process (`yard runner add-org`); the top-level token is the first org. */
	orgs: z
		.array(
			z.object({
				id: z.string(),
				token: z.string(),
				replacedTokens: z.array(z.string()).optional(),
				quota: z
					.object({ boxes: z.number().int().optional(), apps: z.number().int().optional(), cpu: z.number().optional(), memoryMb: z.number().optional() })
					.optional(),
				/**
				 * Its session was refused for good (a deleted runner, a data directory another runner claimed). Not opened again
				 * until the token changes (`token` is its hash) or the directory's owner does (`owner`, the runner id then).
				 */
				failed: z.object({ reason: z.string(), at: z.string(), token: z.string(), owner: z.string().nullable() }).optional(),
			}),
		)
		.optional(),
	/**
	 * Set up by the desktop app: it updates itself without asking, installing only signed builds and putting the
	 * previous one back when a new one does not come online (`desktop-update.ts`).
	 */
	desktop: z.boolean().optional(),
	/**
	 * Desktop runners: false when the person turned automatic updates off (the desktop app's Help & logs, or `yard runner
	 * config set auto-update off`). Absent: on. The runner reads it at every check, so a change needs no restart.
	 */
	autoUpdate: z.boolean().optional(),
	/** Explicit consent to contact the official update service while using This computer. */
	localOnlineUpdates: z.boolean().optional(),
	/**
	 * Local control (docs/runner.md → Trust model): set on this machine only, by the desktop app or `yard runner config
	 * set control`. Absent: `org`, everything the API sends runs, as before local control.
	 */
	control: z
		.object({
			level: ControlLevel,
			paused: z.boolean().default(false),
			approvedWorkspaces: z.array(z.string()).default([]),
			blockedWorkspaces: z.array(z.string()).default([]),
			owner: RequestedBy.optional(),
		})
		.optional(),
	/** Direct runner domain: where this runner listens for browsers (`yard runner direct set`). */
	direct: z.object({ listen: z.string(), cert: z.string().optional(), key: z.string().optional() }).optional(),
	/**
	 * Hosting's machine-local parts (`yard runner hosting set`); everything else comes from the API. They never leave
	 * this machine: the listen address, certificate files, the ACME email, the DNS provider's token file.
	 */
	hosting: z
		.object({
			listen: z.string().optional(),
			cert: z.string().optional(),
			key: z.string().optional(),
			acmeEmail: z.string().optional(),
			dnsTokenFile: z.string().optional(),
			webUrl: z.string().optional(),
			tunnelPort: z.number().int().optional(),
		})
		.optional(),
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
	// Only when missing: Bun on Windows throws EEXIST for a recursive mkdir of a folder that exists, such as "." for a bare file name.
	const dir = dirname(file);
	if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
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

export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Saves a rotated token. The token it replaces is remembered by hash, so an environment that still sets the old one
 * resolves to the new one (see `loadConfig`).
 */
export function saveRotatedToken(dataDir: string, previous: string | null, token: string): void {
	const saved = loadPersistedConfig(dataDir);
	const replaced = [...(saved?.replacedTokens ?? []), ...(previous ? [tokenHash(previous)] : [])].slice(-20);
	updatePersistedConfig(dataDir, { token, replacedTokens: [...new Set(replaced)] });
}

/**
 * The token to use for `token` given again: a token this data directory replaced (the setup token it was installed
 * with, or one rotated since) stands for the runner token saved in its place, so running the install command again
 * updates the runner that is there instead of failing on a token that stopped working.
 */
export function currentToken(dataDir: string, token: string): string {
	const saved = loadPersistedConfig(dataDir);
	return saved?.token && saved.replacedTokens?.includes(tokenHash(token)) ? saved.token : token;
}
