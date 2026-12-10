import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, release, userInfo } from "node:os";
import { basename, join, resolve } from "node:path";
import { escapeHtml as xml } from "@yard/shared";
import type { HostExec } from "./exec.ts";
import { launcherDataDir, parseSchtasksQuery, stopLauncherArgv, supportsHeadless, taskDir, taskLauncher, taskName, taskXml, utf16 } from "./windows/task.ts";

/**
 * Keeps the runner running across logins and reboots: a launchd job on
 * macOS, a systemd unit on Linux, a Scheduled Task at logon on Windows (`windows/task.ts`). Both start `yard runner start` with the
 * same data directory and settings the installing shell had. As root it is
 * a system-wide LaunchDaemon / system unit; otherwise the person's own
 * LaunchAgent / user unit.
 */
export interface ServiceEnv {
	dataDir: string;
	/** `docker` or `direct`, as chosen at install. */
	mode: string;
	posixMode: string;
	boxImage: string;
	/** The program to run, without the trailing `start`: `yard runner` (the compiled binary), or `bun …/cli.ts runner` in development. */
	argv: string[];
	/** Extra `RUNNER_*` settings to carry over, e.g. RUNNER_SHARE_HOST_DISPLAY. */
	extra: Record<string, string>;
}

/** The `RUNNER_*` settings `yard runner up` carries from the installing shell into the service. One not listed here is lost there. */
export const SERVICE_EXTRA_KEYS = [
	"RUNNER_HOME_ROOT",
	"RUNNER_SHARE_HOST_DISPLAY",
	"RUNNER_BOX_IDLE_MINUTES",
	"RUNNER_AGENT_CONCURRENCY",
	"RUNNER_TRASH_HOURS",
	"RUNNER_ARCHIVE_DAYS",
	"RUNNER_HOUSEKEEPING_PING_URL",
	"RUNNER_KEEP_AWAKE",
	"RUNNER_AUTO_UPDATE",
	"RUNNER_DRIVER",
	"RUNNER_UNSAFE_NO_ISOLATION",
];

export function serviceExtraEnv(env: Record<string, string | undefined>): Record<string, string> {
	const extra: Record<string, string> = {};
	for (const key of SERVICE_EXTRA_KEYS) {
		if (env[key]) extra[key] = env[key]!;
	}
	return extra;
}

/** Which service manager, and which flavour of it, this machine uses. Passed in so tests can ask for any of them. */
export interface ServiceTarget {
	platform: NodeJS.Platform;
	root: boolean;
	uid: number;
	home: string;
	user?: string;
	/** Where systemd puts user runtime directories (`/run/user`); tests point it elsewhere. */
	runtimeBase?: string;
}

/** The account's name: `$USER`, which a shell from `su` may not have set, else the password database's. */
const userName = () => {
	if (process.env.USER) return process.env.USER;
	try {
		return userInfo().username;
	} catch {
		return undefined;
	}
};

export const currentTarget = (): ServiceTarget => ({
	platform: process.platform,
	root: process.platform !== "win32" && process.getuid?.() === 0,
	uid: process.getuid?.() ?? 501,
	home: homedir(),
	user: userName(),
});

export type ServiceManager = "launchd" | "systemd" | "schtasks";

export function serviceManager(t: ServiceTarget = currentTarget()): ServiceManager | null {
	return t.platform === "darwin" ? "launchd" : t.platform === "linux" ? "systemd" : t.platform === "win32" ? "schtasks" : null;
}

/** `user LaunchAgent`, `system unit`, … */
export function serviceKind(t: ServiceTarget = currentTarget()): string {
	const manager = serviceManager(t);
	if (manager === "launchd") return t.root ? "launchd, system LaunchDaemon" : "launchd, user LaunchAgent";
	if (manager === "systemd") return t.root ? "systemd, system unit" : "systemd, user unit";
	if (manager === "schtasks") return "Task Scheduler, at logon";
	return process.platform;
}

/** Where Docker Desktop and Homebrew put their binaries; launchd and systemd jobs start with almost no PATH. */
const servicePath = (home: string) => ["/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin", join(home, ".docker", "bin")].join(":");

export const serviceLabel = "app.useyard.runner";
const UNIT = "yard-runner";

