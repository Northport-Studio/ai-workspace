import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HostExec } from "./exec.ts";
import {
	controlCommands,
	controlService,
	EXIT_CONFIG,
	launchdPlist,
	logsCommand,
	parseLaunchctlPrint,
	parseSystemctlShow,
	recentLogs,
	type ServiceTarget,
	serviceFile,
	serviceState,
	statusCommand,
	systemdUnit,
} from "./service.ts";

/**
 * The service commands are built for, and their output parsed from, launchctl (macOS) and systemctl (Linux). The
 * fixtures are what those print: `launchctl print gui/501/app.useyard.runner` and
 * `systemctl --user show yard-runner --property=…`.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "__fixtures__", "service", name), "utf8");

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const home = () => {
	const dir = mkdtempSync(join(tmpdir(), "yard-service-"));
	dirs.push(dir);
	return dir;
};

const macUser = (h = "/Users/alex"): ServiceTarget => ({ platform: "darwin", root: false, uid: 501, home: h, user: "alex" });
const macRoot: ServiceTarget = { platform: "darwin", root: true, uid: 0, home: "/var/root" };
const linuxUser = (h = "/home/alex"): ServiceTarget => ({ platform: "linux", root: false, uid: 1000, home: h, user: "alex" });
const linuxRoot: ServiceTarget = { platform: "linux", root: true, uid: 0, home: "/root" };

/** A stand-in for launchctl/systemctl: answers by the command, records what was run. */
function fakeExec(answers: (argv: string[]) => { code?: number; stdout?: string; stderr?: string }): HostExec & { ran: string[][] } {
	const ran: string[][] = [];
	const exec = (async (argv: string[]) => {
		ran.push(argv);
		const a = answers(argv);
		return { code: a.code ?? 0, stdout: a.stdout ?? "", stderr: a.stderr ?? "" };
	}) as HostExec & { ran: string[][] };
	exec.ran = ran;
	return exec;
}

const installed = (t: ServiceTarget) => {
	mkdirSync(dirname(serviceFile(t)), { recursive: true });
	writeFileSync(serviceFile(t), "");
};

describe("reading the service manager", () => {
	test("launchctl print: a running job, its pid and runs; nested blocks are not read as the job's own keys", () => {
		expect(parseLaunchctlPrint(fixture("launchctl-print-running.txt"))).toEqual({ loaded: true, running: true, pid: 48213, since: null, enabled: null, lastExitCode: 75, restarts: 2, state: "running" });
	});

	test("launchctl print: a loaded job that exited has no pid", () => {
		expect(parseLaunchctlPrint(fixture("launchctl-print-stopped.txt"))).toMatchObject({ loaded: true, running: false, pid: null, lastExitCode: EXIT_CONFIG, state: "not running" });
	});

	test("systemctl show: running, enabled, with its start time and restarts", () => {
		expect(parseSystemctlShow(fixture("systemctl-show-running.txt"))).toEqual({ loaded: true, running: true, pid: 91234, since: "Sat 2026-10-03 09:58:12 UTC", enabled: true, lastExitCode: 0, restarts: 1, state: "active (running)" });
	});

	test("systemctl show: waiting to be restarted, and a unit that does not exist", () => {
		expect(parseSystemctlShow(fixture("systemctl-show-failed.txt"))).toMatchObject({ loaded: true, running: false, pid: null, since: null, lastExitCode: EXIT_CONFIG, state: "activating (auto-restart)" });
		expect(parseSystemctlShow(fixture("systemctl-show-not-found.txt"))).toMatchObject({ loaded: false, running: false, pid: null, state: "not-found" });
	});

	test("serviceState asks the right manager in the right domain; launchctl's 'could not find service' is not loaded", async () => {
		const mac = fakeExec((argv) => (argv[1] === "print" ? { code: 113, stderr: fixture("launchctl-print-not-found.txt") } : {}));
		expect(await serviceState(mac, macUser())).toMatchObject({ loaded: false, running: false });
		expect(mac.ran).toEqual([["launchctl", "print", "gui/501/app.useyard.runner"]]);

		const daemon = fakeExec(() => ({ stdout: fixture("launchctl-print-running.txt") }));
		expect(await serviceState(daemon, macRoot)).toMatchObject({ running: true, pid: 48213, enabled: true });
		expect(daemon.ran[0]).toEqual(["launchctl", "print", "system/app.useyard.runner"]);

		const user = fakeExec(() => ({ stdout: fixture("systemctl-show-running.txt") }));
		expect(await serviceState(user, linuxUser())).toMatchObject({ running: true, pid: 91234 });
		expect(user.ran[0]!.slice(0, 4)).toEqual(["systemctl", "--user", "show", "yard-runner"]);
		expect(statusCommand(linuxRoot).slice(0, 3)).toEqual(["systemctl", "show", "yard-runner"]);
		expect(statusCommand(linuxRoot).at(-1)).toBe("--property=LoadState,ActiveState,SubState,MainPID,ExecMainStartTimestamp,UnitFileState,ExecMainStatus,NRestarts,Result");
	});
});

