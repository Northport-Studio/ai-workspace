import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { HostExec } from "./exec.ts";

/**
 * Keeps the runner running across logins and reboots: a launchd job on
 * macOS, a systemd unit on Linux. Both start `yard runner start` with the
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

/** Which service manager, and which flavour of it, this machine uses. Passed in so tests can ask for any of them. */
export interface ServiceTarget {
	platform: NodeJS.Platform;
	root: boolean;
	uid: number;
	home: string;
	user?: string;
}

export const currentTarget = (): ServiceTarget => ({
	platform: process.platform,
	root: process.platform !== "win32" && process.getuid?.() === 0,
	uid: process.getuid?.() ?? 501,
	home: homedir(),
	user: process.env.USER,
});

export type ServiceManager = "launchd" | "systemd";

export function serviceManager(t: ServiceTarget = currentTarget()): ServiceManager | null {
	return t.platform === "darwin" ? "launchd" : t.platform === "linux" ? "systemd" : null;
}

/** `user LaunchAgent`, `system unit`, … */
export function serviceKind(t: ServiceTarget = currentTarget()): string {
	const manager = serviceManager(t);
	if (manager === "launchd") return t.root ? "launchd, system LaunchDaemon" : "launchd, user LaunchAgent";
	if (manager === "systemd") return t.root ? "systemd, system unit" : "systemd, user unit";
	return process.platform;
}

/** Where Docker Desktop and Homebrew put their binaries; launchd and systemd jobs start with almost no PATH. */
const servicePath = (home: string) => ["/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin", join(home, ".docker", "bin")].join(":");

export const serviceLabel = "app.useyard.runner";
const UNIT = "yard-runner";

/**
 * How the runner tells the service manager "restarting will not help" (the token was refused, it is not enrolled):
 * systemd is told not to restart on this code. launchd cannot tell exit codes apart, so under launchd that exit is 0,
 * which its `SuccessfulExit = false` keep-alive leaves alone.
 */
export const EXIT_CONFIG = 78;

export function serviceFile(t: ServiceTarget = currentTarget()): string {
	if (t.platform === "darwin") return t.root ? `/Library/LaunchDaemons/${serviceLabel}.plist` : join(t.home, "Library", "LaunchAgents", `${serviceLabel}.plist`);
	return t.root ? `/etc/systemd/system/${UNIT}.service` : join(t.home, ".config", "systemd", "user", `${UNIT}.service`);
}

