/** `yard runner service …` and `yard runner list`: the background service that keeps a computer serving Yard. */
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { loadConfig, type RunnerConfig } from "../config.ts";
import { hostCwd, hostExec, resolveProgram } from "../exec.ts";
import { otherInstance, readRuntimeStatus, runningInstance } from "../instance-lock.ts";
import { loadPersistedConfig } from "../persist.ts";
import {
	controlService,
	currentTarget,
	findInstance,
	installedServices,
	installService,
	logFile,
	logsCommand,
	NoUserSessionError,
	recentLogs,
	type ServiceAction,
	serviceExtraEnv,
	serviceFile,
	type ServiceInstance,
	serviceKind,
	serviceManager,
	serviceName,
	serviceState,
	uninstallService,
	userBusEnv,
} from "../service.ts";
import { detailLine, failureCause, nextLine, noUserSessionLines, stepLine } from "../setup-steps.ts";
import { dataDirFlag, fail, failStep, pause, say, selfArgv, verbose, waitFor, when } from "./runner-shared.ts";
import { alreadyRunning, linkLine } from "./start.ts";
import { arg, has } from "./util.ts";

/** The commands to look after a runner's service, with `--data-dir` when it is not the default one. */
function manageLines(config: RunnerConfig): string[] {
	const d = dataDirFlag(config.dataDir);
	const lines = [`  status: yard runner service status${d} · logs: yard runner service logs -f${d} · settings: yard runner config show${d}`];
	const all = installedServices();
	if (all.length > 1) lines.push(`  this machine runs ${all.length} computers: ${all.map((s) => s.instance.dataDir).join(", ")} (yard runner list)`);
	return lines;
}

/**
 * Installs, enables and starts the data directory's service, then follows it until the runner is online or has
 * failed (unless `--no-wait`). Refuses on a machine that is not enrolled: that service would only exit with code 78.
 */
export async function service(config: RunnerConfig, options: { guided?: boolean } = {}): Promise<number> {
	const d = dataDirFlag(config.dataDir);
	if (!config.apiUrl || !config.token) {
		if (options.guided) failStep("Service", "not enrolled", [], `yard runner up --token <token>${d}`);
		else {
			fail("not enrolled yet: the service would only stop again at once.");
			fail(`Run: yard runner up --token <token>${d}`);
		}
		return 1;
	}
	const extra = serviceExtraEnv(process.env);
	const t = currentTarget();
	const inst = findInstance(config.dataDir, t);
	const since = new Date();
	const logOffset = logSize(config.dataDir);
	try {
		await installService({ dataDir: config.dataDir, mode: config.mode, posixMode: config.posixMode, boxImage: config.boxImage, argv: selfArgv(), extra }, hostExec, t, inst);
	} catch (err) {
		if (err instanceof NoUserSessionError) {
			// A shell from `su`: no user manager, and linger could not be turned on from here. Root can.
			const details = [...noUserSessionLines(err.user), ...(verbose() && err.raw ? [`(${err.raw})`] : [])];
			if (options.guided) failStep("Service", err.message, details, `run "loginctl enable-linger ${err.user}" as root, then "yard runner up${d}"`);
			else {
				fail(err.message);
				for (const line of details) fail(`  ${line}`);
			}
			return 1;
		}
		const message = err instanceof Error ? err.message : String(err);
		if (options.guided) failStep("Service", message, [], `fix that, then run "yard runner up${d}" (or add --no-service to run it in this terminal)`);
		else fail(message);
		return 1;
	}
	const name = serviceName(inst, t);
	if (options.guided) say(stepLine("Service", "done", `${name} installed, enabled at ${t.root || t.platform === "linux" ? "boot" : "login"}, started`));
	else say(`service ${name} installed (${serviceFile(t, inst)}), enabled at ${t.root || t.platform === "linux" ? "boot" : "login"}, started.`);
	if (has("no-wait")) {
		say(`It starts now and after every reboot. Check on it with: yard runner service status${d}`);
		return 0;
	}
	const code = await followService(config, inst, { since, logOffset });
	if (code === 0) {
		say(options.guided ? "Setup complete. This computer shows as online under Yard → Computers." : "This computer is online.");
		for (const line of manageLines(config)) say(line);
	}
	return code;
}