describe("controlling the service", () => {
	test("launchd: start loads an unloaded job, restart kicks a loaded one, stop unloads it", () => {
		const t = macUser();
		expect(controlCommands("start", false, t)).toEqual([["launchctl", "bootstrap", "gui/501", "/Users/alex/Library/LaunchAgents/app.useyard.runner.plist"]]);
		expect(controlCommands("start", true, t)).toEqual([["launchctl", "kickstart", "gui/501/app.useyard.runner"]]);
		expect(controlCommands("restart", true, t)).toEqual([["launchctl", "kickstart", "-k", "gui/501/app.useyard.runner"]]);
		expect(controlCommands("stop", true, t)).toEqual([["launchctl", "bootout", "gui/501/app.useyard.runner"]]);
		expect(controlCommands("stop", false, t)).toEqual([]);
		expect(controlCommands("restart", false, macRoot)).toEqual([["launchctl", "bootstrap", "system", "/Library/LaunchDaemons/app.useyard.runner.plist"]]);
	});

	test("systemd: the same verbs, on the user or the system manager", () => {
		for (const action of ["start", "stop", "restart"] as const) {
			expect(controlCommands(action, true, linuxUser())).toEqual([["systemctl", "--user", action, "yard-runner"]]);
			expect(controlCommands(action, false, linuxRoot)).toEqual([["systemctl", action, "yard-runner"]]);
		}
		expect(serviceFile(linuxRoot)).toBe("/etc/systemd/system/yard-runner.service");
		expect(serviceFile(linuxUser())).toBe("/home/alex/.config/systemd/user/yard-runner.service");
	});

	test("controlService checks what is loaded first, and reports a refusal with the manager's words", async () => {
		const t = macUser(home());
		expect(controlService("start", fakeExec(() => ({})), t)).rejects.toThrow("no service is installed");
		installed(t);
		const exec = fakeExec((argv) => (argv[1] === "print" ? { code: 113 } : {}));
		await controlService("start", exec, t);
		expect(exec.ran.map((a) => a.slice(0, 2).join(" "))).toEqual(["launchctl print", "launchctl bootstrap"]);

		const refused = fakeExec((argv) => (argv[1] === "print" ? { stdout: fixture("launchctl-print-running.txt") } : { code: 1, stderr: "Boot-out failed: 1: Operation not permitted" }));
		expect(controlService("stop", refused, t)).rejects.toThrow("Operation not permitted");
	});

	test("logs: the launchd job's log file, or the unit's journal", async () => {
		expect(logsCommand("/Users/alex/.yard", macUser(), { follow: true, lines: 20 })).toEqual(["tail", "-n", "20", "-f", "/Users/alex/.yard/logs/runner.log"]);
		expect(logsCommand("/var/lib/yard", linuxRoot, { lines: 5 })).toEqual(["journalctl", "-u", "yard-runner", "-n", "5", "--no-pager", "-o", "cat"]);
		expect(logsCommand("/home/alex/.yard", linuxUser(), { follow: true })).toEqual(["journalctl", "--user", "-u", "yard-runner", "-n", "50", "--no-pager", "-o", "cat", "-f"]);
		const journal = fakeExec(() => ({ stdout: '-- No entries --\n{"level":"info","tag":"link_connected"}\n\n' }));
		expect(await recentLogs(journal, "/home/alex/.yard", linuxUser(), 3)).toEqual(['{"level":"info","tag":"link_connected"}']);
	});
});

describe("what gets installed", () => {
	const env = { dataDir: "/Users/alex/.yard", mode: "docker", posixMode: "off", boxImage: "yard-box:latest", argv: ["/Users/alex/.yard/bin/yard", "runner"], extra: {} };

	test("launchd keeps the job alive after a crash or an update, not after a clean stop or a refused token", () => {
		const plist = launchdPlist(env, macUser());
		expect(plist).toContain("<key>KeepAlive</key>\n\t<dict>\n\t\t<key>SuccessfulExit</key>\n\t\t<false/>");
		expect(plist).toContain("<key>YARD_SERVICE</key>\n\t\t<string>launchd</string>");
		expect(plist).toContain("<string>/Users/alex/.yard/logs/runner.log</string>");
	});

	test("systemd restarts it, except on the exit that says restarting will not help", () => {
		const unit = systemdUnit({ ...env, dataDir: "/var/lib/yard" }, linuxRoot);
		expect(unit).toContain(`RestartPreventExitStatus=${EXIT_CONFIG}`);
		expect(unit).toContain("Environment=YARD_SERVICE=systemd");
		expect(unit).toContain("After=network-online.target docker.service");
		expect(unit).toContain("WantedBy=multi-user.target");
		expect(systemdUnit(env, linuxUser())).toContain("WantedBy=default.target");
	});

	test("systemd runs it ahead of the boxes; only root may raise its priority", () => {
		const root = systemdUnit({ ...env, dataDir: "/var/lib/yard" }, linuxRoot);
		expect(root).toContain("\nCPUWeight=200\n");
		expect(root).toContain("\nIOWeight=200\n");
		expect(root).toContain("\nNice=-5\n");
		const user = systemdUnit(env, linuxUser());
		expect(user).toContain("\nCPUWeight=200\n");
		expect(user).not.toContain("Nice=");
	});
});