/**
 * One service per data directory, so several runners (say one per organization) can run on one machine. The default
 * data directory keeps the names every install had before (`yard-runner`, `app.useyard.runner`); any other directory
 * gets `yard-runner-<slug>` / `app.useyard.runner.<slug>`, the slug made from its folder name.
 */
export interface ServiceInstance {
	dataDir: string;
	/** systemd unit name, without `.service`. */
	unit: string;
	/** launchd label. */
	label: string;
	/** The default data directory's service, named as before. */
	isDefault: boolean;
}

/** The data directory a runner uses when nothing names another (see `defaultDataDir` in config.ts), for a target. */
export const defaultDataDirFor = (t: ServiceTarget): string => (t.platform === "linux" && t.root ? "/var/lib/yard" : join(t.home, ".yard"));

/** A folder name made safe for a unit name and a launchd label. */
export function instanceSlug(dataDir: string): string {
	const slug = basename(dataDir)
		.toLowerCase()
		.replace(/[^a-z0-9-]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40);
	return slug || "data";
}

const pathHash = (dataDir: string) => createHash("sha256").update(dataDir).digest("hex").slice(0, 6);

/**
 * The service names for a data directory. `installed` are the services already on this machine: a directory with the
 * same folder name as one of theirs (`/srv/a/yard` and `/srv/b/yard`) gets a short hash of its path added.
 */
export function serviceInstance(dataDir: string, t: ServiceTarget = currentTarget(), installed: InstalledService[] = []): ServiceInstance {
	const dir = resolve(dataDir);
	const own = installed.find((s) => s.instance.dataDir === dir);
	if (own) return own.instance;
	if (dir === resolve(defaultDataDirFor(t))) return { dataDir: dir, unit: UNIT, label: serviceLabel, isDefault: true };
	let slug = instanceSlug(dir);
	if (installed.some((s) => s.instance.unit === `${UNIT}-${slug}`)) slug = `${slug}-${pathHash(dir)}`;
	return { dataDir: dir, unit: `${UNIT}-${slug}`, label: `${serviceLabel}.${slug}`, isDefault: false };
}

/** A runner service found on this machine. */
export interface InstalledService {
	instance: ServiceInstance;
	file: string;
	/** The executable the service starts (`serviceProgram`), when its file names one. */
	program: string | null;
}

/** Where the service files of this target live. */
const serviceDir = (t: ServiceTarget) =>
	t.platform === "win32"
		? taskDir(t.home)
		: t.platform === "darwin" ? (t.root ? "/Library/LaunchDaemons" : join(t.home, "Library", "LaunchAgents")) : t.root ? "/etc/systemd/system" : join(t.home, ".config", "systemd", "user");

/** The data directory a unit file or plist was written for (its RUNNER_DATA_DIR). */
export function serviceDataDir(text: string): string | null {
	const task = launcherDataDir(text);
	if (task) return task;
	const unit = text.match(/^Environment=RUNNER_DATA_DIR=(.+)$/m);
	if (unit) return unit[1]!.trim();
	const plist = text.match(/<key>RUNNER_DATA_DIR<\/key>\s*<string>([^<]+)<\/string>/);
	return plist ? unxml(plist[1]!) : null;
}

const unxml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/**
 * The program a unit file, plist or launcher starts (the first word of its command): the `yard` executable the
 * service runs, which may be another file than the one asking (a terminal install in `~/.yard/bin`, the desktop app's
 * copy in `<data dir>/bin`). Null when the file names none.
 */
export function serviceProgram(text: string): string | null {
	const task = text.match(/^"([^"]+)"[^\r\n]* start >> /m);
	if (task) return task[1]!.replace(/%%/g, "%");
	const unit = text.match(/^ExecStart=(\S+)/m);
	if (unit) return unit[1]!;
	const plist = text.match(/<key>ProgramArguments<\/key>\s*<array>\s*<string>([^<]+)<\/string>/);
	return plist ? unxml(plist[1]!) : null;
}

