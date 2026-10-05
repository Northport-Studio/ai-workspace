import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import { existsSync, readdirSync, statSync } from "node:fs";
import { loadPersistedConfig, RunnerMode, tokenHash } from "./persist.ts";

/** Root on a Unix host: real accounts and /var/lib are available. */
export const isRoot = () => process.platform !== "win32" && process.getuid?.() === 0;

/** `/var/lib/yard` as root on Linux, `~/.yard` for a person's own machine (macOS, Windows, unprivileged Linux). */
export function defaultDataDir(): string {
	return process.platform === "linux" && isRoot() ? "/var/lib/yard" : join(homedir(), ".yard");
}

/** A data directory a runner has used: it holds the saved settings or the owner record. */
export const isYardDataDir = (dir: string) => existsSync(join(dir, "config.json")) || existsSync(join(dir, "state", "owner.json"));

/** Entries a fresh filesystem or volume comes with; a directory holding only these counts as empty. */
const IGNORABLE = new Set(["lost+found", ".DS_Store"]);

/**
 * `--data-dir <path>`: the absolute path a runner may use, or why not. It must not exist yet, be empty, or already be
 * a Yard data directory; a folder with other things in it is refused, so a typo never mixes a runner into it.
 */
export function validateDataDir(input: string, cwd = process.cwd()): { dir: string } | { error: string } {
	if (!input.trim()) return { error: "--data-dir needs a path" };
	const expanded = input.startsWith("~/") ? join(homedir(), input.slice(2)) : input;
	const dir = resolve(cwd, expanded);
	if (!isAbsolute(dir)) return { error: `--data-dir must be an absolute path (got ${input})` };
	if (!existsSync(dir)) return { dir };
	let entries: string[];
	try {
		if (!statSync(dir).isDirectory()) return { error: `${dir} is a file, not a directory` };
		entries = readdirSync(dir);
	} catch (err) {
		return { error: `cannot read ${dir}: ${err instanceof Error ? err.message : err}` };
	}
	if (entries.every((e) => IGNORABLE.has(e)) || isYardDataDir(dir)) return { dir };
	return {
		error: `${dir} already has other files in it (${entries.slice(0, 3).join(", ")}${entries.length > 3 ? ", …" : ""}) and is not a Yard data directory. Choose a new or empty directory, e.g. ${join(dir, "yard")}`,
	};
}

/** `setpriv` (util-linux) is how a directly-run command becomes the workspace's own user. */
export const hasSetpriv = () => ["/usr/bin/setpriv", "/bin/setpriv", "/usr/sbin/setpriv", "/sbin/setpriv"].some((p) => existsSync(p));

/**
 * `host` needs root and a Linux userland (useradd). Everywhere else the
 * workspace files stay owned by the account running the runner and boxes
 * run as that uid: fine for a machine with one person on it, which is what
 * a desktop runner is.
 *
 * Without containers (`direct`), separate accounts are the only thing
 * between two workspaces, so they are used wherever they can be: as root on
 * Linux with `setpriv`. Tests use the process driver without `direct` and
 * stay with the current user.
 */
export function defaultPosixMode(driver: z.infer<typeof Driver>, direct = false): z.infer<typeof PosixMode> {
	const canHost = process.platform === "linux" && isRoot();
	if (driver === "process") return direct && canHost && hasSetpriv() ? "host" : "off";
	return canHost ? "host" : "off";
}

export const Driver = z.enum(["docker", "process"]);
export const PosixMode = z.enum(["host", "numeric", "off"]);

export interface RunnerConfig {
	/** Root for everything the runner owns. */
	dataDir: string;
	/** Workspace homes live here, one directory per workspace POSIX user. */
	homeRoot: string;
	driver: z.infer<typeof Driver>;
	/** `direct`: no containers, chosen (and confirmed) at install. The driver is then `process`. */
	mode: RunnerMode;
	posixMode: z.infer<typeof PosixMode>;
	boxImage: string;
	boxIdleMinutes: number;
	agentConcurrency: number;
	/** Pause between two agent turns starting, and after load came back down (`agent/turn.ts`). */
	agentSettleMs: number;
	agentLoadSettleMs: number;
	/** Whether the load monitor reads the machine (`load.ts`). Off in tests and the demo, so the host's own load never holds their turns. */
	loadGate: boolean;
	apiUrl: string | null;
	token: string | null;
	/** The token came from RUNNER_TOKEN (a container), not from the saved config. */
	tokenFromEnv?: boolean;
	/** Lets the process driver start. It runs commands with no isolation. */
	unsafeNoIsolation: boolean;
	enableFakeAgent: boolean;
	/** Hours a deleted container's directory stays in trash, and days an archived workspace's local copy is kept. 0 = never removed. */
	trashHours: number;
	archiveDays: number;
	/** Desktop runners only: boxes use the machine's own X display instead of a virtual one. Weakens isolation. */
	shareHostDisplay: boolean;
	/** macOS: hold a power assertion so the machine does not idle-sleep while the runner is serving. */
	keepAwake: boolean;
	/** Install a newer runner build by itself when the API offers one and nothing is running. */
	autoUpdate: boolean;
	/** Direct runner domain: `host:port` to serve browsers on, and TLS files (or a proxy in front). Null: off. */
	directListen: string | null;
	directCert: string | null;
	directKey: string | null;
	/** Cores and MB of memory kept free for the host's own services, out of every box's reach. Null: the default share of the machine; 0: none kept. */
	hostReserveCpus: number | null;
	hostReserveMemoryMb: number | null;
	/** Install `yard.slice` on the host (through a helper container when the runner itself runs in one). Off: the unit is logged for a person to install. */
	manageHostSlice: boolean;
}

