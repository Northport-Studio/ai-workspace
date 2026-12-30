import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import { existsSync, readdirSync, statSync } from "node:fs";
import { inContainer } from "./data-dir-mount.ts";
import { checkRunnerEnv } from "./env.ts";
import { migrateOldHostingConfig } from "./hosting/migrate.ts";
import { layoutRoot, PRIMARY_ORG } from "./layout.ts";
import { type NetworkPool, parseNetworkPool } from "./net-pool.ts";
import { type DeclaredCapabilities, declaredCapabilities } from "./declared.ts";
import { loadPersistedConfig, RunnerMode, tokenHash } from "./persist.ts";

/**
 * The Yard this machine talks to, from the environment: `YARD_SERVER`. Null when it is not set.
 *
 * `RUNNER_API_URL`, its older name, is still read after it for one more release: runner-compose.yml before version 5
 * (and its .env) set it, and those containers install the newest runner each time they start, so dropping it now would
 * point them at the official Yard. Version 5 sets YARD_SERVER (falling back to RUNNER_API_URL inside the file); drop
 * the name once the Runners page has asked those deployments to take the new file (docs/roadmap.md).
 */
export function serverFromEnv(env: Record<string, string | undefined> = process.env): string | null {
	const set = [env.YARD_SERVER, env.RUNNER_API_URL].find((v) => v?.trim());
	return set ? normalizeServer(set) : null;
}

/** A server address as a person types it: a bare host gets https://, the trailing slash goes, and the official web address (useyard.app) means its API. */
export function normalizeServer(url: string): string {
	let out = url.trim().replace(/\/+$/, "");
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(out)) out = `https://${out}`;
	return /^https:\/\/(www\.)?useyard\.app$/i.test(out) ? "https://api.useyard.app" : out;
}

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

/** `yard`, `yard-runner`, `yard.exe`, and an update's `yard.old` or staged `.yard-<version>.new`. */
const YARD_EXECUTABLE = /^\.?yard(-runner)?([-.][\w.-]*)?$/;

/**
 * The install script's own folder: `~/.yard/bin` holds the `yard` executable when `~/.yard` is the default data
 * directory, so a `bin` with nothing but yard's executables in it does not make the directory someone else's.
 */
function isYardBin(dir: string): boolean {
	try {
		return statSync(dir).isDirectory() && readdirSync(dir).every((e) => IGNORABLE.has(e) || YARD_EXECUTABLE.test(e));
	} catch {
		return false;
	}
}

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
	if (entries.every((e) => IGNORABLE.has(e) || (e === "bin" && isYardBin(join(dir, e)))) || isYardDataDir(dir)) return { dir };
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
	/**
	 * The org this session serves and its own directory (`orgs/<id>`): state, run files, archive, trash, homes and the
	 * vault key live there. Left out: one org, everything under `dataDir`.
	 */
	orgId?: string;
	orgDir?: string;
	/** A session after the first: its hosting state is under `orgDir` and its proxy is the first org's (shared). */
	secondary?: boolean;
	/** Per-org limits for this process's org; a field left out is unlimited. */
	quota: { boxes?: number; apps?: number; cpu?: number; memoryMb?: number };
	/** Where the runner's Docker networks get their subnets (`RUNNER_NETWORK_POOL`, `RUNNER_NETWORK_PREFIX`); default 10.213.0.0/16 in /24s. */
	networkPool?: NetworkPool;
	/** Workspace homes live here, one directory per workspace POSIX user. */
	homeRoot: string;
	/** Windows direct mode: Git Bash, its Unix tools, Python and tar, found at setup. Null elsewhere. */
	windowsTools: import("./windows/tools.ts").WindowsTools | null;
	/** GPU and display as the owner set them (`yard runner config set gpu|display`, RUNNER_GPU, RUNNER_DISPLAY); `auto` detects. */
	declared: DeclaredCapabilities;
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
	/** How often run directories are looked at for memory-kill records, and busy boxes' cgroups read (`box/oom.ts`). */
	oomPollMs?: number;
	/** How often the processes finished turns left are looked at, and how long one being stopped gets before SIGKILL (`agent/background.ts`). */
	backgroundPollMs: number;
	backgroundStopGraceMs: number;
	/** Whether the load monitor reads the machine (`load.ts`). Off in tests and the demo, so the host's own load never holds their turns. */
	loadGate: boolean;
	apiUrl: string | null;
	token: string | null;
	/** The token came from RUNNER_TOKEN (a container), not from the saved config. */
	tokenFromEnv?: boolean;
	/** Lets the process driver start. It runs commands with no isolation. */
	unsafeNoIsolation: boolean;
	enableFakeAgent: boolean;
	/**
	 * New project homes are made on layout v2 (`.yard/layout.json`, runtime state under `.yard/runtime/`, the canvas as
	 * a `.ycanvas` bundle) instead of v1, which `layout.migrate` moves later. `RUNNER_LAYOUT_V2_NEW_HOMES=1`; off until
	 * the migration has run on every home of the org (the plan's cut-over).
	 */
	layoutV2NewHomes?: boolean;
	/** Hours a deleted container's directory stays in trash, and days an archived workspace's local copy is kept. 0 = never removed. */
	trashHours: number;
	archiveDays: number;
	/** Pinged after each housekeeping run (`<url>/fail` when it threw), for a cron monitor. Null = no ping. */
	housekeepingPingUrl: string | null;
	/** Desktop runners only: boxes use the machine's own X display instead of a virtual one. Weakens isolation. */
	shareHostDisplay: boolean;
	/** macOS: hold a power assertion so the machine does not idle-sleep while the runner is serving. */
	keepAwake: boolean;
	/** Install a newer runner build by itself when the API offers one and nothing is running. */
	autoUpdate: boolean;
	/** Set up by the desktop app: automatic, signed-only updates with a rollback guard (`desktop-update.ts`). */
	desktop?: boolean;
	/** The version of `runner-compose.yml` this runner was deployed from (`composeFileVersion`); null when it was not. */
	composeFile?: number | null;
	/** Direct runner domain: `host:port` to serve browsers on, and TLS files (or a proxy in front). Null: off. */
	directListen: string | null;
	directCert: string | null;
	directKey: string | null;
	/** Hosting's machine-local settings (docs/hosting.md); the rest comes from the API in `hosting.configure`. */
	hosting: HostingLocal;
	/** Drop traffic from box networks to the cloud metadata address (`box/metadata-block.ts`). On unless `RUNNER_BLOCK_METADATA=0`. */
	blockMetadata?: boolean;
}

