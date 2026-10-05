#!/usr/bin/env bun
import { chmodSync, closeSync, existsSync, openSync, readSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { materializeBoxContext } from "./box/context.ts";
import { ensureBoxImage, looksRemote } from "./box/image.ts";
import { detectCapabilities } from "./capabilities.ts";
import { directToolsDir, isRoot, loadConfig, type RunnerConfig } from "./config.ts";
import { hostExec } from "./exec.ts";
import { acquireInstanceLock, clearRuntimeStatus, heartbeatInstanceLock, heldByOtherRunner, readRuntimeStatus, otherInstance, releaseInstanceLock, type RuntimeStatus, runningInstance, writeRuntimeStatus } from "./instance-lock.ts";
import { loginCommand, logoutCommand, whoamiCommand } from "./cli/login.ts";
import { orgCommand, workspaceCommand } from "./cli/workspace.ts";
import { hosterCommand } from "./cli/hoster.ts";
import { DEFAULT_API_URL } from "./cli/util.ts";
import { loadDevice } from "./device.ts";
import { Link } from "./link.ts";
import { log, redact } from "./log.ts";
import { configPath, loadPersistedConfig, RunnerMode, updatePersistedConfig } from "./persist.ts";
import { RpcError, RpcRegistry } from "./rpc.ts";
import { Runner } from "./runner.ts";
import {
	controlService,
	currentTarget,
	EXIT_CONFIG,
	installService,
	logFile,
	logsCommand,
	recentLogs,
	restartService,
	type ServiceAction,
	serviceFile,
	serviceKind,
	serviceLabel,
	type ServiceManager,
	serviceManager,
	serviceState,
	uninstallService,
} from "./service.ts";
import { type AvailableUpdate, checkForUpdate, installUpdate, pathNotice, updateNotice } from "./update.ts";
import { RUNNER_VERSION } from "./version.ts";

const USAGE = `yard ${RUNNER_VERSION}

Usage:
  yard runner up --token <token> [--api <url>] [--mode docker|direct] [--service]
                                                  Prepare this machine, enrol and run
  yard runner setup [--rebuild]                   Check Docker and build or pull the box image
  yard runner enroll --token <token> [--api <url>]
                                                  Register this machine with an API
  yard runner start                               Connect and serve workspaces (in this terminal)
  yard runner service install | uninstall         Keep the runner running in the background (launchd on macOS, systemd on Linux)
  yard runner service status [--json]             Is the service installed and running, is its link up, its last log lines
  yard runner service start | stop | restart      Control the background service
  yard runner service logs [-f] [-n <lines>]      Show (or follow) the service's log
  yard runner direct set --listen <host:port> [--cert <file> --key <file>]
                                                  Serve browsers on this runner's own address (an org admin sets the URL on the Runners page)
  yard runner direct off                          Stop serving browsers directly
  yard runner private on|off                      Private content: refuse content calls from the API (needs direct)
  yard runner doctor                              Check this machine can host workspaces
  yard runner status                              Show the saved configuration
  yard update [--check] [--force]                 Install the newest build (from the API this machine is enrolled with, else api.useyard.app)
                                                  --force installs it again when this is already the newest
  yard version

Working with Yard:
  yard login [--api <url>] [--scopes read,write] [--no-browser]
                                                  Sign this CLI in (a code to confirm in the browser)
  yard login --with-key                           Sign in with an API key from stdin or YARD_API_KEY
  yard logout | yard whoami [--json]
  yard org list | yard org use <slug>
  yard workspace list [--json]                    Workspaces in the current organization
  yard workspace status <ws> [--json]
  yard workspace shell <ws> [--project <slug>]    A shell in the workspace's box, here
  yard workspace pull <ws> [path] [--to dir]      Copy files from the workspace
  yard workspace push <ws> <local> [path]         Copy text files into the workspace (changes there are merged)

Hosting previews (a separate machine with a domain):
  yard hoster up | start | status | doctor        See: yard hoster --help

Runner modes:
  docker   (default, recommended) every workspace runs in its own container.
  direct   (discouraged) no containers: agents, terminals and repository code
           run as processes on this machine. Asks for confirmation; --yes skips it.

One runner runs per machine (per data directory): start and up say so, and do nothing, when one already runs.

--api defaults to ${DEFAULT_API_URL}; give it only for a self-hosted Yard.
Settings come from the environment (RUNNER_API_URL, RUNNER_TOKEN, RUNNER_DATA_DIR, …; see docs/runner.md).
`;

function arg(name: string): string | undefined {
	const i = process.argv.indexOf(name.length === 1 ? `-${name}` : `--${name}`);
	return i > -1 ? process.argv[i + 1] : undefined;
}
const has = (name: string) => process.argv.includes(`--${name}`);

/** True inside a `bun build --compile` binary: the sources live in the embedded filesystem. */
const compiled = import.meta.url.includes("/$bunfs/");
/** What a service should run to get this same program. */
const selfArgv = () => [...(compiled ? [process.execPath] : [process.execPath, import.meta.path]), "runner"];

const say = (line: string) => console.log(line);
const fail = (line: string) => console.error(line);

/** Proves the token works, then saves it. */
async function enroll(config: RunnerConfig, apiUrl: string, token: string): Promise<boolean> {
	let parsed: URL;
	try {
		parsed = new URL(apiUrl);
	} catch {
		fail(`not a URL: ${apiUrl}`);
		return false;
	}
	const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
	if (parsed.protocol !== "https:" && !local && !has("insecure")) {
		fail("refusing a non-HTTPS API URL (the runner token would travel in the clear). Pass --insecure to allow it.");
		return false;
	}
	redact(token);
	// Only the handshake: nothing is served until `start`.
	// The device goes with the first hello, so the runner is pinned to this machine from the start.
	const link = new Link({ apiUrl, token, registry: new RpcRegistry(), capabilities: () => detectCapabilities(config), device: () => loadDevice(config.dataDir, hostExec) });
	link.start();
	try {
		const runnerId = await link.waitUntilConnected(15_000);
		updatePersistedConfig(config.dataDir, { apiUrl, token, enrolledAt: new Date().toISOString() });
		say(`enrolled as ${runnerId}`);
		return true;
	} catch (err) {
		fail(`enrolment failed: ${err instanceof Error ? err.message : err}`);
		return false;
	} finally {
		link.stop();
	}
}

/** One line typed by the person at the terminal, or null when there is no terminal to ask (a service, CI, a pipe with no tty). */
function ask(question: string): string | null {
	let fd: number | null = null;
	let own = false;
	try {
		if (process.stdin.isTTY) fd = 0;
		else if (process.platform !== "win32") {
			// `curl … | sh` leaves stdin on the pipe; the terminal itself is still there.
			fd = openSync("/dev/tty", "r");
			own = true;
		}
	} catch {
		fd = null;
	}
	if (fd === null) return null;
	process.stdout.write(question);
	const bytes: number[] = [];
	const one = new Uint8Array(1);
	try {
		for (;;) {
			const n = readSync(fd, one, 0, 1, null);
			if (n === 0 || one[0] === 10) break;
			if (one[0] !== 13) bytes.push(one[0]!);
		}
	} catch {
		return null;
	} finally {
		if (own) closeSync(fd);
	}
	return Buffer.from(bytes).toString("utf8").trim();
}

const DIRECT_WARNING = (posixUsers: boolean) => `
  Direct mode is NOT containerized.

  Agents, terminals and everything a repository runs become ordinary
  processes on this machine. They can reach its network and devices and use
  whatever is installed here. ${
		posixUsers
			? `Each workspace gets its own POSIX user, so one
  workspace cannot read another's files or this runner's data, but nothing
  else separates it from the machine.`
			: `On this machine they run as YOUR user
  account (${process.env.USER ?? "the account running the runner"}): they can read and change your files.`
	}
  Agent CLIs (claude, codex, cursor-agent) must be installed on this
  machine, and may pick up accounts already signed in on it.

  Docker mode gives every workspace its own container and is the
  recommended way to run a runner.
`;

/**
 * Decides how workspaces run here and saves the answer. Asked once, at the
 * first `up`; `--mode` changes it later. Docker unless the person chooses
 * otherwise and confirms they understand what direct mode gives up.
 */
async function chooseMode(config: RunnerConfig): Promise<boolean> {
	// Set from the environment (a container, a test): nothing to ask or save.
	if (process.env.RUNNER_MODE || process.env.RUNNER_DRIVER) return true;
	const saved = loadPersistedConfig(config.dataDir)?.mode;
	const flagged = arg("mode") ?? (has("direct") ? "direct" : undefined);
	let mode: RunnerMode | undefined;
	if (flagged) {
		const parsed = RunnerMode.safeParse(flagged);
		if (!parsed.success) {
			fail(`unknown mode "${flagged}". Use --mode docker or --mode direct.`);
			return false;
		}
		mode = parsed.data;
	} else if (saved) {
		mode = saved;
	} else {
		say("How should this runner run workspaces?");
		say("  1) Docker (recommended): every workspace in its own container, isolated from this machine");
		say("  2) Directly on this machine (discouraged): no containers");
		const answer = ask("Choose 1 or 2 [1]: ");
		mode = answer === "2" || answer?.toLowerCase() === "direct" ? "direct" : "docker";
		if (answer === null) say("No terminal to ask on: using Docker. Pass --mode to choose.");
	}
	if (mode === "direct" && saved !== "direct") {
		const posixUsers = loadConfig({ ...process.env, RUNNER_MODE: "direct" }).posixMode === "host";
		say(DIRECT_WARNING(posixUsers));
		if (!has("yes")) {
			const answer = ask('Type "direct" to continue without containers, or anything else to use Docker: ');
			if (answer === null) {
				fail("direct mode needs confirmation: run this in a terminal, or pass --yes.");
				return false;
			}
			if (answer.toLowerCase() !== "direct") mode = "docker";
		}
	}
	if (mode !== saved) updatePersistedConfig(config.dataDir, { mode });
	return true;
}

/** Direct mode has no box image: the machine itself must have what the image would bring. */
async function setupDirect(config: RunnerConfig): Promise<boolean> {
	const present = async (tool: string) => (await hostExec(process.platform === "win32" ? ["where", tool] : ["sh", "-c", `command -v ${tool}`])).code === 0;
	const missing: string[] = [];
	for (const tool of ["git", "python3", "bash", "tar"]) if (!(await present(tool))) missing.push(tool);
	if (missing.length) {
		fail(`direct mode needs these on this machine: ${missing.join(", ")}`);
		return false;
	}
	const agents: string[] = [];
	for (const tool of ["claude", "codex", "cursor-agent"]) if (await present(tool)) agents.push(tool);
	say(agents.length ? `agent CLIs found: ${agents.join(", ")} ✓` : "no agent CLI found (claude, codex, cursor-agent): install one before running agents here");
	const dir = await materializeBoxContext(directToolsDir(config.dataDir));
	// Workspace users run these helpers, so they must be able to reach them; git runs the credential helper directly.
	chmodSync(dir, 0o755);
	for (const script of ["askpass.sh", "yard-display.sh", "yard-pty.py"]) chmodSync(join(dir, script), 0o755);
	say(`direct mode: no containers${config.posixMode === "host" ? ", one POSIX user per workspace" : ", everything runs as this account"} ✓`);
	return true;
}

async function checkDocker(): Promise<boolean> {
	const res = await hostExec(["docker", "version", "--format", "{{.Server.Version}}"], { timeoutMs: 15_000 });
	if (res.code === 0 && res.stdout.trim()) {
		say(`docker ${res.stdout.trim()} ✓`);
		return true;
	}
	fail("Docker is not available. Install Docker Desktop (macOS, Windows) or Docker Engine (Linux) and make sure it is running:");
	fail("  https://docs.docker.com/get-docker/");
	fail("  (A machine that cannot run Docker can host workspaces without containers: yard runner up --mode direct. Read what that gives up first.)");
	if (res.stderr.trim()) fail(`  (${res.stderr.trim().split("\n")[0]})`);
	return false;
}

/** Builds or pulls the box image; with a usable NVIDIA GPU also the GPU variant, which is then the image boxes use. */
async function setup(config: RunnerConfig, force: boolean): Promise<boolean> {
	if (config.mode === "direct") return setupDirect(config);
	if (config.driver !== "docker") return true;
	if (!(await checkDocker())) return false;
	const caps = await detectCapabilities(config);
	const gpu = caps.gpu.length > 0 && !has("no-gpu");
	try {
		const result = await ensureBoxImage({ image: config.boxImage, contextDir: join(config.dataDir, "box"), gpu, force, exec: hostExec, onLine: (l) => say(`  ${l}`) });
		say(`box image ${config.boxImage} ${result} ✓`);
		if (gpu && result === "built") {
			const gpuImage = `${config.boxImage.replace(/:[^/]*$/, "")}:gpu`;
			updatePersistedConfig(config.dataDir, { boxImage: gpuImage });
			config.boxImage = gpuImage;
			say(`GPU found (${caps.gpu.join(", ")}): boxes use ${gpuImage}`);
		}
		return true;
	} catch (err) {
		fail(err instanceof Error ? err.message : String(err));
		return false;
	}
}

/**
 * After an update the executable carries a newer box context than the image on this machine was built from (a tool
 * agents are told to use may be missing from it). Builds it again in the background; boxes started afterwards use it.
 * A registry image is left as published, and a GPU image is rebuilt only by `yard runner setup --rebuild`.
 */
async function refreshBoxImage(config: RunnerConfig): Promise<void> {
	if (looksRemote(config.boxImage) || config.boxImage.endsWith(":gpu")) return;
	try {
		const result = await ensureBoxImage({ image: config.boxImage, contextDir: join(config.dataDir, "box"), exec: hostExec, onLine: (line) => log.info("box_image", { line }) });
		if (result === "built") log.info("box_image_rebuilt", { image: config.boxImage, note: "boxes started from now on use the new image" });
	} catch (err) {
		log.warn("box_image_rebuild_failed", { image: config.boxImage, error: err instanceof Error ? err.message : String(err) });
	}
}

const UPDATE_CHECK_EVERY_MS = 6 * 3600_000;
/** How often a service that found another runner holding this machine looks again. */
const LOCK_RETRY_MS = 5_000;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `check` until it holds or `ms` pass; whether it held. */
async function waitFor(check: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
	const until = Date.now() + ms;
	for (;;) {
		if (await check()) return true;
		if (Date.now() > until) return false;
		await pause(250);
	}
}

/** What to do when a different runner (another token, say another organization's) holds this data directory. */
const sharedDataDirFix = (dataDir: string) =>
	`a different runner (another token) uses ${dataDir}, and two runners cannot share a data directory. Give each runner on this machine its own: set RUNNER_DATA_DIR, e.g. RUNNER_DATA_DIR=${dataDir}/runner-2 (with the compose file, a folder under the mounted /var/lib/yard)`;

/** Says once that this runner waits for the one holding the data directory (`runner_waiting`), or that it is another runner's (`data_dir_taken`). */
function logWaiting(dataDir: string, holder: number, token: string | null): void {
	if (heldByOtherRunner(dataDir, token)) log.error("data_dir_taken", { pid: holder, note: `${sharedDataDirFix(dataDir)}. This one waits until that one stops.` });
	else log.warn("runner_waiting", { pid: holder, note: "another runner is running from this data directory (two would take turns on the link); this one starts when it stops" });
}

/** Waits until no other runner holds this data directory, saying once that it does. */
async function waitForOtherRunner(dataDir: string, holder: number, token: string | null): Promise<void> {
	logWaiting(dataDir, holder, token);
	while (otherInstance(dataDir) !== null) await pause(LOCK_RETRY_MS);
}

/** The service manager that started this process, or null when a person did (a terminal, a script). */
function startedBy(): ServiceManager | null {
	const flagged = process.env.YARD_SERVICE;
	if (flagged === "launchd" || flagged === "systemd") return flagged;
	// Services installed before YARD_SERVICE existed: launchd names the job in the environment.
	if (process.env.XPC_SERVICE_NAME === serviceLabel) return "launchd";
	return null;
}

/** Whether a runner already on this data directory is waited for rather than refused: started by launchd/systemd, or a container's pid 1 (exiting would only have Docker start it again, in a loop). */
const waitsForLock = () => startedBy() !== null || process.pid === 1;

/** Exit code for "starting again will not help" (refused token, not enrolled); see EXIT_CONFIG. */
const configExit = () => (startedBy() === "launchd" ? 0 : EXIT_CONFIG);

/** Whether the runner holding this machine is the background service; null when it runs in a terminal. */
async function holderKind(dataDir: string, holder: number): Promise<ServiceManager | null> {
	const status = readRuntimeStatus(dataDir);
	if (status?.pid === holder) return status.service;
	// An older runner writes no status: ask the service manager whose process it is.
	const state = existsSync(serviceFile()) ? await serviceState(hostExec).catch(() => null) : null;
	return state?.pid === holder ? serviceManager() : null;
}

const linkLine = (status: RuntimeStatus) => (status.connected ? `connected to ${status.apiUrl} as ${status.runnerId} (since ${status.changedAt})` : `not connected to ${status.apiUrl ?? "the API"} since ${status.changedAt}; it keeps trying`);

/** What `start` and `up` say instead of starting a second runner. */
function alreadyRunning(holder: number, service: ServiceManager | null, status: RuntimeStatus | null, shared?: { dataDir: string; token: string | null }): void {
	if (shared && heldByOtherRunner(shared.dataDir, shared.token)) say(`Not starting: ${sharedDataDirFix(shared.dataDir)}.`);
	say(`A runner is already running on this data directory (pid ${holder}, ${service ? `the background service, ${service}` : "started in a terminal"}). Not starting a second one.`);
	if (status) say(`  link:    ${linkLine(status)}`);
	if (service) {
		say("  status:  yard runner service status");
		say("  logs:    yard runner service logs -f");
		say("  stop:    yard runner service stop");
	} else {
		say("  status:  yard runner status");
		say(`  stop:    Ctrl-C in its terminal, or: kill ${holder}`);
	}
}

/** A runner nothing supervises starts its new executable itself, in the same terminal, and passes on how that one ends. */
async function restartSelf(): Promise<number> {
	log.info("restarting", { note: "starting the updated runner in place" });
	const child = Bun.spawn([...selfArgv(), "start"], { stdio: ["inherit", "inherit", "inherit"], env: process.env });
	for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => child.kill(sig));
	return await child.exited;
}