/** Size of the launchd log file, so following it starts after what was there. */
function logSize(dataDir: string): number {
	try {
		return Bun.file(logFile(dataDir)).size;
	} catch {
		return 0;
	}
}

/** systemd's own lines about the unit (`Stopping yard-runner.service…`, `Consumed 1.161s CPU time`), not the runner's. */
function isServiceManagerLine(line: string): boolean {
	return /^-- (No entries|Logs begin|Journal begins)/.test(line) || /^(Stopping|Stopped|Starting|Started) yard-runner/.test(line) || /^yard-runner[\w.-]*\.service: /.test(line);
}

/** A runner log line for a person: its tag and what it says, not the JSON. */
function readableLog(line: string): string {
	try {
		const { t: _t, level, tag, ...rest } = JSON.parse(line) as Record<string, unknown>;
		const text = Object.entries(rest)
			.map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
			.join(" ");
		const out = `${level === "info" ? "" : `${level} `}${tag}${text ? ` ${text}` : ""}`;
		return out.length > 200 ? `${out.slice(0, 200)}…` : out;
	} catch {
		return line.length > 200 ? `${line.slice(0, 200)}…` : line;
	}
}

/**
 * The "Online" step: prints the service's new log lines as they come and waits until the runner it started reports a
 * connection (`runner.status.json`), the service fails, or `--wait` seconds (90) pass. Ctrl-C stops only the
 * following. 0 when online.
 */