/** Every Yard runner service installed for this target (system or user), by its file. */
export function installedServices(t: ServiceTarget = currentTarget()): InstalledService[] {
	const manager = serviceManager(t);
	if (!manager) return [];
	const dir = serviceDir(t);
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return [];
	}
	const pattern = manager === "systemd" ? /^(yard-runner(?:-[a-z0-9-]+)?)\.service$/ : manager === "schtasks" ? /^(yard-runner(?:-[a-z0-9-]+)?)\.cmd$/ : /^(app\.useyard\.runner(?:\.[a-z0-9-]+)?)\.plist$/;
	const out: InstalledService[] = [];
	for (const name of names.sort()) {
		const m = name.match(pattern);
		if (!m) continue;
		const file = join(dir, name);
		let dataDir: string | null = null;
		let program: string | null = null;
		try {
			const text = readFileSync(file, "utf8");
			dataDir = serviceDataDir(text);
			program = serviceProgram(text);
		} catch {
			// Unreadable: skipped.
		}
		const isDefault = m[1] === UNIT || m[1] === serviceLabel;
		// A default service without RUNNER_DATA_DIR in its file used the default directory.
		const dirOf = dataDir ? resolve(dataDir) : isDefault ? resolve(defaultDataDirFor(t)) : null;
		if (!dirOf) continue;
		const suffix = manager !== "launchd" ? m[1]!.slice(UNIT.length) : m[1]!.slice(serviceLabel.length);
		const slug = suffix.slice(1);
		out.push({ file, program, instance: { dataDir: dirOf, unit: slug ? `${UNIT}-${slug}` : UNIT, label: slug ? `${serviceLabel}.${slug}` : serviceLabel, isDefault: !slug } });
	}
	// The default runner first, then the others by name.
	return out.sort((a, b) => Number(b.instance.isDefault) - Number(a.instance.isDefault) || a.instance.unit.localeCompare(b.instance.unit));
}

/** The service of a data directory: the installed one when there is one, else the names a new one gets. */
export const findInstance = (dataDir: string, t: ServiceTarget = currentTarget()): ServiceInstance => serviceInstance(dataDir, t, installedServices(t));

const defaultInstance = (t: ServiceTarget) => serviceInstance(defaultDataDirFor(t), t);

/**
 * How the runner tells the service manager "restarting will not help" (the token was refused, it is not enrolled):
 * systemd is told not to restart on this code. launchd cannot tell exit codes apart, so under launchd that exit is 0,
 * which its `SuccessfulExit = false` keep-alive leaves alone.
 */
export const EXIT_CONFIG = 78;

export function serviceFile(t: ServiceTarget = currentTarget(), inst: ServiceInstance = defaultInstance(t)): string {
	return join(serviceDir(t), t.platform === "darwin" ? `${inst.label}.plist` : t.platform === "win32" ? `${inst.unit}.cmd` : `${inst.unit}.service`);
}

/** The name people see: the unit on Linux, the label on macOS. */
export const serviceName = (inst: ServiceInstance, t: ServiceTarget = currentTarget()) => (t.platform === "darwin" ? inst.label : t.platform === "win32" ? taskName(inst.unit) : inst.unit);

export function logFile(dataDir: string): string {
	return join(dataDir, "logs", "runner.log");
}

function envPairs(env: ServiceEnv, t: ServiceTarget, manager: ServiceManager, inst: ServiceInstance): Record<string, string> {
	return {
		PATH: servicePath(t.home),
		HOME: t.home,
		RUNNER_DATA_DIR: env.dataDir,
		RUNNER_MODE: env.mode,
		RUNNER_POSIX_MODE: env.posixMode,
		RUNNER_BOX_IMAGE: env.boxImage,
		// How the runner knows it is the service: it then waits for a runner started in a terminal instead of exiting.
		YARD_SERVICE: manager,
		// Which of this machine's runner services it is.
		YARD_SERVICE_NAME: manager === "launchd" ? inst.label : inst.unit,
		...env.extra,
	};
}

