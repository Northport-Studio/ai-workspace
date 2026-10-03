import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { HostExec } from "./exec.ts";

/**
 * Keeps the runner running across logins and reboots: a launchd job on
 * macOS, a systemd unit on Linux. Both start `yard runner start` with the
 * same data directory and settings the installing shell had.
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

const isRoot = () => process.platform !== "win32" && process.getuid?.() === 0;

/** Where Docker Desktop and Homebrew put their binaries; launchd and systemd jobs start with almost no PATH. */
const SERVICE_PATH = ["/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin", join(homedir(), ".docker", "bin")].join(":");

export const serviceLabel = "app.useyard.runner";

export function serviceFile(): string {
	if (process.platform === "darwin") {
		return isRoot() ? `/Library/LaunchDaemons/${serviceLabel}.plist` : join(homedir(), "Library", "LaunchAgents", `${serviceLabel}.plist`);
	}
	return isRoot() ? "/etc/systemd/system/yard-runner.service" : join(homedir(), ".config", "systemd", "user", "yard-runner.service");
}

export function logFile(dataDir: string): string {
	return join(dataDir, "logs", "runner.log");
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function envPairs(env: ServiceEnv): Record<string, string> {
	return {
		PATH: SERVICE_PATH,
		HOME: homedir(),
		RUNNER_DATA_DIR: env.dataDir,
		RUNNER_MODE: env.mode,
		RUNNER_POSIX_MODE: env.posixMode,
		RUNNER_BOX_IMAGE: env.boxImage,
		...env.extra,
	};
}

export function launchdPlist(env: ServiceEnv): string {
	const log = logFile(env.dataDir);
	const vars = Object.entries(envPairs(env))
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
	<key>KeepAlive</key>
	<true/>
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

export function systemdUnit(env: ServiceEnv): string {
	const vars = Object.entries(envPairs(env))
		.map(([k, v]) => `Environment=${k}=${v}`)
		.join("\n");
	const root = isRoot();
	return `[Unit]
Description=Yard runner
After=network-online.target${root ? " docker.service" : ""}
Wants=network-online.target

[Service]
Type=simple
${vars}
ExecStart=${env.argv.join(" ")} start
Restart=always
RestartSec=5

[Install]
WantedBy=${root ? "multi-user.target" : "default.target"}
`;
}

export interface ServiceOutcome {
	file: string;
	/** How to follow the runner's output. */
	logs: string;
}

export async function installService(env: ServiceEnv, exec: HostExec): Promise<ServiceOutcome> {
	const file = serviceFile();
	mkdirSync(join(env.dataDir, "logs"), { recursive: true });
	if (process.platform === "darwin") {
		mkdirSync(join(file, ".."), { recursive: true });
		// Replace a job that is already loaded so the new settings take.
		await exec(["launchctl", "bootout", domain(), file]);
		writeFileSync(file, launchdPlist(env), { mode: 0o644 });
		const res = await exec(["launchctl", "bootstrap", domain(), file]);
		if (res.code !== 0) throw new Error(`launchctl bootstrap failed: ${res.stderr.trim() || res.stdout.trim()}`);
		await exec(["launchctl", "kickstart", "-k", `${domain()}/${serviceLabel}`]);
		return { file, logs: `tail -f ${logFile(env.dataDir)}` };
	}
	if (process.platform === "linux") {
		mkdirSync(join(file, ".."), { recursive: true });
		writeFileSync(file, systemdUnit(env), { mode: 0o644 });
		const ctl = isRoot() ? ["systemctl"] : ["systemctl", "--user"];
		for (const args of [["daemon-reload"], ["enable", "yard-runner"], ["restart", "yard-runner"]]) {
			const res = await exec([...ctl, ...args]);
			if (res.code !== 0) throw new Error(`${[...ctl, ...args].join(" ")} failed: ${res.stderr.trim() || res.stdout.trim()}`);
		}
		// A user unit stops when the person logs out unless lingering is on.
		if (!isRoot()) await exec(["loginctl", "enable-linger", process.env.USER ?? ""]);
		return { file, logs: `journalctl ${isRoot() ? "" : "--user "}-u yard-runner -f`.replace("  ", " ") };
	}
	throw new Error(`installing a service is not supported on ${process.platform} yet; run "yard runner start" in a terminal`);
}

export async function uninstallService(exec: HostExec): Promise<string | null> {
	const file = serviceFile();
	if (!existsSync(file)) return null;
	if (process.platform === "darwin") {
		await exec(["launchctl", "bootout", domain(), file]);
	} else if (process.platform === "linux") {
		const ctl = isRoot() ? ["systemctl"] : ["systemctl", "--user"];
		await exec([...ctl, "disable", "--now", "yard-runner"]);
	}
	rmSync(file, { force: true });
	return file;
}

/** Restarts the installed service so it runs the executable that is on disk now. False when no service is installed. */
export async function restartService(exec: HostExec): Promise<boolean> {
	if (!existsSync(serviceFile())) return false;
	if (process.platform === "darwin") return (await exec(["launchctl", "kickstart", "-k", `${domain()}/${serviceLabel}`])).code === 0;
	if (process.platform === "linux") return (await exec([...(isRoot() ? ["systemctl"] : ["systemctl", "--user"]), "restart", "yard-runner"])).code === 0;
	return false;
}

/** launchd domain: the system for root, the logged-in user's GUI session otherwise. */
function domain(): string {
	return isRoot() ? "system" : `gui/${process.getuid?.() ?? 501}`;
}