async function followService(config: RunnerConfig, inst: ServiceInstance, from: { since: Date; logOffset: number }): Promise<number> {
	const t = currentTarget();
	const d = dataDirFlag(config.dataDir);
	const waitSeconds = Math.max(5, Number(arg("wait") ?? 90) || 90);
	say(stepLine("Online", "waiting", "waiting for this computer to connect"));
	const argv = serviceManager(t) === "systemd" ? logsCommand(config.dataDir, t, { follow: true, since: from.since }, inst) : serviceManager(t) === "schtasks" ? logsCommand(config.dataDir, t, { follow: true, lines: 0 }, inst) : ["tail", "-c", `+${from.logOffset + 1}`, "-F", logFile(config.dataDir)];
	// The runner's own lines since the restart: shown only when it does not come online (or with --verbose).
	const seen: string[] = [];
	let follower: ReturnType<typeof Bun.spawn> | null = null;
	try {
		const program = resolveProgram(argv[0]!);
		if (program) follower = Bun.spawn([program, ...argv.slice(1)], { cwd: hostCwd(), env: { ...process.env, ...userBusEnv(t) }, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
		const out = follower?.stdout as ReadableStream<Uint8Array> | undefined;
		if (out)
			void (async () => {
				const decoder = new TextDecoder();
				let rest = "";
				for await (const chunk of out) {
					const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
					rest = lines.pop() ?? "";
					for (const line of lines) {
						if (!line.trim() || isServiceManagerLine(line)) continue;
						seen.push(line);
						if (verbose()) say(detailLine(readableLog(line)));
					}
				}
			})().catch(() => {});
	} catch {
		// No journalctl or tail: the state is still followed, only without log lines.
	}
	let interrupted = false;
	const onInterrupt = () => {
		interrupted = true;
	};
	process.on("SIGINT", onInterrupt);
	const started = Date.now();
	let seenRunning = false;
	let outcome: "online" | "failed" | "timeout" | "interrupted" = "timeout";
	let state = await serviceState(hostExec, t, inst);
	let runnerId: string | null = null;
	try {
		while (Date.now() - started < waitSeconds * 1000) {
			if (interrupted) {
				outcome = "interrupted";
				break;
			}
			state = await serviceState(hostExec, t, inst);
			const runtime = readRuntimeStatus(config.dataDir);
			// The runner this start made: the service's own pid, or where the service manager gives none (schtasks), the runner
			// holding the data directory that started after this command did.
			const ours = !!runtime && (state.pid !== null ? runtime.pid === state.pid : runningInstance(config.dataDir) === runtime.pid && Date.parse(runtime.startedAt) >= from.since.getTime() - 5_000);
			if (state.running && runtime && ours && runtime.connected && runtime.runnerId) {
				runnerId = runtime.runnerId;
				outcome = "online";
				break;
			}
			if (state.running) seenRunning = true;
			// Stopped after it ran (launchd leaves a refused token at exit 0), failed, or waiting to be restarted after a crash.
			else if (/failed|auto-restart/.test(state.state) || (state.lastExitCode !== null && state.lastExitCode !== 0) || (seenRunning && Date.now() - started > 3_000) || Date.now() - started > 15_000) {
				outcome = "failed";
				break;
			}
			await pause(500);
		}
	} finally {
		process.off("SIGINT", onInterrupt);
		await pause(300);
		follower?.kill();
	}
	if (outcome === "online") {
		say(stepLine("Online", "done", `connected to ${config.apiUrl} as ${runnerId}`));
		return 0;
	}
	if (outcome === "interrupted") {
		say("");
		say("Stopped following. The service keeps running in the background.");
		say(`  status: yard runner service status${d} · logs: yard runner service logs -f${d}`);
		return 130;
	}
	const logs = await recentLogs(hostExec, config.dataDir, t, 30, inst);
	const failure = failureCause({ exitCode: state.lastExitCode, logs, timedOut: outcome === "timeout", waitSeconds, dataDirFlag: d });
	// What it logged since the restart, else the journal's last lines; systemd's own unit messages left out either way.
	const shown = (seen.length ? seen : logs).filter((line) => !isServiceManagerLine(line)).slice(-20);
	fail(stepLine("Online", "failed", "this computer did not come online"));
	fail(detailLine(`why: ${failure.cause}`));
	if (shown.length && !verbose()) {
		fail(detailLine("last log lines:"));
		for (const line of shown) fail(detailLine(`  ${readableLog(line)}`));
	}
	fail(nextLine(failure.fix, failure.code ?? null));
	return 1;
}

/** `yard runner list`: every runner service on this machine, its data directory and state. */
export async function listCommand(): Promise<number> {
	const t = currentTarget();
	if (!serviceManager(t)) {
		say(`There are no background services on ${process.platform}.`);
		return 0;
	}
	const rows = [];
	for (const { instance, file } of installedServices(t)) {
		const state = await serviceState(hostExec, t, instance);
		const runtime = readRuntimeStatus(instance.dataDir);
		const saved = loadPersistedConfig(instance.dataDir);
		rows.push({
			dataDir: instance.dataDir,
			service: serviceName(instance, t),
			file,
			state: state.running ? "running" : state.state,
			enabled: state.enabled,
			link: runtime && state.running && runtime.pid === state.pid ? `${runtime.connected ? `connected as ${runtime.runnerId}` : "not connected"}${runtime.updatePending ? " · update waits until idle" : ""}` : null,
			apiUrl: saved?.apiUrl ?? null,
			enrolled: !!saved?.token,
		});
	}
	if (has("json")) {
		say(JSON.stringify(rows, null, 2));
		return 0;
	}
	if (!rows.length) {
		say(`No Yard service is installed on this machine (${serviceKind(t)}). Set one up with: yard runner up --token <token>`);
		return 0;
	}
	say(`${rows.length} computer${rows.length === 1 ? "" : "s"} on this machine (${serviceKind(t)}):`);
	for (const r of rows) {
		say(`  ${r.dataDir}`);
		say(`    service ${r.service} · ${r.state}${r.enabled ? " · enabled" : ""}${r.link ? ` · ${r.link}` : ""}${r.enrolled ? "" : " · not enrolled"}`);
		say(`    manage: yard runner service status|logs|restart${dataDirFlag(r.dataDir)}`);
	}
	return 0;
}

/** When a process started, from `ps` (launchd does not say). */
async function processStart(pid: number): Promise<string | null> {
	const res = await hostExec(["ps", "-o", "lstart=", "-p", String(pid)], { timeoutMs: 5_000 });
	const text = res.stdout.trim();
	if (res.code !== 0 || !text) return null;
	const t = Date.parse(text);
	return Number.isFinite(t) ? new Date(t).toISOString() : text;
}

/** `yard runner service status`: the service manager's view, the runner's own (its link), and its last log lines. */
async function serviceStatusCommand(config: RunnerConfig): Promise<number> {
	const t = currentTarget();
	const inst = findInstance(config.dataDir, t);
	const d = dataDirFlag(config.dataDir);
	const manager = serviceManager(t);
	const file = serviceFile(t, inst);
	const installed = manager !== null && existsSync(file);
	const state = installed ? await serviceState(hostExec, t, inst) : null;
	const holder = runningInstance(config.dataDir);
	const runtime = readRuntimeStatus(config.dataDir);
	const lines = Number(arg("lines") ?? arg("n") ?? 10);
	const logs = installed ? await recentLogs(hostExec, config.dataDir, t, Number.isFinite(lines) ? lines : 10, inst) : [];
	const since = state?.pid ? (runtime?.pid === state.pid ? runtime.startedAt : (state.since ?? (await processStart(state.pid)))) : null;
	/** The service process is up, but a runner started in a terminal holds the machine: it waits for that one. */
	const waiting = !!(state?.running && holder !== null && holder !== state.pid);
	const logTarget = manager === "systemd" ? logsCommand(config.dataDir, t, { follow: true }, inst).join(" ") : logFile(config.dataDir);
	const report = {
		manager,
		name: manager ? serviceName(inst, t) : null,
		dataDir: config.dataDir,
		kind: manager ? serviceKind(t) : null,
		installed,
		file: installed ? file : null,
		loaded: state?.loaded ?? false,
		running: state?.running ?? false,
		pid: state?.pid ?? null,
		since,
		enabled: state?.enabled ?? null,
		state: state?.state ?? null,
		lastExitCode: state?.lastExitCode ?? null,
		restarts: state?.restarts ?? null,
		waitingFor: waiting ? holder : null,
		terminalRunner: holder !== null && holder !== state?.pid ? holder : null,
		link: runtime ? { connected: runtime.connected, apiUrl: runtime.apiUrl, runnerId: runtime.runnerId, since: runtime.changedAt, pid: runtime.pid, updatePending: runtime.updatePending === true } : null,
		log: logTarget,
		recentLogs: logs,
	};
	if (has("json")) {
		say(JSON.stringify(report, null, 2));
		return report.running ? 0 : 3;
	}
	if (!manager) {
		say(`There is no background service on ${process.platform}: run Yard in a terminal with: yard runner start`);
		if (holder !== null) say(`Yard is running on this machine (pid ${holder}).`);
		return 3;
	}
	say(`Background service ${serviceName(inst, t)} (${serviceKind(t)}) for ${config.dataDir}`);
	if (!installed) {
		say(`  installed  no. Install it with: yard runner service install${d}`);
		if (holder !== null) say(`  Yard is running in a terminal (pid ${holder})${runtime ? `, ${linkLine(runtime)}` : ""}`);
		return 3;
	}
	say(`  installed  ${file}${state?.enabled === true ? (manager === "launchd" ? ` · starts at ${t.root ? "boot" : "login"}` : " · enabled, starts at boot") : state?.enabled === false ? " · disabled" : ""}`);
	if (state?.running) say(`  state      running · pid ${state.pid}${since ? ` · since ${when(since)}` : ""}${state.restarts ? ` · ${manager === "launchd" ? `${state.restarts} run${state.restarts === 1 ? "" : "s"}` : `${state.restarts} restart${state.restarts === 1 ? "" : "s"}`}` : ""}`);
	else say(`  state      ${state?.loaded ? state.state : "stopped (not loaded)"}${state?.lastExitCode ? ` · last exit code ${state.lastExitCode}` : ""}`);
	if (waiting) say(`  waiting    Yard started in a terminal (pid ${holder}) holds this machine; the service takes over when it stops`);
	else if (!state?.running && holder !== null) say(`  note       Yard is running in a terminal (pid ${holder})`);
	if (runtime) say(`  link       ${runtime.pid === state?.pid || !state?.running ? "" : `(the one in a terminal) `}${linkLine(runtime)}`);
	else if (state?.running && !waiting) say("  link       unknown (this version writes no status)");
	say(`  log        ${manager === "launchd" ? logTarget : `the journal (${logsCommand(config.dataDir, t, { follow: true }, inst).slice(0, 4).join(" ")})`} · follow: yard runner service logs -f${d}`);
	if (logs.length) {
		say("");
		say("Recent log lines:");
		for (const line of logs) say(`  ${line.length > 220 ? `${line.slice(0, 220)}…` : line}`);
	}
	return state?.running ? 0 : 3;
}

/** `yard runner service start | stop | restart`. */
export async function serviceControlCommand(config: RunnerConfig, action: ServiceAction): Promise<number> {
	const t = currentTarget();
	const inst = findInstance(config.dataDir, t);
	const d = dataDirFlag(config.dataDir);
	const manager = serviceManager(t);
	if (!manager) {
		fail(`there is no background service on ${process.platform}: run Yard in a terminal with: yard runner start`);
		return 1;
	}
	if (!existsSync(serviceFile(t, inst))) {
		fail(`no background service is installed for ${config.dataDir}. Install one with: yard runner service install${d} (or: yard runner up${d})`);
		return 1;
	}
	if (action !== "stop" && (!config.apiUrl || !config.token)) {
		fail(`not enrolled yet: the service would only stop again at once. Run: yard runner up --token <token>${d}`);
		return 1;
	}
	const before = await serviceState(hostExec, t, inst);
	const holder = otherInstance(config.dataDir);
	// Windows' scheduled task stays "Running" while its restart loop has no runner (one that keeps exiting, or an older
	// one left waiting on a lock): Start then restarts it rather than saying it runs and doing nothing.
	if (action === "start" && before.running && holder === null && manager === "schtasks") action = "restart";
	if (action === "start" && before.running) {
		say(`the background service is already running (pid ${before.pid}). Restart it with: yard runner service restart${d}`);
		return 0;
	}
	if (action === "stop" && !before.running) {
		say("the background service is not running");
		return 0;
	}
	if (action !== "stop" && holder !== null && holder !== before.pid) {
		// The service would start, find this machine taken and wait: say so instead of looking like it started.
		alreadyRunning(holder, null, readRuntimeStatus(config.dataDir));
		say(`The background service would only wait for it. Stop that one first, then: yard runner service start${d}`);
		return 0;
	}
	const since = new Date();
	const logOffset = logSize(config.dataDir);
	try {
		await controlService(action, hostExec, t, inst);
	} catch (err) {
		fail(err instanceof Error ? err.message : String(err));
		return 1;
	}
	if (action === "stop") {
		const gone = await waitFor(async () => !(await serviceState(hostExec, t, inst)).running && runningInstance(config.dataDir) !== before.pid, 20_000);
		if (!gone) {
			fail(`asked the service to stop, but pid ${before.pid} is still running. Look at: yard runner service status${d}`);
			return 1;
		}
		say(`stopped the background service (pid ${before.pid}).`);
		say(manager === "launchd" ? `It starts again at the next ${t.root ? "boot" : "login"}, or with: yard runner service start${d}. To remove it: yard runner service uninstall${d}` : `It starts again at boot, or with: yard runner service start${d}. To remove it: yard runner service uninstall${d}`);
		return 0;
	}
	let now = before;
	const up = await waitFor(async () => {
		now = await serviceState(hostExec, t, inst);
		// schtasks knows no pid: its task running again after the restart is all it says.
		return now.running && (action === "start" || now.pid === null || now.pid !== before.pid);
	}, 20_000);
	if (!up) {
		fail(`the service did not come up (${now.state}${now.lastExitCode ? `, last exit code ${now.lastExitCode}` : ""}). Look at: yard runner service logs${d}`);
		return 1;
	}
	say(`${action === "start" ? "started" : "restarted"} the background service (pid ${now.pid}).`);
	if (has("no-wait")) {
		say(`Status: yard runner service status${d}`);
		return 0;
	}
	const code = await followService(config, inst, { since, logOffset });
	if (code === 0) say("This computer is online.");
	return code;
}

/** The last `lines` lines of a log file, then (with `follow`) what is appended to it, until interrupted. */
async function printLogFile(file: string, lines: number, follow: boolean): Promise<number> {
	const text = readFileSync(file, "utf8");
	const tail = text.split("\n").filter((line, i, all) => line !== "" || i < all.length - 1);
	for (const line of tail.slice(-lines)) say(line);
	if (!follow) return 0;
	let offset = Buffer.byteLength(text);
	for (;;) {
		await pause(1000);
		const size = existsSync(file) ? statSync(file).size : 0;
		// Started again past 10 MB (`runner.log.1`): read the new file from its start.
		if (size < offset) offset = 0;
		if (size === offset) continue;
		const fd = openSync(file, "r");
		try {
			const chunk = Buffer.alloc(size - offset);
			readSync(fd, chunk, 0, chunk.length, offset);
			process.stdout.write(chunk);
			offset = size;
		} finally {
			closeSync(fd);
		}
	}
}

/** `yard runner service logs [-f] [-n <lines>]`: the log, in this terminal. */
async function serviceLogsCommand(config: RunnerConfig): Promise<number> {
	const t = currentTarget();
	const inst = findInstance(config.dataDir, t);
	const lines = Number(arg("lines") ?? arg("n") ?? 50);
	const follow = has("follow") || process.argv.includes("-f");
	// No service: a runner started in a terminal keeps its own log file (`logToFile`), read here without tail or PowerShell.
	if (!serviceManager(t) || !existsSync(serviceFile(t, inst))) {
		if (existsSync(logFile(config.dataDir))) return printLogFile(logFile(config.dataDir), Number.isFinite(lines) ? lines : 50, follow);
		if (serviceManager(t)) {
			say(`no service is installed and no log yet at ${logFile(config.dataDir)}. Yard started with yard runner start writes it.`);
			return 0;
		}
	}
	if (!serviceManager(t)) {
		fail(`there is no background service on ${process.platform}`);
		return 1;
	}
	if (serviceManager(t) === "launchd" && !existsSync(logFile(config.dataDir))) {
		say(`no log yet at ${logFile(config.dataDir)}`);
		return 0;
	}
	const argv = logsCommand(config.dataDir, t, { follow, lines: Number.isFinite(lines) ? lines : 50 }, inst);
	if (!Bun.which(argv[0] ?? "")) {
		fail(`${argv[0]} is not installed here, so the service's log cannot be read from this shell (a container without systemd has none).`);
		say("  In a container, read the container's output from the host: docker logs <container>");
		say("  (on Coolify, the application's Logs tab shows the same), or use the host's log viewer.");
		return 1;
	}
	try {
		const proc = Bun.spawn(argv, { stdin: "inherit", stdout: "inherit", stderr: "inherit" });
		return await proc.exited;
	} catch (err) {
		fail(`could not run ${argv[0]}: ${err instanceof Error ? err.message : String(err)}`);
		return 1;
	}
}

/** `yard runner service install | uninstall | status | start | stop | restart | logs`. */
export async function serviceCommand(): Promise<number> {
	const sub = process.argv[3];
	if (sub === "install") return service(loadConfig());
	if (sub === "uninstall") {
		const config = loadConfig();
		const file = await uninstallService(hostExec, currentTarget(), findInstance(config.dataDir));
		say(file ? `removed ${file}` : `no service was installed for ${config.dataDir}`);
		return 0;
	}
	if (sub === "status") return serviceStatusCommand(loadConfig());
	if (sub === "start" || sub === "stop" || sub === "restart") return serviceControlCommand(loadConfig(), sub);
	if (sub === "logs") return serviceLogsCommand(loadConfig());
	fail("usage: yard runner service install | uninstall | status | start | stop | restart | logs [-f]");
	return 1;
}