export function launchdPlist(env: ServiceEnv, t: ServiceTarget = currentTarget(), inst: ServiceInstance = serviceInstance(env.dataDir, t)): string {
	const log = logFile(env.dataDir);
	const vars = Object.entries(envPairs(env, t, "launchd", inst))
		.map(([k, v]) => `\t\t<key>${xml(k)}</key>\n\t\t<string>${xml(v)}</string>`)
		.join("\n");
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${xml(inst.label)}</string>
	<key>ProgramArguments</key>
	<array>
${env.argv.map((a) => `\t\t<string>${xml(a)}</string>`).join("\n")}
		<string>start</string>
	</array>
	<key>EnvironmentVariables</key>
	<dict>
${vars}
	</dict>
	<key>RunAtLoad</key>
	<true/>
	<!-- Started again after a crash or an update (exit 75), not after a clean stop or a refused token (exit 0). -->
	<key>KeepAlive</key>
	<dict>
		<key>SuccessfulExit</key>
		<false/>
	</dict>
	<key>ThrottleInterval</key>
	<integer>5</integer>
	<!-- Not a background job: its timers must fire on time to keep the link to the API alive. -->
	<key>ProcessType</key>
	<string>Interactive</string>
	<key>StandardOutPath</key>
	<string>${xml(log)}</string>
	<key>StandardErrorPath</key>
	<string>${xml(log)}</string>
</dict>
</plist>
`;
}

export function systemdUnit(env: ServiceEnv, t: ServiceTarget = currentTarget(), inst: ServiceInstance = serviceInstance(env.dataDir, t)): string {
	const vars = Object.entries(envPairs(env, t, "systemd", inst))
		.map(([k, v]) => `Environment=${k}=${v}`)
		.join("\n");
	return `[Unit]
Description=Yard runner${inst.isDefault ? "" : ` (${env.dataDir})`}
After=network-online.target${t.root ? " docker.service" : ""}
Wants=network-online.target

[Service]
Type=simple
${vars}
ExecStart=${env.argv.join(" ")} start
Restart=always
RestartSec=5
# The token was refused or the runner is not enrolled: starting it again will not help.
RestartPreventExitStatus=${EXIT_CONFIG}${t.root ? "\n# Out of memory, the kernel ends a build or a test in a box (+500) before the runner, whose death cuts off every turn.\nOOMScoreAdjust=-500" : ""}

[Install]
WantedBy=${t.root ? "multi-user.target" : "default.target"}
`;
}

/** `/run/user/<uid>`: the account's runtime directory, where its systemd user manager listens (`bus`). */
export const runtimeDir = (t: ServiceTarget) => join(t.runtimeBase ?? "/run/user", String(t.uid));

/**
 * What a `systemctl --user` / `journalctl --user` call needs to find the account's user manager. A shell from `su`
 * sets no `XDG_RUNTIME_DIR`; when the user manager runs anyway (linger is on), its bus is at `/run/user/<uid>/bus`
 * and pointing there is enough. Empty for root, and when the environment already says where it is.
 */
export function userBusEnv(t: ServiceTarget = currentTarget(), env: Record<string, string | undefined> = process.env, exists: (path: string) => boolean = existsSync): Record<string, string> {
	if (t.root || t.platform !== "linux" || env.XDG_RUNTIME_DIR || env.DBUS_SESSION_BUS_ADDRESS) return {};
	return exists(join(runtimeDir(t), "bus")) ? { XDG_RUNTIME_DIR: runtimeDir(t) } : {};
}

/** A user manager can be reached: from the environment, or at `/run/user/<uid>/bus`. */
export function hasUserBus(t: ServiceTarget = currentTarget(), env: Record<string, string | undefined> = process.env, exists: (path: string) => boolean = existsSync): boolean {
	if (t.root || t.platform !== "linux") return true;
	if (env.DBUS_SESSION_BUS_ADDRESS) return true;
	return exists(join(env.XDG_RUNTIME_DIR || runtimeDir(t), "bus"));
}

/** Options for host commands that talk to this target's service manager. */
const managerEnv = (t: ServiceTarget) => {
	const env = userBusEnv(t);
	return Object.keys(env).length ? { env } : {};
};

/** No systemd user session for the account, and none could be started: the Service step says what root runs. */
export class NoUserSessionError extends Error {
	constructor(
		readonly user: string,
		/** What systemd or loginctl said, for --verbose. */
		readonly raw: string,
	) {
		super(`no systemd user session for ${user} (this shell came from su)`);
	}
}

export interface UserSession {
	ok: boolean;
	/** Linger was on already, or was turned on now. */
	linger: boolean;
	/** What `loginctl enable-linger` said when it was refused. */
	raw: string;
}

/**
 * Makes sure the account's systemd user manager runs before any `systemctl --user` call. Linger first: it starts
 * `user@<uid>.service` and creates `/run/user/<uid>`, and keeps it running from boot. It is skipped when it is on
 * already, and otherwise run with `--no-ask-password` and its output captured, so no polkit agent is started and
 * nothing reaches the terminal. Then up to `waitMs` for the bus to appear. Not root on Linux only.
 */
export async function ensureUserSession(exec: HostExec, t: ServiceTarget = currentTarget(), options: { env?: Record<string, string | undefined>; exists?: (path: string) => boolean; waitMs?: number; enable?: boolean } = {}): Promise<UserSession> {
	const env = options.env ?? process.env;
	const exists = options.exists ?? existsSync;
	if (t.root || t.platform !== "linux") return { ok: true, linger: true, raw: "" };
	const user = t.user ?? "";
	const shown = await exec(["loginctl", "show-user", user, "-p", "Linger"], { timeoutMs: 10_000 });
	let linger = /^Linger=yes/m.test(shown.stdout);
	let raw = "";
	if (!linger && options.enable !== false) {
		const res = await exec(["loginctl", "--no-ask-password", "enable-linger", user], { timeoutMs: 15_000 });
		linger = res.code === 0;
		if (!linger) raw = (res.stderr || res.stdout).trim();
	}
	const deadline = Date.now() + (options.waitMs ?? 3_000);
	for (;;) {
		if (hasUserBus(t, env, exists)) return { ok: true, linger, raw };
		if (!linger || Date.now() >= deadline) return { ok: false, linger, raw };
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

/** launchd domain: the system for root, the logged-in user's GUI session otherwise. */
const domain = (t: ServiceTarget) => (t.root ? "system" : `gui/${t.uid}`);
const systemctl = (t: ServiceTarget) => (t.root ? ["systemctl"] : ["systemctl", "--user"]);

/** How to follow the runner's output. */
export function logsCommand(dataDir: string, t: ServiceTarget = currentTarget(), options: { follow?: boolean; lines?: number; since?: Date } = {}, inst: ServiceInstance = serviceInstance(dataDir, t)): string[] {
	const lines = String(options.lines ?? 50);
	if (serviceManager(t) === "schtasks") {
		const log = logFile(dataDir).replace(/'/g, "''");
		return ["powershell.exe", "-NoProfile", "-Command", `Get-Content -LiteralPath '${log}' -Tail ${lines}${options.follow ? " -Wait" : ""}`];
	}
	if (serviceManager(t) === "systemd")
		return ["journalctl", ...(t.root ? [] : ["--user"]), "-u", inst.unit, ...(options.since ? ["--since", `@${Math.floor(options.since.getTime() / 1000)}`] : ["-n", lines]), "--no-pager", "-o", "cat", ...(options.follow ? ["-f"] : [])];
	return ["tail", "-n", lines, ...(options.follow ? ["-f"] : []), logFile(dataDir)];
}

export interface ServiceOutcome {
	file: string;
	/** How to follow the runner's output. */
	logs: string;
}

export async function installService(env: ServiceEnv, exec: HostExec, t: ServiceTarget = currentTarget(), inst: ServiceInstance = serviceInstance(env.dataDir, t)): Promise<ServiceOutcome> {
	const file = serviceFile(t, inst);
	mkdirSync(join(env.dataDir, "logs"), { recursive: true });
	const logs = logsCommand(env.dataDir, t, { follow: true, lines: 20 }, inst).join(" ");
	if (t.platform === "darwin") {
		mkdirSync(join(file, ".."), { recursive: true });
		// Replace a job that is already loaded so the new settings take.
		await exec(["launchctl", "bootout", domain(t), file]);
		writeFileSync(file, launchdPlist(env, t, inst), { mode: 0o644 });
		const res = await exec(["launchctl", "bootstrap", domain(t), file]);
		if (res.code !== 0) throw new Error(`launchctl bootstrap failed: ${res.stderr.trim() || res.stdout.trim()}`);
		await exec(["launchctl", "kickstart", "-k", `${domain(t)}/${inst.label}`]);
		return { file, logs };
	}
	if (t.platform === "linux") {
		// A user unit needs the account's user manager, which a shell from `su` does not start; linger starts it (and
		// keeps the runner running after the person logs out).
		if (!t.root) {
			const session = await ensureUserSession(exec, t);
			if (!session.ok) throw new NoUserSessionError(t.user ?? "this account", session.raw);
		}
		mkdirSync(join(file, ".."), { recursive: true });
		writeFileSync(file, systemdUnit(env, t, inst), { mode: 0o644 });
		for (const args of [["daemon-reload"], ["enable", inst.unit], ["restart", inst.unit]]) {
			const res = await exec([...systemctl(t), ...args], managerEnv(t));
			if (res.code !== 0) {
				const said = res.stderr.trim() || res.stdout.trim();
				if (!t.root && /Failed to connect to (user scope )?bus|XDG_RUNTIME_DIR/i.test(said)) throw new NoUserSessionError(t.user ?? "this account", said);
				throw new Error(`${[...systemctl(t), ...args].join(" ")} failed: ${said}`);
			}
		}
		return { file, logs };
	}
	if (t.platform === "win32") {
		mkdirSync(join(file, ".."), { recursive: true });
		writeFileSync(file, taskLauncher(env.argv, envPairs(env, t, "schtasks", inst), logFile(env.dataDir), EXIT_CONFIG));
		const xmlFile = file.replace(/\.cmd$/, ".xml");
		const user = process.env.USERDOMAIN && t.user ? `${process.env.USERDOMAIN}\\${t.user}` : (t.user ?? "");
		writeFileSync(xmlFile, utf16(taskXml({ user, launcher: file, description: `Yard runner${inst.isDefault ? "" : ` (${env.dataDir})`}: starts at logon, in this desktop session.`, headless: supportsHeadless(release()) })));
		// Replace a running one so the new settings take.
		await exec(["schtasks", "/End", "/TN", taskName(inst.unit)]);
		await exec(stopLauncherArgv(file));
		const created = await exec(["schtasks", "/Create", "/TN", taskName(inst.unit), "/XML", xmlFile, "/F"]);
		if (created.code !== 0) throw new Error(`schtasks /Create failed: ${created.stderr.trim() || created.stdout.trim()}`);
		const run = await exec(["schtasks", "/Run", "/TN", taskName(inst.unit)]);
		if (run.code !== 0) throw new Error(`schtasks /Run failed: ${run.stderr.trim() || run.stdout.trim()}`);
		return { file, logs };
	}
	throw new Error(`installing a service is not supported on ${t.platform} yet; run "yard runner start" in a terminal`);
}

export async function uninstallService(exec: HostExec, t: ServiceTarget = currentTarget(), inst: ServiceInstance = defaultInstance(t)): Promise<string | null> {
	const file = serviceFile(t, inst);
	if (!existsSync(file)) return null;
	if (t.platform === "darwin") {
		await exec(["launchctl", "bootout", domain(t), file]);
	} else if (t.platform === "linux") {
		await exec([...systemctl(t), "disable", "--now", inst.unit], managerEnv(t));
	} else if (t.platform === "win32") {
		await exec(["schtasks", "/End", "/TN", taskName(inst.unit)]);
		await exec(stopLauncherArgv(file));
		await exec(["schtasks", "/Delete", "/TN", taskName(inst.unit), "/F"]);
		rmSync(file.replace(/\.cmd$/, ".xml"), { force: true });
	}
	rmSync(file, { force: true });
	if (t.platform === "linux") await exec([...systemctl(t), "daemon-reload"], managerEnv(t));
	return file;
}

/** What the service manager says about the runner's service. */
export interface ServiceState {
	/** Known to the service manager right now (launchd: bootstrapped; systemd: a unit file it found). */
	loaded: boolean;
	running: boolean;
	pid: number | null;
	/** When the running process started, as the service manager reports it; null when it does not say. */
	since: string | null;
	/** Starts by itself at boot or login. Null when the manager does not say. */
	enabled: boolean | null;
	lastExitCode: number | null;
	/** How many times it was started (launchd `runs`) or restarted (systemd `NRestarts`). */
	restarts: number | null;
	/** The manager's own word for it: `running`, `not running`, `active (running)`, `activating (auto-restart)`, … */
	state: string;
}

const NOT_LOADED: ServiceState = { loaded: false, running: false, pid: null, since: null, enabled: null, lastExitCode: null, restarts: null, state: "not loaded" };

/**
 * `launchctl print <domain>/<label>`: a `key = value` block. Only the job's own (one tab deep) keys are read;
 * nested blocks (`environment = { … }`, `event triggers`) have keys of their own that must not be mistaken for them.
 */
export function parseLaunchctlPrint(text: string): ServiceState {
	const top = new Map<string, string>();
	for (const line of text.split("\n")) {
		const m = line.match(/^\t([a-z][a-z ]*?) = (.*)$/);
		if (m && !top.has(m[1]!)) top.set(m[1]!, m[2]!.trim());
	}
	const int = (key: string) => {
		const n = Number.parseInt(top.get(key) ?? "", 10);
		return Number.isFinite(n) ? n : null;
	};
	const state = top.get("state") ?? "unknown";
	const pid = int("pid");
	const running = state === "running" && pid !== null && pid > 0;
	return { loaded: true, running, pid: running ? pid : null, since: null, enabled: null, lastExitCode: int("last exit code"), restarts: int("runs"), state };
}

/** The properties `systemctl show` is asked for. */
export const SYSTEMD_PROPERTIES = ["LoadState", "ActiveState", "SubState", "MainPID", "ExecMainStartTimestamp", "UnitFileState", "ExecMainStatus", "NRestarts", "Result"];

/** `systemctl show yard-runner --property=…`: one `Key=value` per line. */
export function parseSystemctlShow(text: string): ServiceState {
	const props = new Map<string, string>();
	for (const line of text.split("\n")) {
		const i = line.indexOf("=");
		if (i > 0) props.set(line.slice(0, i).trim(), line.slice(i + 1).trim());
	}
	const load = props.get("LoadState") ?? "";
	if (!load || load === "not-found") return { ...NOT_LOADED, state: load || "unknown" };
	const active = props.get("ActiveState") ?? "unknown";
	const sub = props.get("SubState") ?? "";
	const pid = Number.parseInt(props.get("MainPID") ?? "0", 10);
	const running = active === "active" && sub === "running" && pid > 0;
	const since = props.get("ExecMainStartTimestamp") ?? "";
	const fileState = props.get("UnitFileState") ?? "";
	const exitCode = Number.parseInt(props.get("ExecMainStatus") ?? "", 10);
	const restarts = Number.parseInt(props.get("NRestarts") ?? "", 10);
	return {
		loaded: true,
		running,
		pid: running ? pid : null,
		since: running && since && since !== "n/a" ? since : null,
		enabled: fileState ? fileState === "enabled" : null,
		lastExitCode: Number.isFinite(exitCode) ? exitCode : null,
		restarts: Number.isFinite(restarts) ? restarts : null,
		state: sub ? `${active} (${sub})` : active,
	};
}

export function statusCommand(t: ServiceTarget = currentTarget(), inst: ServiceInstance = defaultInstance(t)): string[] {
	if (serviceManager(t) === "launchd") return ["launchctl", "print", `${domain(t)}/${inst.label}`];
	if (serviceManager(t) === "schtasks") return ["schtasks", "/Query", "/TN", taskName(inst.unit), "/V", "/FO", "LIST"];
	return [...systemctl(t), "show", inst.unit, "--no-pager", `--property=${SYSTEMD_PROPERTIES.join(",")}`];
}

/** What the service manager knows about the service. Not loaded (and not running) when there is none. */
export async function serviceState(exec: HostExec, t: ServiceTarget = currentTarget(), inst: ServiceInstance = defaultInstance(t)): Promise<ServiceState> {
	const manager = serviceManager(t);
	if (!manager) return NOT_LOADED;
	const res = await exec(statusCommand(t, inst), { timeoutMs: 10_000, ...managerEnv(t) });
	// launchctl: 113 "Could not find service … in domain". systemctl show answers 0 with LoadState=not-found.
	if (res.code !== 0) return NOT_LOADED;
	if (manager === "systemd") return parseSystemctlShow(res.stdout);
	if (manager === "schtasks") return { ...parseSchtasksQuery(res.stdout), pid: null, since: null, restarts: null };
	const state = parseLaunchctlPrint(res.stdout);
	// A LaunchAgent is started at every login, a LaunchDaemon at every boot (RunAtLoad), unless it was disabled.
	return { ...state, enabled: true };
}

export type ServiceAction = "start" | "stop" | "restart";

/**
 * The commands for one action. launchd has no "stop but keep loaded" for a job that is kept alive, so `stop`
 * unloads it (`bootout`); the plist stays, and `start` (or the next login or boot) loads it again.
 */
export function controlCommands(action: ServiceAction, loaded: boolean, t: ServiceTarget = currentTarget(), inst: ServiceInstance = defaultInstance(t)): string[][] {
	if (serviceManager(t) === "systemd") return [[...systemctl(t), action, inst.unit]];
	if (serviceManager(t) === "schtasks") {
		const end = ["schtasks", "/End", "/TN", taskName(inst.unit)];
		// /End ends the task's own process only: the launcher's loop and the runner under it are ended by command line.
		const tree = stopLauncherArgv(serviceFile(t, inst));
		const run = ["schtasks", "/Run", "/TN", taskName(inst.unit)];
		return action === "stop" ? [end, tree] : action === "start" ? [run] : [end, tree, run];
	}
	const job = `${domain(t)}/${inst.label}`;
	if (action === "stop") return loaded ? [["launchctl", "bootout", job]] : [];
	if (!loaded) return [["launchctl", "bootstrap", domain(t), serviceFile(t, inst)]];
	return [action === "restart" ? ["launchctl", "kickstart", "-k", job] : ["launchctl", "kickstart", job]];
}

/** Starts, stops or restarts the installed service. Throws with what the service manager said when it refuses. */
export async function controlService(action: ServiceAction, exec: HostExec, t: ServiceTarget = currentTarget(), inst: ServiceInstance = defaultInstance(t)): Promise<void> {
	if (!serviceManager(t)) throw new Error(`no service manager on ${t.platform}`);
	if (!existsSync(serviceFile(t, inst))) throw new Error("no service is installed. Install one with: yard runner service install");
	const { loaded } = await serviceState(exec, t, inst);
	for (const argv of controlCommands(action, loaded, t, inst)) {
		const res = await exec(argv, { timeoutMs: 30_000, ...managerEnv(t) });
		if (res.code !== 0) throw new Error(`${argv.join(" ")} failed: ${res.stderr.trim() || res.stdout.trim() || `exit ${res.code}`}`);
	}
}

/** Restarts the installed service so it runs the executable that is on disk now. False when no service is installed. */
export async function restartService(exec: HostExec, t: ServiceTarget = currentTarget(), inst: ServiceInstance = defaultInstance(t)): Promise<boolean> {
	if (!existsSync(serviceFile(t, inst)) || !serviceManager(t)) return false;
	try {
		await controlService("restart", exec, t, inst);
		return true;
	} catch {
		return false;
	}
}

/** `yard update`: every runner service on this machine runs the same executable, so all of them are restarted. */
export async function restartAllServices(exec: HostExec, t: ServiceTarget = currentTarget()): Promise<{ instance: ServiceInstance; restarted: boolean }[]> {
	const out: { instance: ServiceInstance; restarted: boolean }[] = [];
	for (const { instance } of installedServices(t)) out.push({ instance, restarted: await restartService(exec, t, instance) });
	return out;
}

/** The last `lines` lines the runner logged, from its log file (launchd) or the journal (systemd). */
export async function recentLogs(exec: HostExec, dataDir: string, t: ServiceTarget = currentTarget(), lines = 10, inst: ServiceInstance = serviceInstance(dataDir, t)): Promise<string[]> {
	if (serviceManager(t) !== "systemd" && !existsSync(logFile(dataDir))) return [];
	const res = await exec(logsCommand(dataDir, t, { lines }, inst), { timeoutMs: 10_000, ...managerEnv(t) });
	if (res.code !== 0) return [];
	return res.stdout.split("\n").filter((l) => l.trim() !== "" && !/^-- (No entries|Logs begin|Journal begins)/.test(l));
}
