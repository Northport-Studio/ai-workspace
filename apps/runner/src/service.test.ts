import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { HostExec } from "./exec.ts";
import {
	controlCommands,
	controlService,
	ensureUserSession,
	EXIT_CONFIG,
	installedServices,
	installService,
	launchdPlist,
	logsCommand,
	NoUserSessionError,
	parseLaunchctlPrint,
	parseSystemctlShow,
	recentLogs,
	type ServiceTarget,
	serviceFile,
	serviceInstance,
	serviceState,
	statusCommand,
	systemdUnit,
	userBusEnv,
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
const linuxUser = (h = "/home/alex", runtimeBase?: string): ServiceTarget => ({ platform: "linux", root: false, uid: 1000, home: h, user: "alex", ...(runtimeBase ? { runtimeBase } : {}) });

/** A `/run/user` of the test's own, with (or without) uid 1000's user bus in it. */
const runtimeBase = (bus: boolean) => {
	const base = home();
	if (bus) {
		mkdirSync(join(base, "1000"), { recursive: true });
		writeFileSync(join(base, "1000", "bus"), "");
	}
	return base;
};

// What this machine's own session sets must not decide the tests.
const saved = { XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS };
beforeEach(() => {
	delete process.env.XDG_RUNTIME_DIR;
	delete process.env.DBUS_SESSION_BUS_ADDRESS;
});
afterEach(() => {
	for (const [k, v] of Object.entries(saved)) if (v !== undefined) process.env[k] = v;
});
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

describe("several runners on one machine: one service per data directory", () => {
	test("the default data directory keeps the names every install had, so updating one needs no migration", () => {
		expect(serviceInstance("/var/lib/yard", linuxRoot)).toEqual({ dataDir: "/var/lib/yard", unit: "yard-runner", label: "app.useyard.runner", isDefault: true });
		expect(serviceInstance("/Users/alex/.yard", macUser())).toMatchObject({ unit: "yard-runner", label: "app.useyard.runner", isDefault: true });
		expect(serviceFile(linuxRoot, serviceInstance("/var/lib/yard", linuxRoot))).toBe("/etc/systemd/system/yard-runner.service");
	});

	test("any other directory gets a unit and a label of its own, from its folder name", () => {
		const second = serviceInstance("/var/lib/yard/runner-2", linuxRoot);
		expect(second).toEqual({ dataDir: "/var/lib/yard/runner-2", unit: "yard-runner-runner-2", label: "app.useyard.runner.runner-2", isDefault: false });
		expect(serviceFile(linuxRoot, second)).toBe("/etc/systemd/system/yard-runner-runner-2.service");
		expect(serviceFile(macRoot, serviceInstance("/srv/Yard A", macRoot))).toBe("/Library/LaunchDaemons/app.useyard.runner.yard-a.plist");
		expect(statusCommand(linuxRoot, second).slice(0, 3)).toEqual(["systemctl", "show", "yard-runner-runner-2"]);
		expect(controlCommands("restart", true, linuxRoot, second)).toEqual([["systemctl", "restart", "yard-runner-runner-2"]]);
		expect(controlCommands("restart", true, macRoot, serviceInstance("/srv/b", macRoot))).toEqual([["launchctl", "kickstart", "-k", "system/app.useyard.runner.b"]]);
		expect(logsCommand("/var/lib/yard/runner-2", linuxRoot, { lines: 5 })).toEqual(["journalctl", "-u", "yard-runner-runner-2", "-n", "5", "--no-pager", "-o", "cat"]);
	});

	test("two directories with the same folder name get a short hash of the path", async () => {
		const h = home();
		const t = linuxUser(h, runtimeBase(true));
		const env = { mode: "docker", posixMode: "off", boxImage: "yard-box:latest", argv: ["/usr/local/bin/yard", "runner"], extra: {} };
		await installService({ ...env, dataDir: join(h, "a", "yard") }, fakeExec(() => ({})), t);
		const other = serviceInstance(join(h, "b", "yard"), t, installedServices(t));
		expect(other.unit).toMatch(/^yard-runner-yard-[0-9a-f]{6}$/);
		// The one installed is found again by its data directory.
		expect(serviceInstance(join(h, "a", "yard"), t, installedServices(t)).unit).toBe("yard-runner-yard");
	});

	test("each unit and plist carries its own data directory and name; the machine's runners are found from them", async () => {
		const h = home();
		const t = linuxUser(h, runtimeBase(true));
		const env = { mode: "docker", posixMode: "off", boxImage: "yard-box:latest", argv: ["/usr/local/bin/yard", "runner"], extra: {} };
		const exec = fakeExec(() => ({}));
		await installService({ ...env, dataDir: join(h, ".yard") }, exec, t);
		const a = join(h, "yard-a");
		await installService({ ...env, dataDir: a }, exec, t);
		expect(exec.ran.filter((a) => a[2] === "enable")).toEqual([
			["systemctl", "--user", "enable", "yard-runner"],
			["systemctl", "--user", "enable", "yard-runner-yard-a"],
		]);
		const unit = readFileSync(join(h, ".config/systemd/user/yard-runner-yard-a.service"), "utf8");
		expect(unit).toContain(`Environment=RUNNER_DATA_DIR=${a}`);
		expect(unit).toContain("Environment=YARD_SERVICE_NAME=yard-runner-yard-a");
		expect(unit).toContain(`Description=Yard runner (${a})`);
		expect(installedServices(t).map((s) => [s.instance.unit, s.instance.dataDir])).toEqual([
			["yard-runner", join(h, ".yard")],
			["yard-runner-yard-a", a],
		]);

		const mac = macUser(home());
		const plist = launchdPlist({ ...env, dataDir: a }, mac);
		expect(plist).toContain("<key>Label</key>\n\t<string>app.useyard.runner.yard-a</string>");
		await installService({ ...env, dataDir: a }, fakeExec(() => ({})), mac);
		expect(installedServices(mac).map((s) => s.instance.label)).toEqual(["app.useyard.runner.yard-a"]);
	});
});

describe("a user service from a shell without a login session (su - <user>)", () => {
	const env = { mode: "docker", posixMode: "off", boxImage: "yard-box:latest", argv: ["/home/alex/.yard/bin/yard", "runner"], extra: {} };
	const lingerOff = (argv: string[]) => (argv[1] === "show-user" ? { stdout: "Linger=no\n" } : {});
	const lingerOn = (argv: string[]) => (argv[1] === "show-user" ? { stdout: "Linger=yes\n" } : {});

	test("linger is turned on before any systemctl --user call, without a polkit prompt", async () => {
		const h = home();
		const t = linuxUser(h, runtimeBase(true));
		const exec = fakeExec(lingerOff);
		await installService({ ...env, dataDir: join(h, ".yard") }, exec, t);
		const linger = exec.ran.findIndex((a) => a.includes("enable-linger"));
		const reload = exec.ran.findIndex((a) => a.includes("daemon-reload"));
		expect(exec.ran[linger]).toEqual(["loginctl", "--no-ask-password", "enable-linger", "alex"]);
		expect(linger).toBeGreaterThan(-1);
		expect(linger).toBeLessThan(reload);
	});

	test("linger already on: loginctl enable-linger is not run at all (no pkttyagent error)", async () => {
		const h = home();
		const exec = fakeExec(lingerOn);
		await installService({ ...env, dataDir: join(h, ".yard") }, exec, linuxUser(h, runtimeBase(true)));
		expect(exec.ran.some((a) => a.includes("enable-linger"))).toBe(false);
	});

	test("no XDG_RUNTIME_DIR, but the user bus exists: every systemctl --user call is pointed at it", async () => {
		const h = home();
		const base = runtimeBase(true);
		const t = linuxUser(h, base);
		expect(userBusEnv(t)).toEqual({ XDG_RUNTIME_DIR: join(base, "1000") });
		expect(userBusEnv(t, { XDG_RUNTIME_DIR: "/run/user/1000" })).toEqual({});
		const envs: (Record<string, string> | undefined)[] = [];
		const exec = (async (argv: string[], options?: { env?: Record<string, string> }) => {
			if (argv[0] === "systemctl") envs.push(options?.env);
			return { code: 0, stdout: lingerOn(argv).stdout ?? "", stderr: "" };
		}) as HostExec;
		await installService({ ...env, dataDir: join(h, ".yard") }, exec, t);
		expect(envs).toHaveLength(3);
		for (const e of envs) expect(e).toEqual({ XDG_RUNTIME_DIR: join(base, "1000") });
	});

	test("no bus and linger refused: one clear error naming the account, and nothing else is tried", async () => {
		const h = home();
		const exec = fakeExec((argv) => (argv.includes("enable-linger") ? { code: 1, stderr: "Could not enable linger: Access denied" } : lingerOff(argv)));
		const t = linuxUser(h, runtimeBase(false));
		const error = await installService({ ...env, dataDir: join(h, ".yard") }, exec, t).catch((e) => e);
		expect(error).toBeInstanceOf(NoUserSessionError);
		expect((error as NoUserSessionError).message).toBe("no systemd user session for alex (this shell came from su)");
		expect((error as NoUserSessionError).raw).toContain("Access denied");
		expect(exec.ran.some((a) => a[0] === "systemctl")).toBe(false);
		expect(await ensureUserSession(exec, t, { waitMs: 0 })).toMatchObject({ ok: false, linger: false });
	});
});