const flag = (v: string | undefined) => v === "1" || v?.toLowerCase() === "true";

/** A reserve setting: unset or empty is the default, otherwise a number of at least 0. */
function reserve(v: string | undefined, name: string): number | null {
	if (v === undefined || v.trim() === "") return null;
	const n = Number(v);
	if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a number of 0 or more, not "${v}"`);
	return n;
}

/** Environment first, then the config persisted by `enroll`. */
export function loadConfig(env: Record<string, string | undefined> = process.env): RunnerConfig {
	const dataDir = resolve(env.RUNNER_DATA_DIR ?? defaultDataDir());
	const persisted = loadPersistedConfig(dataDir);
	// RUNNER_MODE (or the choice saved at install) picks the driver; RUNNER_DRIVER is the low-level switch tests use.
	const mode = RunnerMode.parse(env.RUNNER_MODE ?? persisted?.mode ?? "docker");
	const direct = mode === "direct" && env.RUNNER_DRIVER === undefined;
	const driver = Driver.parse(env.RUNNER_DRIVER ?? (direct ? "process" : "docker"));
	const config: RunnerConfig = {
		dataDir,
		homeRoot: resolve(env.RUNNER_HOME_ROOT ?? join(dataDir, "home")),
		driver,
		mode: direct ? "direct" : "docker",
		posixMode: PosixMode.parse(env.RUNNER_POSIX_MODE ?? defaultPosixMode(driver, direct)),
		boxImage: env.RUNNER_BOX_IMAGE ?? persisted?.boxImage ?? "yard-box:latest",
		boxIdleMinutes: Number(env.RUNNER_BOX_IDLE_MINUTES ?? 30),
		agentConcurrency: Number(env.RUNNER_AGENT_CONCURRENCY ?? 4),
		agentSettleMs: Number(env.RUNNER_AGENT_SETTLE_MS ?? 1000),
		agentLoadSettleMs: Number(env.RUNNER_AGENT_LOAD_SETTLE_MS ?? 5000),
		loadGate: env.RUNNER_LOAD_GATE !== "0",
		apiUrl: env.RUNNER_API_URL?.replace(/\/$/, "") ?? persisted?.apiUrl ?? null,
		token: resolveToken(env.RUNNER_TOKEN, persisted),
		tokenFromEnv: !!env.RUNNER_TOKEN,
		// Direct mode is the same driver, switched on by a person who was told what it means.
		unsafeNoIsolation: flag(env.RUNNER_UNSAFE_NO_ISOLATION) || direct,
		enableFakeAgent: flag(env.RUNNER_ENABLE_FAKE_AGENT),
		shareHostDisplay: flag(env.RUNNER_SHARE_HOST_DISPLAY),
		trashHours: Number(env.RUNNER_TRASH_HOURS ?? 24),
		archiveDays: Number(env.RUNNER_ARCHIVE_DAYS ?? 30),
		keepAwake: env.RUNNER_KEEP_AWAKE === undefined ? true : flag(env.RUNNER_KEEP_AWAKE),
		autoUpdate: flag(env.RUNNER_AUTO_UPDATE),
		directListen: env.RUNNER_DIRECT_LISTEN ?? persisted?.direct?.listen ?? null,
		directCert: env.RUNNER_DIRECT_CERT ?? persisted?.direct?.cert ?? null,
		directKey: env.RUNNER_DIRECT_KEY ?? persisted?.direct?.key ?? null,
		hostReserveCpus: reserve(env.RUNNER_HOST_RESERVE_CPUS, "RUNNER_HOST_RESERVE_CPUS"),
		hostReserveMemoryMb: reserve(env.RUNNER_HOST_RESERVE_MEMORY_MB, "RUNNER_HOST_RESERVE_MEMORY_MB"),
		manageHostSlice: env.RUNNER_MANAGE_HOST_SLICE === undefined ? true : flag(env.RUNNER_MANAGE_HOST_SLICE),
	};
	if (config.driver === "process" && !config.unsafeNoIsolation) {
		throw new Error(
			"RUNNER_DRIVER=process runs agents and code with no isolation. It is for tests only; set RUNNER_UNSAFE_NO_ISOLATION=1 to allow it (to run without containers on purpose, install with `yard-runner up --mode direct`).",
		);
	}
	return config;
}

/** The environment's token, unless the runner has since been given a new one for it over the link. */
function resolveToken(fromEnv: string | undefined, persisted: ReturnType<typeof loadPersistedConfig>): string | null {
	if (!fromEnv) return persisted?.token ?? null;
	if (persisted?.token && persisted.replacedTokens?.includes(tokenHash(fromEnv))) return persisted.token;
	return fromEnv;
}

/** Where a direct-mode runner keeps the helper scripts boxes otherwise get from their image. */
export const directToolsDir = (dataDir: string) => join(dataDir, "tools");

/** Layout under `dataDir`. */
export const paths = (config: Pick<RunnerConfig, "dataDir">) => ({
	state: join(config.dataDir, "state"),
	run: join(config.dataDir, "run"),
	archive: join(config.dataDir, "archive"),
	trash: join(config.dataDir, "trash"),
});