/** Runs the daemon until SIGINT/SIGTERM or a fatal link error. */
async function start(config: RunnerConfig): Promise<number> {
	const by = startedBy();
	if (!config.apiUrl || !config.token) {
		fail("this runner is not enrolled. Run: yard runner up --token <token> [--api <url>]");
		return configExit();
	}
	redact(config.token);
	let holder = acquireInstanceLock(config.dataDir, config.token);
	if (holder !== null && waitsForLock()) {
		// Started by launchd/systemd while a runner in a terminal holds this machine, or as a container's pid 1 while another
		// container (the one a redeploy replaces) still holds the data directory. Exiting would only have the service manager
		// or Docker start this again every few seconds; waiting means this one takes over once that one stops.
		logWaiting(config.dataDir, holder, config.token);
		while (holder !== null) {
			await pause(LOCK_RETRY_MS);
			holder = acquireInstanceLock(config.dataDir, config.token);
		}
	} else if (holder !== null) {
		// Two runners on one token take turns on the link, and neither stays reachable.
		alreadyRunning(holder, await holderKind(config.dataDir, holder), readRuntimeStatus(config.dataDir), { dataDir: config.dataDir, token: config.token });
		return 0;
	}
	process.on("exit", () => {
		clearRuntimeStatus(config.dataDir);
		releaseInstanceLock(config.dataDir);
	});
	// What runners in other containers read as "alive" (see `LOCK_FRESH_MS`).
	// The token as it is now: a rotation over the link changes `config.token`, and the lock follows.
	setInterval(() => heartbeatInstanceLock(config.dataDir, config.token), 10_000).unref();
	const runtime: RuntimeStatus = { pid: process.pid, startedAt: new Date().toISOString(), version: RUNNER_VERSION, service: by, apiUrl: config.apiUrl, connected: false, runnerId: null, changedAt: new Date().toISOString() };
	writeRuntimeStatus(config.dataDir, runtime);
	const runner = new Runner(config);
	log.info("runner_starting", { version: RUNNER_VERSION, api: config.apiUrl, mode: config.mode, posixMode: config.posixMode, dataDir: config.dataDir });
	if (config.mode === "direct") log.warn("not_containerized", { note: "direct mode: workspaces run as processes on this machine" });
	else if (config.driver === "docker") void refreshBoxImage(config);

	// A Mac that idles to sleep drops the link and every workspace with it. The assertion ends with this process.
	if (process.platform === "darwin" && config.keepAwake) {
		try {
			Bun.spawn(["caffeinate", "-i", "-w", String(process.pid)], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();
			log.info("keep_awake", { note: "holding a no-idle-sleep assertion while the runner runs (RUNNER_KEEP_AWAKE=0 turns this off)" });
		} catch {
			// No caffeinate: the link still reconnects after a sleep.
		}
	}

	const state: { outcome: "stopped" | "fatal" | "updated" } = { outcome: "stopped" };
	/** Who starts the new executable once this one stops. */
	const restartBy: "service" | "container" | "self" = by ? "service" : existsSync("/.dockerenv") ? "container" : "self";
	let installing = false;
	// One handler failing must not take the daemon, or its link, down with it.
	process.on("uncaughtException", (err) => log.error("uncaught", { error: String(err), stack: err instanceof Error ? err.stack?.split("\n").slice(0, 6).join(" | ") : undefined }));
	process.on("unhandledRejection", (err) => log.error("unhandled_rejection", { error: String(err) }));

	let noticed: string | null = null;
	const stopped = new Promise<void>((resolve) => {
		const stop = () => resolve();
		process.on("SIGINT", stop);
		process.on("SIGTERM", stop);
		runner.connect(config.apiUrl!, config.token!, {
			onLink: (connected, runnerId) => {
				if (connected === runtime.connected && (runnerId ?? runtime.runnerId) === runtime.runnerId) return;
				Object.assign(runtime, { connected, runnerId: runnerId ?? runtime.runnerId, changedAt: new Date().toISOString() });
				writeRuntimeStatus(config.dataDir, runtime);
			},
			onFatal: (reason) => {
				state.outcome = "fatal";
				if (/protocol/.test(reason)) fail("this runner is too old for the API. Run: yard update");
				resolve();
			},
		});

		const apply = async (update: AvailableUpdate) => {
			installing = true;
			try {
				await installUpdate(update, process.execPath, hostExec);
			} finally {
				installing = false;
			}
			log.info("updated", { from: update.current, to: update.latest, restart: restartBy });
			state.outcome = "updated";
		};
		// Asked for by an admin in the app.
		runner.selfUpdate = async () => {
			if (!compiled) throw new RpcError("update_unavailable", "This runner runs from a checkout. Update the checkout: git pull && bun install.");
			if (installing || state.outcome === "updated") throw new RpcError("update_in_progress", "An update is already being installed.");
			if (runner.boxes.anyBusy()) throw new RpcError("runner_busy", "A command or an agent turn is running on this runner. Try again when it is idle.");
			const update = await checkForUpdate(config.apiUrl!);
			if (!update) throw new RpcError("up_to_date", `yard ${RUNNER_VERSION} is already the newest build.`);
			log.info("update_requested", { from: update.current, to: update.latest });
			// A failed download or check throws with installUpdate's message; nothing was changed.
			await apply(update);
			// Let the answer reach the API before the link closes.
			setTimeout(resolve, 500);
			return { from: update.current, to: update.latest, restart: restartBy };
		};

		const check = async () => {
			try {
				const update = await checkForUpdate(config.apiUrl!);
				if (!update) return;
				if (noticed !== update.latest) {
					noticed = update.latest;
					log.warn("update_available", { current: update.current, latest: update.latest, kind: update.kind, run: "yard update" });
				}
				// Only between jobs: a terminal or an agent turn is never cut off for an update.
				if (!config.autoUpdate || !compiled || installing || state.outcome === "updated" || runner.boxes.anyBusy()) return;
				await apply(update);
				resolve();
			} catch (err) {
				log.warn("update_check_failed", { error: String(err instanceof Error ? err.message : err) });
			}
		};
		setTimeout(check, 30_000).unref?.();
		setInterval(check, config.autoUpdate ? UPDATE_CHECK_EVERY_MS / 6 : UPDATE_CHECK_EVERY_MS).unref?.();
	});
	await stopped;
	await runner.stop();
	clearRuntimeStatus(config.dataDir);
	releaseInstanceLock(config.dataDir);
	// A runner nothing supervises starts the new executable itself.
	if (state.outcome === "updated" && restartBy === "self") return restartSelf();
	// After an update the service manager starts the new executable; a non-zero exit makes every one of them do so.
	return state.outcome === "fatal" ? configExit() : state.outcome === "updated" ? 75 : 0;
}

/**
 * A `yard` the shell does not find: the line that puts its folder on `PATH`, on stderr so that what a command
 * prints for scripts (`yard version`) stays what it was. Only an installed build has a folder of its own.
 */
function sayPathNotice(): void {
	const notice = compiled ? pathNotice(dirname(process.execPath), { exe: process.execPath }) : null;
	if (notice) fail(`\n${notice}`);
}

/** `yard update`: swap the executable for the newest build and restart the service. `--force` installs the newest build again. */
async function update(config: RunnerConfig): Promise<number> {
	// Builds are public: a machine that was never enrolled asks the hosted Yard.
	const api = config.apiUrl ?? DEFAULT_API_URL;
	const force = has("force");
	let available: AvailableUpdate | null;
	try {
		available = await checkForUpdate(api, { force });
	} catch (err) {
		fail(`could not ask ${api} for the newest build: ${err instanceof Error ? err.message : err}`);
		return 1;
	}
	if (!available) {
		say(force ? `${api} serves no builds, so there is nothing to install` : `yard ${RUNNER_VERSION} is up to date`);
		sayPathNotice();
		return force ? 1 : 0;
	}
	const same = available.latest === available.current;
	if (has("check")) {
		// `--check --force` only reports: nothing is downloaded.
		say(same ? `yard ${RUNNER_VERSION} is up to date (yard update --force installs it again)` : updateNotice(available));
		return 0;
	}
	if (!compiled) {
		say(`${same ? `${available.latest} cannot be reinstalled` : `${available.latest} is available`}, but this runner runs from a checkout: update the checkout instead (git pull && bun install).`);
		return 1;
	}
	say(same ? `reinstalling ${available.latest}…` : `updating ${available.current} → ${available.latest}…`);
	try {
		await installUpdate(available, process.execPath, hostExec);
	} catch (err) {
		fail(`update failed: ${err instanceof Error ? err.message : err}`);
		return 1;
	}
	say(`installed ${available.latest} at ${process.execPath}`);
	if (await restartService(hostExec)) say("service restarted ✓");
	else say("restart the runner to use it (stop the running one, then: yard runner start)");
	sayPathNotice();
	return 0;
}

async function service(config: RunnerConfig): Promise<number> {
	const extra: Record<string, string> = {};
	for (const key of ["RUNNER_SHARE_HOST_DISPLAY", "RUNNER_BOX_IDLE_MINUTES", "RUNNER_AGENT_CONCURRENCY", "RUNNER_TRASH_HOURS", "RUNNER_ARCHIVE_DAYS", "RUNNER_KEEP_AWAKE", "RUNNER_AUTO_UPDATE", "RUNNER_DRIVER", "RUNNER_UNSAFE_NO_ISOLATION"]) {
		if (process.env[key]) extra[key] = process.env[key]!;
	}
	try {
		const out = await installService({ dataDir: config.dataDir, mode: config.mode, posixMode: config.posixMode, boxImage: config.boxImage, argv: selfArgv(), extra }, hostExec);
		say(`service installed: ${out.file}`);
		say("it starts now and after every reboot.");
		say("  status:  yard runner service status");
		say("  logs:    yard runner service logs -f");
		say("  stop:    yard runner service stop   (start, restart; uninstall removes it)");
		return 0;
	} catch (err) {
		fail(err instanceof Error ? err.message : String(err));
		return 1;
	}
}

/** `2026-10-03T10:00:00.000Z (5 min ago)`, for times the runner wrote itself. */
function when(iso: string | null | undefined): string {
	if (!iso) return "";
	const t = Date.parse(iso);
	if (!Number.isFinite(t)) return iso;
	const s = Math.max(0, Math.round((Date.now() - t) / 1000));
	const ago = s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : s < 86_400 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86_400)} d`;
	return `${new Date(t).toISOString().replace(/\.\d+Z$/, "Z")} (${ago} ago)`;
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
	const manager = serviceManager(t);
	const file = serviceFile(t);
	const installed = manager !== null && existsSync(file);
	const state = installed ? await serviceState(hostExec, t) : null;
	const holder = runningInstance(config.dataDir);
	const runtime = readRuntimeStatus(config.dataDir);
	const lines = Number(arg("lines") ?? arg("n") ?? 10);
	const logs = installed ? await recentLogs(hostExec, config.dataDir, t, Number.isFinite(lines) ? lines : 10) : [];
	const since = state?.pid ? (runtime?.pid === state.pid ? runtime.startedAt : (state.since ?? (await processStart(state.pid)))) : null;
	/** The service process is up, but a runner started in a terminal holds the machine: it waits for that one. */
	const waiting = !!(state?.running && holder !== null && holder !== state.pid);
	const logTarget = manager === "systemd" ? logsCommand(config.dataDir, t, { follow: true }).join(" ") : logFile(config.dataDir);
	const report = {
		manager,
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
		link: runtime ? { connected: runtime.connected, apiUrl: runtime.apiUrl, runnerId: runtime.runnerId, since: runtime.changedAt, pid: runtime.pid } : null,
		log: logTarget,
		recentLogs: logs,
	};
	if (has("json")) {
		say(JSON.stringify(report, null, 2));
		return report.running ? 0 : 3;
	}
	if (!manager) {
		say(`There is no background service on ${process.platform}: run the runner in a terminal with: yard runner start`);
		if (holder !== null) say(`A runner is running on this machine (pid ${holder}).`);
		return 3;
	}
	say(`Background service (${serviceKind(t)})`);
	if (!installed) {
		say("  installed  no. Install it with: yard runner service install");
		if (holder !== null) say(`  a runner is running in a terminal (pid ${holder})${runtime ? `, ${linkLine(runtime)}` : ""}`);
		return 3;
	}
	say(`  installed  ${file}${state?.enabled === true ? (manager === "launchd" ? ` · starts at ${t.root ? "boot" : "login"}` : " · enabled, starts at boot") : state?.enabled === false ? " · disabled" : ""}`);
	if (state?.running) say(`  state      running · pid ${state.pid}${since ? ` · since ${when(since)}` : ""}${state.restarts ? ` · ${manager === "launchd" ? `${state.restarts} run${state.restarts === 1 ? "" : "s"}` : `${state.restarts} restart${state.restarts === 1 ? "" : "s"}`}` : ""}`);
	else say(`  state      ${state?.loaded ? state.state : "stopped (not loaded)"}${state?.lastExitCode ? ` · last exit code ${state.lastExitCode}` : ""}`);
	if (waiting) say(`  waiting    a runner started in a terminal (pid ${holder}) holds this machine; the service takes over when it stops`);
	else if (!state?.running && holder !== null) say(`  note       a runner is running in a terminal (pid ${holder})`);
	if (runtime) say(`  link       ${runtime.pid === state?.pid || !state?.running ? "" : `(the terminal runner) `}${linkLine(runtime)}`);
	else if (state?.running && !waiting) say("  link       unknown (this runner version writes no status)");
	say(`  log        ${manager === "launchd" ? logTarget : `the journal (${logsCommand(config.dataDir, t, { follow: true }).slice(0, 4).join(" ")})`} · follow: yard runner service logs -f`);
	if (logs.length) {
		say("");
		say("Recent log lines:");
		for (const line of logs) say(`  ${line.length > 220 ? `${line.slice(0, 220)}…` : line}`);
	}
	return state?.running ? 0 : 3;
}

/** `yard runner service start | stop | restart`. */
async function serviceControlCommand(config: RunnerConfig, action: ServiceAction): Promise<number> {
	const t = currentTarget();
	const manager = serviceManager(t);
	if (!manager) {
		fail(`there is no background service on ${process.platform}: run the runner in a terminal with: yard runner start`);
		return 1;
	}
	if (!existsSync(serviceFile(t))) {
		fail("no background service is installed. Install one with: yard runner service install (or: yard runner up --service)");
		return 1;
	}
	const before = await serviceState(hostExec, t);
	const holder = otherInstance(config.dataDir);
	if (action === "start" && before.running) {
		say(`the background service is already running (pid ${before.pid}). Restart it with: yard runner service restart`);
		return 0;
	}
	if (action === "stop" && !before.running) {
		say("the background service is not running");
		return 0;
	}
	if (action !== "stop" && holder !== null && holder !== before.pid) {
		// The service would start, find this machine taken and wait: say so instead of looking like it started.
		alreadyRunning(holder, null, readRuntimeStatus(config.dataDir));
		say("The background service would only wait for it. Stop that runner first, then: yard runner service start");
		return 0;
	}
	try {
		await controlService(action, hostExec, t);
	} catch (err) {
		fail(err instanceof Error ? err.message : String(err));
		return 1;
	}
	if (action === "stop") {
		const gone = await waitFor(async () => !(await serviceState(hostExec, t)).running && runningInstance(config.dataDir) !== before.pid, 20_000);
		if (!gone) {
			fail(`asked the service to stop, but pid ${before.pid} is still running. Look at: yard runner service status`);
			return 1;
		}
		say(`stopped the background service (pid ${before.pid}).`);
		say(manager === "launchd" ? `It starts again at the next ${t.root ? "boot" : "login"}, or with: yard runner service start. To remove it: yard runner service uninstall` : "It starts again at boot, or with: yard runner service start. To remove it: yard runner service uninstall");
		return 0;
	}
	let now = before;
	const up = await waitFor(async () => {
		now = await serviceState(hostExec, t);
		return now.running && (action === "start" || now.pid !== before.pid);
	}, 20_000);
	if (!up) {
		fail(`the service did not come up (${now.state}${now.lastExitCode ? `, last exit code ${now.lastExitCode}` : ""}). Look at: yard runner service logs`);
		return 1;
	}
	say(`${action === "start" ? "started" : "restarted"} the background service (pid ${now.pid}). Status: yard runner service status`);
	return 0;
}

/** `yard runner service logs [-f] [-n <lines>]`: the log, in this terminal. */
async function serviceLogsCommand(config: RunnerConfig): Promise<number> {
	const t = currentTarget();
	if (!serviceManager(t)) {
		fail(`there is no background service on ${process.platform}`);
		return 1;
	}
	if (serviceManager(t) === "launchd" && !existsSync(logFile(config.dataDir))) {
		say(`no log yet at ${logFile(config.dataDir)}`);
		return 0;
	}
	const lines = Number(arg("lines") ?? arg("n") ?? 50);
	const argv = logsCommand(config.dataDir, t, { follow: has("follow") || process.argv.includes("-f"), lines: Number.isFinite(lines) ? lines : 50 });
	const proc = Bun.spawn(argv, { stdin: "inherit", stdout: "inherit", stderr: "inherit" });
	return proc.exited;
}

/**
 * `yard runner direct set|off`: where this runner listens for browsers that reach it on its own address. Saved in
 * the data directory; the running runner picks it up when restarted. The address itself (https://…) is set by an org
 * admin on the Runners page, and checked by the API against this machine's device key.
 */
function directCommand(config: RunnerConfig): number {
	const action = process.argv[3];
	if (action === "off") {
		updatePersistedConfig(config.dataDir, { direct: undefined });
		say("direct serving is off. Restart the runner (yard runner service restart) to stop listening.");
		return 0;
	}
	if (action !== "set") {
		fail("usage: yard runner direct set --listen <host:port> [--cert <file> --key <file>] | yard runner direct off");
		return 1;
	}
	const listen = arg("listen");
	const cert = arg("cert");
	const key = arg("key");
	if (!listen || !/^([\w.-]+|\[[0-9a-f:]+\]):\d{1,5}$/i.test(listen)) {
		fail("--listen <host:port> is required, e.g. 127.0.0.1:7443 behind a reverse proxy, or 0.0.0.0:443 with --cert and --key");
		return 1;
	}
	if (!!cert !== !!key) {
		fail("--cert and --key go together");
		return 1;
	}
	for (const file of [cert, key]) {
		if (file && !existsSync(file)) {
			fail(`no such file: ${file}`);
			return 1;
		}
	}
	updatePersistedConfig(config.dataDir, { direct: { listen, ...(cert && key ? { cert: resolve(cert), key: resolve(key) } : {}) } });
	say(`saved: listen on ${listen}${cert ? " with your certificate" : " (put an https proxy or tunnel in front)"}.`);
	say("Restart the runner (yard runner service restart), then an org admin sets the https address on the Runners page → Settings.");
	return 0;
}

/**
 * `yard runner private on|off`: private content mode. Set on this machine only, never by the API: with it on, the
 * runner refuses every link call that carries content (`direct/policy.ts`) and serves those only to browsers on its
 * own address. RUNNER_PRIVATE in the environment overrides the saved choice.
 */
function privateCommand(config: RunnerConfig): number {
	const action = process.argv[3];
	if (action !== "on" && action !== "off") {
		fail("usage: yard runner private on | yard runner private off");
		return 1;
	}
	const on = action === "on";
	updatePersistedConfig(config.dataDir, { private: on ? true : undefined });
	if (process.env.RUNNER_PRIVATE !== undefined) say(`note: RUNNER_PRIVATE=${process.env.RUNNER_PRIVATE} is set in this environment and wins over the saved choice.`);
	if (on) {
		say("private content is on: the API can no longer read files, diffs, documents, terminals or prompts on this runner.");
		if (!config.directListen) say("This runner does not serve browsers directly yet, so nobody can reach its content: set that up with yard runner direct set.");
		say("Restart the runner (yard runner service restart), then an org admin turns on Private content in the org's settings → Runners.");
	} else {
		say("private content is off. Restart the runner (yard runner service restart) to apply it.");
	}
	return 0;
}

/** Commands that belong to `yard runner`. Given on their own they still work: that is how `yard-runner` was used. */
const RUNNER_COMMANDS = new Set(["up", "setup", "enroll", "start", "service", "doctor", "status", "direct", "private"]);

async function main(): Promise<number> {
	const top = process.argv[2];
	// Working with an instance from a terminal: src/cli/.
	if (top === "login") return loginCommand();
	if (top === "logout") return logoutCommand();
	if (top === "whoami") return whoamiCommand();
	if (top === "org") return orgCommand();
	if (top === "workspace" || top === "ws") return workspaceCommand();
	if (top === "hoster") return hosterCommand();
	if (top === "runner" && (!process.argv[3] || process.argv[3] === "--help" || process.argv[3] === "help")) {
		say(USAGE);
		return 0;
	}
	// `yard runner <command> …` and the older `yard-runner <command> …` are the same thing.
	if (top === "runner") process.argv.splice(2, 1);
	else if (top && !RUNNER_COMMANDS.has(top) && !["version", "--version", "-v", "update", "help", "--help", "-h"].includes(top)) {
		fail(`unknown command: ${top}`);
		say(USAGE);
		return 1;
	}
	const command = process.argv[2];
	switch (command) {
		case "version":
		case "--version":
		case "-v":
			say(RUNNER_VERSION);
			sayPathNotice();
			return 0;
		case "doctor": {
			const config = loadConfig();
			const image = config.driver === "docker" ? await hostExec(["docker", "image", "inspect", "--format", "{{.Id}}", config.boxImage]) : null;
			say(
				JSON.stringify(
					{
						version: RUNNER_VERSION,
						compiled,
						root: isRoot(),
						dataDir: config.dataDir,
						homeRoot: config.homeRoot,
						mode: config.mode,
						containerized: config.driver === "docker",
						driver: config.driver,
						posixMode: config.posixMode,
						boxImage: config.boxImage,
						boxImagePresent: image ? image.code === 0 : null,
						enrolled: !!(config.apiUrl && config.token),
						service: serviceFile(),
						direct: config.directListen ? { listen: config.directListen, tls: !!(config.directCert && config.directKey) ? "certificate files" : "none here (a proxy or tunnel in front must terminate https)" } : null,
						private: config.privateContent,
						capabilities: await detectCapabilities(config),
					},
					null,
					2,
				),
			);
			return 0;
		}
		case "status": {
			const config = loadConfig();
			const available = await checkForUpdate(config.apiUrl ?? DEFAULT_API_URL, { timeoutMs: 4_000 }).catch(() => null);
			const runtime = readRuntimeStatus(config.dataDir);
			say(
				JSON.stringify(
					{
						version: RUNNER_VERSION,
						configFile: configPath(config.dataDir),
						apiUrl: config.apiUrl,
						enrolled: !!config.token,
						mode: config.mode,
						boxImage: config.mode === "docker" ? config.boxImage : null,
						logFile: logFile(config.dataDir),
						runningPid: runningInstance(config.dataDir),
						running: runtime ? { pid: runtime.pid, startedAt: runtime.startedAt, by: runtime.service ?? "terminal", connected: runtime.connected, runnerId: runtime.runnerId, since: runtime.changedAt } : null,
						service: existsSync(serviceFile()) ? serviceFile() : null,
						latest: available?.latest ?? RUNNER_VERSION,
					},
					null,
					2,
				),
			);
			if (available) say(updateNotice(available));
			return 0;
		}
		case "setup":
			return (await setup(loadConfig(), has("rebuild"))) ? 0 : 1;
		case "direct":
			return directCommand(loadConfig());
		case "private":
			return privateCommand(loadConfig());
		case "enroll": {
			const token = arg("token");
			const apiUrl = (arg("api") ?? DEFAULT_API_URL).replace(/\/$/, "");
			if (!token) {
				fail("usage: yard runner enroll --token <token> [--api <url>]");
				return 1;
			}
			const current = loadConfig();
			const running = otherInstance(current.dataDir);
			if (running !== null) {
				// Its handshake would be refused while the running one holds the link on this token, and a new token would not reach it.
				if (token === current.token && apiUrl === current.apiUrl) say(`already enrolled with this token, and running (pid ${running}).`);
				else fail(`a runner is running on this data directory (pid ${running}). Stop it first, or move the service to the new token with: yard runner up --token <token> [--api <url>] --service`);
				return token === current.token && apiUrl === current.apiUrl ? 0 : 1;
			}
			if (!(await enroll(current, apiUrl, token))) return 1;
			say("start it with: yard runner start");
			return 0;
		}
		case "up": {
			const token = arg("token");
			// A token enrols; without --api it is a token of the hosted Yard. An address alone enrols nothing.
			const apiUrl = token ? (arg("api") ?? DEFAULT_API_URL).replace(/\/$/, "") : undefined;
			if (arg("api") && !token) {
				fail("usage: yard runner up --token <token> [--api <url>] [--mode docker|direct] [--service]");
				return 1;
			}
			const before = loadConfig();
			let holder = otherInstance(before.dataDir);
			if (holder !== null && !has("service") && waitsForLock()) {
				// A container's pid 1 (a redeploy starting the new container before the old one stops) or a service: refusing means
				// exiting, and Docker or the service manager would start this again in a loop. Wait, then go on as on a free machine.
				const token = arg("token") ?? before.token;
				say(heldByOtherRunner(before.dataDir, token) ? `${sharedDataDirFix(before.dataDir)}. Waiting for it to stop…` : `another runner (pid ${holder}) still uses this data directory: waiting for it to stop…`);
				await waitForOtherRunner(before.dataDir, holder, token);
				holder = null;
			}
			/** Set when the background service was stopped here to move it to new settings; it is started again if those fail. */
			let stoppedService = false;
			const changes = (!!apiUrl && apiUrl !== before.apiUrl) || (!!token && token !== before.token);
			if (holder !== null) {
				const kind = await holderKind(before.dataDir, holder);
				if (!has("service") || !kind) {
					alreadyRunning(holder, kind, readRuntimeStatus(before.dataDir), { dataDir: before.dataDir, token: arg("token") ?? before.token });
					if (changes) say(kind ? "The --api/--token given were not used. To move the service to them: yard runner up --token <token> [--api <url>] --service" : "The --api/--token given were not used: stop that runner first, then run this again.");
					else if (has("service")) say("To run it as the background service instead, stop it first, then run this again.");
					return 0;
				}
				// The background service runs: it is moved to the new settings, never joined by a second runner.
				if (changes) {
					say("the background service is running: stopping it to switch it to the new settings…");
					try {
						await controlService("stop", hostExec);
					} catch (err) {
						fail(err instanceof Error ? err.message : String(err));
						return 1;
					}
					if (!(await waitFor(() => otherInstance(before.dataDir) === null, 20_000))) {
						fail(`the service did not stop (pid ${holder}). Look at: yard runner service status`);
						return 1;
					}
					stoppedService = true;
				} else say("the background service is already running: restarting it on the current settings.");
			}
			/** Puts a service stopped above back on its old settings when the new ones did not work out. */
			const giveBack = async (): Promise<number> => {
				if (stoppedService) {
					await controlService("start", hostExec).catch(() => {});
					say("started the background service again on its previous settings.");
				}
				return 1;
			};
			if (!(await chooseMode(loadConfig()))) return giveBack();
			const config = loadConfig();
			const how = config.mode === "direct" ? "direct (no containers)" : "one container per workspace";
			say(`yard ${RUNNER_VERSION} · data in ${config.dataDir} · ${how} · ${config.posixMode === "host" ? "one POSIX user per workspace" : "files owned by this account"}`);
			if (process.platform === "win32") say("Windows support is experimental: Linux boxes run through Docker Desktop.");
			sayPathNotice();
			if (!(await setup(config, has("rebuild")))) return giveBack();
			// With the service still running on this very token a second handshake would be refused as a duplicate: it is already enrolled.
			if (apiUrl && token && (holder === null || changes)) {
				if (!(await enroll(config, apiUrl, token))) return giveBack();
			} else if (!config.apiUrl || !config.token) {
				// RUNNER_API_URL and RUNNER_TOKEN count as enrolled: that is how a container is configured.
				fail("not enrolled yet. Run: yard runner up --token <token> [--api <url>]   (or set RUNNER_API_URL and RUNNER_TOKEN)");
				return giveBack();
			}
			const available = await checkForUpdate(loadConfig().apiUrl!, { timeoutMs: 4_000 }).catch(() => null);
			if (available) say(updateNotice(available));
			if (has("service")) return service(loadConfig());
			say("connecting… (Ctrl-C stops the runner; add --service to keep it running in the background)");
			return start(loadConfig());
		}
		case "update":
			return update(loadConfig());
		case "service": {
			const sub = process.argv[3];
			if (sub === "install") return service(loadConfig());
			if (sub === "uninstall") {
				const file = await uninstallService(hostExec);
				say(file ? `removed ${file}` : "no service was installed");
				return 0;
			}
			if (sub === "status") return serviceStatusCommand(loadConfig());
			if (sub === "start" || sub === "stop" || sub === "restart") return serviceControlCommand(loadConfig(), sub);
			if (sub === "logs") return serviceLogsCommand(loadConfig());
			fail("usage: yard runner service install | uninstall | status | start | stop | restart | logs [-f]");
			return 1;
		}
		case "start":
			return start(loadConfig());
		default:
			say(USAGE);
			return command && !["help", "--help", "-h"].includes(command) ? 1 : 0;
	}
}

process.exit(await main());