export interface HostingLocal {
	/** Where the proxy listens: `0.0.0.0:443` by default (and `:80` too for http-01). */
	listen: string;
	/** Where `listen` came from; only the default gives way to the address set in Yard. Left out: the machine's. */
	listenFrom?: "env" | "machine" | "default";
	/** `manual` TLS: certificate and key files. */
	cert: string | null;
	key: string | null;
	/** ACME (http-01, dns-01): the account email. */
	acmeEmail: string | null;
	/** dns-01 with Cloudflare: a file (0600) holding the API token. */
	dnsTokenFile: string | null;
	/** Where visitors of `team` apps sign in, when not what the API says. */
	webUrl: string | null;
	/** The tunnel's local entrypoint on 127.0.0.1. */
	tunnelPort: number;
	/** What one hosted app container may use (`RUNNER_APP_MEMORY`, `RUNNER_APP_CPUS`, `RUNNER_APP_PIDS`); defaults when unset. */
	appLimits?: { memory: string; cpus: string; pids: number };
}

/** RUNNER_QUOTA_BOXES / _APPS / _CPU (cores) / _MEMORY_MB; unset or not a positive number means unlimited. */
function quotaFromEnv(env: Record<string, string | undefined>): RunnerConfig["quota"] {
	const n = (v: string | undefined) => (v !== undefined && Number(v) > 0 ? Number(v) : undefined);
	const q: RunnerConfig["quota"] = {};
	const boxes = n(env.RUNNER_QUOTA_BOXES), apps = n(env.RUNNER_QUOTA_APPS), cpu = n(env.RUNNER_QUOTA_CPU), memoryMb = n(env.RUNNER_QUOTA_MEMORY_MB);
	if (boxes !== undefined) q.boxes = boxes;
	if (apps !== undefined) q.apps = apps;
	if (cpu !== undefined) q.cpu = cpu;
	if (memoryMb !== undefined) q.memoryMb = memoryMb;
	return q;
}

const flag = (v: string | undefined) => v === "1" || v?.toLowerCase() === "true";