export function logFile(dataDir: string): string {
	return join(dataDir, "logs", "runner.log");
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function envPairs(env: ServiceEnv, t: ServiceTarget, manager: ServiceManager): Record<string, string> {
	return {
		PATH: servicePath(t.home),
		HOME: t.home,
		RUNNER_DATA_DIR: env.dataDir,
		RUNNER_MODE: env.mode,
		RUNNER_POSIX_MODE: env.posixMode,
		RUNNER_BOX_IMAGE: env.boxImage,
		// How the runner knows it is the service: it then waits for a runner started in a terminal instead of exiting.
		YARD_SERVICE: manager,
		...env.extra,
	};
}

export function launchdPlist(env: ServiceEnv, t: ServiceTarget = currentTarget()): string {
	const log = logFile(env.dataDir);
	const vars = Object.entries(envPairs(env, t, "launchd"))
		.map(([k, v]) => `\t\t<key>${xml(k)}</key>\n\t\t<string>${xml(v)}</string>`)
		.join("\n");
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${serviceLabel}</string>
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

export function systemdUnit(env: ServiceEnv, t: ServiceTarget = currentTarget()): string {
	const vars = Object.entries(envPairs(env, t, "systemd"))
		.map(([k, v]) => `Environment=${k}=${v}`)
		.join("\n");
	return `[Unit]
Description=Yard runner
After=network-online.target${t.root ? " docker.service" : ""}
Wants=network-online.target

[Service]
Type=simple
${vars}
ExecStart=${env.argv.join(" ")} start
Restart=always
RestartSec=5
# The token was refused or the runner is not enrolled: starting it again will not help.
RestartPreventExitStatus=${EXIT_CONFIG}
# Ahead of the boxes (yard.slice) and the host's ordinary services when the machine is busy, so the link to the API,
# file sync and RPC keep running while agents work.
CPUWeight=200
IOWeight=200
${t.root ? "Nice=-5\n" : ""}
[Install]
WantedBy=${t.root ? "multi-user.target" : "default.target"}
`;
}

/** launchd domain: the system for root, the logged-in user's GUI session otherwise. */
const domain = (t: ServiceTarget) => (t.root ? "system" : `gui/${t.uid}`);
const systemctl = (t: ServiceTarget) => (t.root ? ["systemctl"] : ["systemctl", "--user"]);

/** How to follow the runner's output. */
export function logsCommand(dataDir: string, t: ServiceTarget = currentTarget(), options: { follow?: boolean; lines?: number } = {}): string[] {
	const lines = String(options.lines ?? 50);
	if (serviceManager(t) === "systemd") return ["journalctl", ...(t.root ? [] : ["--user"]), "-u", UNIT, "-n", lines, "--no-pager", "-o", "cat", ...(options.follow ? ["-f"] : [])];
	return ["tail", "-n", lines, ...(options.follow ? ["-f"] : []), logFile(dataDir)];
}

export interface ServiceOutcome {
	file: string;
	/** How to follow the runner's output. */
	logs: string;
}

export async function installService(env: ServiceEnv, exec: HostExec, t: ServiceTarget = currentTarget()): Promise<ServiceOutcome> {
	const file = serviceFile(t);
	mkdirSync(join(env.dataDir, "logs"), { recursive: true });
	const logs = logsCommand(env.dataDir, t, { follow: true, lines: 20 }).join(" ");
	if (t.platform === "darwin") {
		mkdirSync(join(file, ".."), { recursive: true });
		// Replace a job that is already loaded so the new settings take.
		await exec(["launchctl", "bootout", domain(t), file]);
		writeFileSync(file, launchdPlist(env, t), { mode: 0o644 });
		const res = await exec(["launchctl", "bootstrap", domain(t), file]);
		if (res.code !== 0) throw new Error(`launchctl bootstrap failed: ${res.stderr.trim() || res.stdout.trim()}`);
		await exec(["launchctl", "kickstart", "-k", `${domain(t)}/${serviceLabel}`]);
		return { file, logs };
	}
	if (t.platform === "linux") {
		mkdirSync(join(file, ".."), { recursive: true });
		writeFileSync(file, systemdUnit(env, t), { mode: 0o644 });
		for (const args of [["daemon-reload"], ["enable", UNIT], ["restart", UNIT]]) {
			const res = await exec([...systemctl(t), ...args]);
			if (res.code !== 0) throw new Error(`${[...systemctl(t), ...args].join(" ")} failed: ${res.stderr.trim() || res.stdout.trim()}`);
		}
		// A user unit stops when the person logs out unless lingering is on.
		if (!t.root) await exec(["loginctl", "enable-linger", t.user ?? ""]);
		return { file, logs };
	}
	throw new Error(`installing a service is not supported on ${t.platform} yet; run "yard runner start" in a terminal`);
}

export async function uninstallService(exec: HostExec, t: ServiceTarget = currentTarget()): Promise<string | null> {
	const file = serviceFile(t);
	if (!existsSync(file)) return null;
	if (t.platform === "darwin") {
		await exec(["launchctl", "bootout", domain(t), file]);
	} else if (t.platform === "linux") {
		await exec([...systemctl(t), "disable", "--now", UNIT]);
	}
	rmSync(file, { force: true });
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

export function statusCommand(t: ServiceTarget = currentTarget()): string[] {
	if (serviceManager(t) === "launchd") return ["launchctl", "print", `${domain(t)}/${serviceLabel}`];
	return [...systemctl(t), "show", UNIT, "--no-pager", `--property=${SYSTEMD_PROPERTIES.join(",")}`];
}

/** What the service manager knows about the service. Not loaded (and not running) when there is none. */
export async function serviceState(exec: HostExec, t: ServiceTarget = currentTarget()): Promise<ServiceState> {
	const manager = serviceManager(t);
	if (!manager) return NOT_LOADED;
	const res = await exec(statusCommand(t), { timeoutMs: 10_000 });
	// launchctl: 113 "Could not find service … in domain". systemctl show answers 0 with LoadState=not-found.
	if (res.code !== 0) return NOT_LOADED;
	if (manager === "systemd") return parseSystemctlShow(res.stdout);
	const state = parseLaunchctlPrint(res.stdout);
	// A LaunchAgent is started at every login, a LaunchDaemon at every boot (RunAtLoad), unless it was disabled.
	return { ...state, enabled: true };
}

export type ServiceAction = "start" | "stop" | "restart";

/**
 * The commands for one action. launchd has no "stop but keep loaded" for a job that is kept alive, so `stop`
 * unloads it (`bootout`); the plist stays, and `start` (or the next login or boot) loads it again.
 */
export function controlCommands(action: ServiceAction, loaded: boolean, t: ServiceTarget = currentTarget()): string[][] {
	if (serviceManager(t) === "systemd") return [[...systemctl(t), action, UNIT]];
	const job = `${domain(t)}/${serviceLabel}`;
	if (action === "stop") return loaded ? [["launchctl", "bootout", job]] : [];
	if (!loaded) return [["launchctl", "bootstrap", domain(t), serviceFile(t)]];
	return [action === "restart" ? ["launchctl", "kickstart", "-k", job] : ["launchctl", "kickstart", job]];
}

/** Starts, stops or restarts the installed service. Throws with what the service manager said when it refuses. */
export async function controlService(action: ServiceAction, exec: HostExec, t: ServiceTarget = currentTarget()): Promise<void> {
	if (!serviceManager(t)) throw new Error(`no service manager on ${t.platform}`);
	if (!existsSync(serviceFile(t))) throw new Error("no service is installed. Install one with: yard runner service install");
	const { loaded } = await serviceState(exec, t);
	for (const argv of controlCommands(action, loaded, t)) {
		const res = await exec(argv, { timeoutMs: 30_000 });
		if (res.code !== 0) throw new Error(`${argv.join(" ")} failed: ${res.stderr.trim() || res.stdout.trim() || `exit ${res.code}`}`);
	}
}

/** Restarts the installed service so it runs the executable that is on disk now. False when no service is installed. */
export async function restartService(exec: HostExec, t: ServiceTarget = currentTarget()): Promise<boolean> {
	if (!existsSync(serviceFile(t)) || !serviceManager(t)) return false;
	try {
		await controlService("restart", exec, t);
		return true;
	} catch {
		return false;
	}
}

/** The last `lines` lines the runner logged, from its log file (launchd) or the journal (systemd). */
export async function recentLogs(exec: HostExec, dataDir: string, t: ServiceTarget = currentTarget(), lines = 10): Promise<string[]> {
	if (serviceManager(t) === "launchd" && !existsSync(logFile(dataDir))) return [];
	const res = await exec(logsCommand(dataDir, t, { lines }), { timeoutMs: 10_000 });
	if (res.code !== 0) return [];
	return res.stdout.split("\n").filter((l) => l.trim() !== "" && !/^-- (No entries|Logs begin|Journal begins)/.test(l));
}