/** Environment first, then the config persisted by `enroll`. */
export function loadConfig(env: Record<string, string | undefined> = process.env): RunnerConfig {
	checkRunnerEnv(env);
	const dataDir = resolve(env.RUNNER_DATA_DIR ?? defaultDataDir());
	// A hoster's settings from before hosting was part of the runner move in first (once).
	migrateOldHostingConfig(dataDir);
	const persisted = loadPersistedConfig(dataDir);
	// RUNNER_MODE (or the choice saved at install) picks the driver; RUNNER_DRIVER is the low-level switch tests use.
	const mode = RunnerMode.parse(env.RUNNER_MODE ?? persisted?.mode ?? "docker");
	const direct = mode === "direct" && env.RUNNER_DRIVER === undefined;
	const driver = Driver.parse(env.RUNNER_DRIVER ?? (direct ? "process" : "docker"));
	// Migrated to the per-org layout (`orgs/default`): the first org's state, homes and vault key live there.
	const orgDir = layoutRoot(dataDir);
	const config: RunnerConfig = {
		dataDir,
		...(orgDir !== dataDir ? { orgId: PRIMARY_ORG, orgDir } : {}),
		quota: quotaFromEnv(env),
		networkPool: parseNetworkPool(env.RUNNER_NETWORK_POOL, env.RUNNER_NETWORK_PREFIX),
		homeRoot: resolve(env.RUNNER_HOME_ROOT ?? persisted?.homeRoot ?? join(orgDir, "home")),
		windowsTools: persisted?.windowsTools ?? null,
		declared: declaredCapabilities(env, persisted),
		driver,
		mode: direct ? "direct" : "docker",
		posixMode: PosixMode.parse(env.RUNNER_POSIX_MODE ?? defaultPosixMode(driver, direct)),
		boxImage: env.RUNNER_BOX_IMAGE ?? persisted?.boxImage ?? "yard-box:latest",
		boxIdleMinutes: Number(env.RUNNER_BOX_IDLE_MINUTES ?? 30),
		agentConcurrency: Number(env.RUNNER_AGENT_CONCURRENCY ?? 4),
		agentSettleMs: Number(env.RUNNER_AGENT_SETTLE_MS ?? 1000),
		agentLoadSettleMs: Number(env.RUNNER_AGENT_LOAD_SETTLE_MS ?? 5000),
		oomPollMs: Number(env.RUNNER_OOM_POLL_MS ?? 5000),
		backgroundPollMs: Number(env.RUNNER_BACKGROUND_POLL_MS ?? 2000),
		backgroundStopGraceMs: Number(env.RUNNER_BACKGROUND_STOP_GRACE_MS ?? 5000),
		loadGate: env.RUNNER_LOAD_GATE !== "0",
		apiUrl: serverFromEnv(env) ?? persisted?.apiUrl ?? null,
		token: resolveToken(env.RUNNER_TOKEN, persisted),
		tokenFromEnv: !!env.RUNNER_TOKEN,
		// Direct mode is the same driver, switched on by a person who was told what it means.
		unsafeNoIsolation: flag(env.RUNNER_UNSAFE_NO_ISOLATION) || direct,
		enableFakeAgent: flag(env.RUNNER_ENABLE_FAKE_AGENT),
		layoutV2NewHomes: flag(env.RUNNER_LAYOUT_V2_NEW_HOMES),
		shareHostDisplay: flag(env.RUNNER_SHARE_HOST_DISPLAY),
		trashHours: Number(env.RUNNER_TRASH_HOURS ?? 24),
		archiveDays: Number(env.RUNNER_ARCHIVE_DAYS ?? 30),
		housekeepingPingUrl: env.RUNNER_HOUSEKEEPING_PING_URL?.trim() || null,
		keepAwake: env.RUNNER_KEEP_AWAKE === undefined ? true : flag(env.RUNNER_KEEP_AWAKE),
		blockMetadata: env.RUNNER_BLOCK_METADATA === undefined ? true : flag(env.RUNNER_BLOCK_METADATA),
		autoUpdate: flag(env.RUNNER_AUTO_UPDATE) || (persisted?.desktop === true && persisted.autoUpdate !== false),
		desktop: persisted?.desktop === true,
		composeFile: composeFileVersion(env, inContainer()),
		directListen: env.RUNNER_DIRECT_LISTEN ?? persisted?.direct?.listen ?? null,
		directCert: env.RUNNER_DIRECT_CERT ?? persisted?.direct?.cert ?? null,
		directKey: env.RUNNER_DIRECT_KEY ?? persisted?.direct?.key ?? null,
		hosting: {
			listen: env.RUNNER_HOSTING_LISTEN ?? persisted?.hosting?.listen ?? DEFAULT_HOSTING_LISTEN,
			listenFrom: env.RUNNER_HOSTING_LISTEN ? "env" : persisted?.hosting?.listen ? "machine" : "default",
			cert: env.RUNNER_HOSTING_CERT ?? persisted?.hosting?.cert ?? null,
			key: env.RUNNER_HOSTING_KEY ?? persisted?.hosting?.key ?? null,
			acmeEmail: env.RUNNER_HOSTING_ACME_EMAIL ?? persisted?.hosting?.acmeEmail ?? null,
			dnsTokenFile: env.RUNNER_HOSTING_DNS_TOKEN_FILE ?? persisted?.hosting?.dnsTokenFile ?? null,
			webUrl: env.RUNNER_HOSTING_WEB_URL ?? persisted?.hosting?.webUrl ?? null,
			tunnelPort: Number(env.RUNNER_HOSTING_TUNNEL_PORT ?? persisted?.hosting?.tunnelPort ?? 7481),
			appLimits: {
				memory: /^\d+[kmg]?$/i.test(env.RUNNER_APP_MEMORY ?? "") ? env.RUNNER_APP_MEMORY! : "2g",
				cpus: /^\d+(\.\d+)?$/.test(env.RUNNER_APP_CPUS ?? "") ? env.RUNNER_APP_CPUS! : "2",
				pids: Number(env.RUNNER_APP_PIDS) > 0 ? Number(env.RUNNER_APP_PIDS) : 1024,
			},
		},
	};
	if (config.driver === "process" && !config.unsafeNoIsolation) {
		throw new Error(
			"RUNNER_DRIVER=process runs agents and code with no isolation. It is for tests only; set RUNNER_UNSAFE_NO_ISOLATION=1 to allow it (to run without containers on purpose, install with `yard-runner up --mode direct`).",
		);
	}
	return config;
}

/**
 * The version of `runner-compose.yml` this runner was deployed from: its RUNNER_COMPOSE_VERSION. The files from before
 * it was versioned set none; they are told apart by what only they set together (a container started with its token and
 * RUNNER_AUTO_UPDATE in the environment), and count as version 1. Null when the runner was not deployed from that file.
 */
export function composeFileVersion(env: Record<string, string | undefined>, container: boolean): number | null {
	const set = env.RUNNER_COMPOSE_VERSION?.trim();
	if (set) return /^\d{1,6}$/.test(set) ? Number(set) : null;
	return container && !!env.RUNNER_TOKEN && flag(env.RUNNER_AUTO_UPDATE) ? 1 : null;
}

/** The environment's token, unless the runner has since been given a new one for it over the link. */
function resolveToken(fromEnv: string | undefined, persisted: ReturnType<typeof loadPersistedConfig>): string | null {
	if (!fromEnv) return persisted?.token ?? null;
	if (persisted?.token && persisted.replacedTokens?.includes(tokenHash(fromEnv))) return persisted.token;
	return fromEnv;
}

export const DEFAULT_HOSTING_LISTEN = "0.0.0.0:443";

/**
 * The address hosting's proxy listens on: the machine's own (`RUNNER_HOSTING_LISTEN`, or config.json from
 * `yard runner hosting set --listen`) wins, then the one set in Yard's Hosting settings, then `0.0.0.0:443`.
 */
export function hostingListen(local: Pick<HostingLocal, "listen" | "listenFrom">, fromYard: string | null | undefined): { listen: string; from: "env" | "machine" | "yard" | "default" } {
	const from = local.listenFrom ?? "machine";
	if (from === "default" && fromYard) return { listen: fromYard, from: "yard" };
	return { listen: local.listen, from };
}

/** Where a direct-mode runner keeps the helper scripts boxes otherwise get from their image. */
export const directToolsDir = (dataDir: string) => join(dataDir, "tools");

/** The directory of this session's org: its own under `orgs/`, else the data directory. */
export const orgRoot = (config: Pick<RunnerConfig, "dataDir" | "orgDir">) => config.orgDir ?? config.dataDir;

/** Layout under the org's directory. */
export const paths = (config: Pick<RunnerConfig, "dataDir" | "orgDir">) => ({
	state: join(orgRoot(config), "state"),
	run: join(orgRoot(config), "run"),
	archive: join(orgRoot(config), "archive"),
	trash: join(orgRoot(config), "trash"),
});
