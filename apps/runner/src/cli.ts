#!/usr/bin/env bun
import { chmodSync, closeSync, existsSync, openSync, readdirSync, readSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { materializeBoxContext } from "./box/context.ts";
import { ensureBoxImage, looksRemote } from "./box/image.ts";
import { detectCapabilities } from "./capabilities.ts";
import { defaultDataDir, directToolsDir, isRoot, isYardDataDir, loadConfig, type RunnerConfig, validateDataDir } from "./config.ts";
import { configView, envWinsNotice, formatConfigView, isConfigKey, CONFIG_KEYS, setToken, type TokenCheck } from "./config-command.ts";
import { dockerPlan, dockerProblem, yes } from "./docker-install.ts";
import { detailLine, failureCause, resumeSkips, stepLine } from "./setup-steps.ts";
import { hostExec } from "./exec.ts";
import { acquireInstanceLock, clearRuntimeStatus, heartbeatInstanceLock, heldByOtherRunner, readRuntimeStatus, otherInstance, releaseInstanceLock, type RuntimeStatus, runningInstance, writeRuntimeStatus } from "./instance-lock.ts";
import { loginCommand, logoutCommand, whoamiCommand } from "./cli/login.ts";
import { orgCommand, workspaceCommand } from "./cli/workspace.ts";
import { hosterCommand } from "./cli/hoster.ts";
import { DEFAULT_API_URL } from "./cli/util.ts";
import { readOwner, releaseOwner } from "./data-dir-owner.ts";
import { loadDevice } from "./device.ts";
import { Link } from "./link.ts";
import { log, muteLog, redact } from "./log.ts";
import { configPath, loadPersistedConfig, RunnerMode, updatePersistedConfig } from "./persist.ts";
import { RpcError, RpcRegistry } from "./rpc.ts";
import { Runner } from "./runner.ts";
import {
	controlService,
	currentTarget,
	EXIT_CONFIG,
	findInstance,
	installedServices,
	installService,
	logFile,
	logsCommand,
	recentLogs,
	restartAllServices,
	type ServiceAction,
	serviceFile,
	type ServiceInstance,
	serviceKind,
	serviceLabel,
	type ServiceManager,
	serviceManager,
	serviceName,
	serviceState,
	uninstallService,
} from "./service.ts";
import { type AvailableUpdate, checkForUpdate, installUpdate, pathNotice, updateNotice } from "./update.ts";
import { RUNNER_VERSION } from "./version.ts";

const USAGE = `yard ${RUNNER_VERSION}

Usage:
  yard runner up [--token <token>] [--api <url>] [--mode docker|direct] [--service | --no-service]
                 [--install-docker | --no-install-docker] [--wait <seconds>] [--yes]
                                                  Set up this machine step by step, enrol, and start the runner.
                                                  Asks for what is missing; run it again to carry on after a failure.
  yard runner setup [--rebuild]                   Check Docker (offers to install it on Linux) and build or pull the box image
  yard runner enroll --token <token> [--api <url>]
                                                  Register this machine with an API
  yard runner start                               Connect and serve workspaces (in this terminal)
  yard runner service install | uninstall [--no-wait]
                                                  Keep the runner running in the background (launchd on macOS, systemd on Linux)
  yard runner service status [--json]             Is the service installed and running, is its link up, its last log lines
  yard runner service start | stop | restart [--no-wait]
                                                  Control the background service; start and restart follow it until it is online
  yard runner service logs [-f] [-n <lines>]      Show (or follow) the service's log
  yard runner list [--json]                       Every runner service on this machine, with its data directory and state
  yard runner config show [--json]                This runner's settings and where each comes from
  yard runner config set token|mode|api|data-dir <value> [--no-restart]
                                                  Change one setting; the service is restarted and followed until online
  yard runner direct set --listen <host:port> [--cert <file> --key <file>]
                                                  Serve browsers on this runner's own address (an org admin sets the URL on the Runners page)
  yard runner direct off                          Stop serving browsers directly
  yard runner doctor                              Check this machine can host workspaces
  yard runner status                              Show the saved configuration
  yard runner adopt-data-dir --yes                Let the next runner to connect claim this data directory (it belonged to another runner)
  yard update [--check] [--force]                 Install the newest build (from the API this machine is enrolled with, else api.useyard.app)
                                                  and restart every runner service on this machine. --force installs it again
  yard version

  Every runner command takes --data-dir <path> to pick the runner: one runner per data directory, each with its own
  service (default: /var/lib/yard as root on Linux, ~/.yard otherwise).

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

Several runners on one machine (say one per organization): give each its own data directory. yard runner up offers
that when this machine already has a runner and the token is another one's; start and up never run two runners on
one data directory.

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

/** `--data-dir` named the data directory (main() moves it into RUNNER_DATA_DIR). */
let dataDirGiven = false;

/** ` --data-dir <dir>` for commands printed for a runner outside the default data directory, so they address that runner. */
const dataDirFlag = (dataDir: string) => (resolve(dataDir) === resolve(defaultDataDir()) ? "" : ` --data-dir ${dataDir}`);

/** Whether the person can be asked: a terminal on stdin, or one behind `curl … | sh`. */
function hasTerminal(): boolean {
	if (process.stdin.isTTY) return true;
	if (process.platform === "win32") return false;
	try {
		closeSync(openSync("/dev/tty", "r"));
		return true;
	} catch {
		return false;
	}
}

/** Runs a command with its output shown, indented, as it comes (installing Docker, starting it). */
async function streamCommand(argv: string[], onLine: (line: string) => void): Promise<number> {
	let proc: ReturnType<typeof Bun.spawn>;
	try {
		proc = Bun.spawn(argv, { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	} catch (err) {
		onLine(err instanceof Error ? err.message : String(err));
		return 127;
	}
	const pump = async (stream: ReadableStream<Uint8Array>) => {
		const decoder = new TextDecoder();
		let rest = "";
		for await (const chunk of stream) {
			const lines = (rest + decoder.decode(chunk, { stream: true })).split(/\r?\n/);
			rest = lines.pop() ?? "";
			for (const line of lines) if (line.trim()) onLine(line.trimEnd());
		}
		if (rest.trim()) onLine(rest.trimEnd());
	};
	await Promise.all([pump(proc.stdout as ReadableStream<Uint8Array>), pump(proc.stderr as ReadableStream<Uint8Array>)]);
	return proc.exited;
}

/** An API URL a token may be sent to: HTTPS, or local, or allowed with --insecure. */
function apiUrlProblem(apiUrl: string): string | null {
	let parsed: URL;
	try {
		parsed = new URL(apiUrl);
	} catch {
		return `not a URL: ${apiUrl}`;
	}
	const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
	if (parsed.protocol !== "https:" && !local && !has("insecure")) return "refusing a non-HTTPS API URL (the runner token would travel in the clear). Pass --insecure to allow it.";
	return null;
}

/**
 * The handshake alone: does the API accept this token. Saves nothing. Refused fails in seconds; an API that cannot be
 * reached is not a refusal. `device: false` asks without this data directory's device key, so a runner that is not
 * pinned yet is not pinned to it (see `chooseDataDir`).
 */
async function checkToken(config: RunnerConfig, apiUrl: string, token: string, options: { device?: boolean } = {}): Promise<TokenCheck> {
	const problem = apiUrlProblem(apiUrl);
	if (problem) return { ok: false, refused: true, reason: problem };
	redact(token);
	// Only the handshake: nothing is served until `start`, which sends its capabilities again with every hello.
	// The device goes with the first hello, so the runner is pinned to this machine from the start.
	const link = new Link({ apiUrl, token, registry: new RpcRegistry(), capabilities: () => detectCapabilities(config), ...(options.device === false ? {} : { device: () => loadDevice(config.dataDir, hostExec) }) });
	muteLog(true);
	link.start();
	try {
		await waitFor(() => link.runnerId !== null || link.refusal !== null || link.duplicate, 15_000);
		if (link.runnerId) return { ok: true, runnerId: link.runnerId };
		if (link.refusal) return { ok: false, refused: true, reason: link.refusal };
		// The API knows the token, but this runner is connected already (its service, still on the old settings).
		if (link.duplicate) return { ok: true, runnerId: readOwner(config.dataDir)?.runnerId ?? readRuntimeStatus(config.dataDir)?.runnerId ?? "connected elsewhere" };
		if (link.pendingApproval) return { ok: false, refused: false, reason: "an admin has to approve this machine on the Runners page first" };
		return { ok: false, refused: false, reason: `could not reach ${apiUrl}` };
	} finally {
		link.stop();
		muteLog(false);
	}
}

type Enrolled = { ok: true; runnerId: string; confirmed: true } | { ok: true; confirmed: false; reason: string } | { ok: false; reason: string };

/**
 * Checks the token, then saves it. Called before anything that can fail (Docker, the box image), so a token once
 * given is never lost. An API that cannot be reached right now is no reason to stop: the token is saved unconfirmed,
 * and the first start confirms it.
 */
async function enroll(config: RunnerConfig, apiUrl: string, token: string): Promise<Enrolled> {
	const result = await checkToken(config, apiUrl, token);
	if (!result.ok && result.refused) return { ok: false, reason: result.reason };
	if (result.ok) {
		const owner = readOwner(config.dataDir);
		if (owner?.runnerId && owner.runnerId !== result.runnerId)
			return {
				ok: false,
				reason: `${config.dataDir} belongs to runner ${owner.runnerId}, not to this token's runner ${result.runnerId}. Give this runner its own data directory (--data-dir <path>), or, when ${owner.runnerId} is gone for good: yard runner adopt-data-dir --yes${dataDirFlag(config.dataDir)}`,
			};
	}
	updatePersistedConfig(config.dataDir, { apiUrl, token, enrolledAt: result.ok ? new Date().toISOString() : undefined });
	return result.ok ? { ok: true, runnerId: result.runnerId, confirmed: true } : { ok: true, confirmed: false, reason: result.reason };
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

/** `ask`, with what is typed not shown (a token). */
function askSecret(question: string): string | null {
	if (process.platform === "win32") return ask(question);
	const stty = (setting: string) => Bun.spawnSync(["sh", "-c", `stty ${setting} < /dev/tty`], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;
	const hidden = stty("-echo");
	try {
		return ask(question);
	} finally {
		if (hidden) {
			stty("echo");
			process.stdout.write("\n");
		}
	}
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
		fail(stepLine("Box image", "failed", `direct mode needs these on this machine: ${missing.join(", ")}`));
		return false;
	}
	const agents: string[] = [];
	for (const tool of ["claude", "codex", "cursor-agent"]) if (await present(tool)) agents.push(tool);
	const dir = await materializeBoxContext(directToolsDir(config.dataDir));
	// Workspace users run these helpers, so they must be able to reach them; git runs the credential helper directly.
	chmodSync(dir, 0o755);
	for (const script of ["askpass.sh", "yard-display.sh", "yard-pty.py"]) chmodSync(join(dir, script), 0o755);
	say(stepLine("Docker", "skipped", "not needed in direct mode"));
	say(stepLine("Box image", "done", `none in direct mode: git, python3, bash and tar found; ${agents.length ? `agent CLIs: ${agents.join(", ")}` : "no agent CLI found (claude, codex, cursor-agent): install one before running agents here"}`));
	return true;
}

const dockerVersion = () => hostExec(["docker", "version", "--format", "{{.Server.Version}}"], { timeoutMs: 15_000 });

/**
 * Docker is there and running, or made so: on Linux as root it offers to install Docker Engine (get.docker.com) or to
 * start a stopped daemon; `--install-docker` does it without asking, `--no-install-docker` never offers. Everywhere
 * else it says what to run.
 */
async function checkDocker(): Promise<boolean> {
	let res = await dockerVersion();
	let problem = dockerProblem(res);
	let did: string | null = null;
	if (problem !== "ok") {
		const flag = has("install-docker") ? "install" : has("no-install-docker") ? "never" : undefined;
		const plan = dockerPlan({ problem, platform: process.platform, root: isRoot(), tty: hasTerminal(), flag });
		if (plan.action === "fail") {
			fail(stepLine("Docker", "failed", "Docker is not available"));
			for (const line of plan.lines) fail(line);
			if (res.stderr.trim()) fail(`  (${res.stderr.trim().split("\n")[0]})`);
			return false;
		}
		if (plan.action === "ask" && !yes(ask(plan.question))) {
			fail(stepLine("Docker", "failed", `not changed. To ${plan.what} yourself, run:`));
			for (const argv of plan.commands) fail(`  ${argv[0] === "sh" ? argv[2] : argv.join(" ")}`);
			fail("Then run: yard runner up");
			return false;
		}
		for (const argv of plan.commands) {
			const shown = argv[0] === "sh" ? argv[2]! : argv.join(" ");
			say(detailLine(`$ ${shown}`));
			const code = await streamCommand(argv, (line) => say(detailLine(`  ${line}`)));
			if (code !== 0) {
				fail(stepLine("Docker", "failed", `${shown} exited with code ${code}`));
				fail("Install Docker Engine by hand (https://docs.docker.com/engine/install/), then run: yard runner up");
				return false;
			}
		}
		did = problem === "cli-missing" ? "installed just now" : "started just now";
		res = await dockerVersion();
		problem = dockerProblem(res);
		if (problem !== "ok") {
			fail(stepLine("Docker", "failed", `still not running after trying to ${plan.what}`));
			if (res.stderr.trim()) fail(`  (${res.stderr.trim().split("\n")[0]})`);
			fail("Look at: systemctl status docker, then run: yard runner up");
			return false;
		}
	}
	say(stepLine("Docker", "done", `docker ${res.stdout.trim()}${did ? ` (${did})` : ""}`));
	return true;
}

/** Builds or pulls the box image; with a usable NVIDIA GPU also the GPU variant, which is then the image boxes use. */
async function setup(config: RunnerConfig, force: boolean): Promise<boolean> {
	if (config.mode === "direct") return setupDirect(config);
	if (config.driver !== "docker") return true;
	if (!(await checkDocker())) return false;
	const caps = await detectCapabilities(config);
	const gpu = caps.gpu.length > 0 && !has("no-gpu");
	try {
		const result = await ensureBoxImage({ image: config.boxImage, contextDir: join(config.dataDir, "box"), gpu, force, exec: hostExec, onLine: (l) => say(detailLine(l)) });
		say(stepLine("Box image", "done", `${config.boxImage} ${result}`));
		if (gpu && result === "built") {
			const gpuImage = `${config.boxImage.replace(/:[^/]*$/, "")}:gpu`;
			updatePersistedConfig(config.dataDir, { boxImage: gpuImage });
			config.boxImage = gpuImage;
			say(detailLine(`GPU found (${caps.gpu.join(", ")}): boxes use ${gpuImage}`));
		}
		return true;
	} catch (err) {
		fail(stepLine("Box image", "failed", err instanceof Error ? err.message : String(err)));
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
	const job = process.env.XPC_SERVICE_NAME;
	if (job === serviceLabel || job?.startsWith(`${serviceLabel}.`)) return "launchd";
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
	const t = currentTarget();
	const inst = findInstance(dataDir, t);
	const state = existsSync(serviceFile(t, inst)) ? await serviceState(hostExec, t, inst).catch(() => null) : null;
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

/** Runs the daemon until SIGINT/SIGTERM or a fatal link error. `onConnected` runs once, at the first welcome (the setup's "Online" step). */
async function start(config: RunnerConfig, hooks: { onConnected?: (runnerId: string) => void } = {}): Promise<number> {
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
				if (!connected || !runnerId) return;
				// A token saved while the API could not be reached is confirmed by its first connection.
				const saved = loadPersistedConfig(config.dataDir);
				if (!config.tokenFromEnv && saved?.token && !saved.enrolledAt) updatePersistedConfig(config.dataDir, { enrolledAt: new Date().toISOString() });
				const once = hooks.onConnected;
				hooks.onConnected = undefined;
				once?.(runnerId);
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
	// Every runner service on this machine runs this same executable.
	const t = currentTarget();
	const restarted = await restartAllServices(hostExec, t);
	for (const r of restarted) say(r.restarted ? `service ${serviceName(r.instance, t)} restarted (${r.instance.dataDir}) ✓` : `could not restart ${serviceName(r.instance, t)} (${r.instance.dataDir}): yard runner service status${dataDirFlag(r.instance.dataDir)}`);
	if (!restarted.length) say("restart the runner to use it (stop the running one, then: yard runner start)");
	sayPathNotice();
	return 0;
}

/** The commands to look after a runner's service, with `--data-dir` when it is not the default one. */
function manageLines(config: RunnerConfig): string[] {
	const d = dataDirFlag(config.dataDir);
	const lines = [`  status: yard runner service status${d} · logs: yard runner service logs -f${d} · settings: yard runner config show${d}`];
	const all = installedServices();
	if (all.length > 1) lines.push(`  this machine runs ${all.length} runners: ${all.map((s) => s.instance.dataDir).join(", ")} (yard runner list)`);
	return lines;
}

/**
 * Installs, enables and starts the data directory's service, then follows it until the runner is online or has
 * failed (unless `--no-wait`). Refuses on a machine that is not enrolled: that service would only exit with code 78.
 */
async function service(config: RunnerConfig, options: { guided?: boolean } = {}): Promise<number> {
	const d = dataDirFlag(config.dataDir);
	if (!config.apiUrl || !config.token) {
		fail(options.guided ? stepLine("Service", "failed", "not enrolled") : "not enrolled yet: the service would only stop again at once.");
		fail(`Run: yard runner up --token <token>${d}`);
		return 1;
	}
	const extra: Record<string, string> = {};
	for (const key of ["RUNNER_SHARE_HOST_DISPLAY", "RUNNER_BOX_IDLE_MINUTES", "RUNNER_AGENT_CONCURRENCY", "RUNNER_TRASH_HOURS", "RUNNER_ARCHIVE_DAYS", "RUNNER_KEEP_AWAKE", "RUNNER_AUTO_UPDATE", "RUNNER_DRIVER", "RUNNER_UNSAFE_NO_ISOLATION"]) {
		if (process.env[key]) extra[key] = process.env[key]!;
	}
	const t = currentTarget();
	const inst = findInstance(config.dataDir, t);
	const since = new Date();
	const logOffset = logSize(config.dataDir);
	try {
		await installService({ dataDir: config.dataDir, mode: config.mode, posixMode: config.posixMode, boxImage: config.boxImage, argv: selfArgv(), extra }, hostExec, t, inst);
	} catch (err) {
		fail(options.guided ? stepLine("Service", "failed", err instanceof Error ? err.message : String(err)) : err instanceof Error ? err.message : String(err));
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
		say(options.guided ? "Setup complete. This runner shows as online under Yard → Runners." : "The runner is online.");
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
	say(stepLine("Online", "waiting", "waiting for the runner to connect"));
	const argv = serviceManager(t) === "systemd" ? logsCommand(config.dataDir, t, { follow: true, since: from.since }, inst) : ["tail", "-c", `+${from.logOffset + 1}`, "-F", logFile(config.dataDir)];
	let follower: ReturnType<typeof Bun.spawn> | null = null;
	try {
		follower = Bun.spawn(argv, { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
		void (async () => {
			const decoder = new TextDecoder();
			let rest = "";
			for await (const chunk of follower!.stdout as ReadableStream<Uint8Array>) {
				const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
				rest = lines.pop() ?? "";
				for (const line of lines) if (line.trim() && !/^-- (No entries|Logs begin|Journal begins)/.test(line)) say(detailLine(readableLog(line)));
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
			if (state.running && runtime && runtime.pid === state.pid && runtime.connected && runtime.runnerId) {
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
	fail(stepLine("Online", "failed", "the runner did not come online"));
	fail(`  why:  ${failure.cause}`);
	if (logs.length) {
		fail("  last log lines:");
		for (const line of logs) fail(detailLine(readableLog(line)));
	}
	fail(`  fix:  ${failure.fix}`);
	return 1;
}

/** `yard runner list`: every runner service on this machine, its data directory and state. */
async function listCommand(): Promise<number> {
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
			link: runtime && state.running && runtime.pid === state.pid ? (runtime.connected ? `connected as ${runtime.runnerId}` : "not connected") : null,
			apiUrl: saved?.apiUrl ?? null,
			enrolled: !!saved?.token,
		});
	}
	if (has("json")) {
		say(JSON.stringify(rows, null, 2));
		return 0;
	}
	if (!rows.length) {
		say(`No runner service is installed on this machine (${serviceKind(t)}). Set one up with: yard runner up --token <token>`);
		return 0;
	}
	say(`${rows.length} runner${rows.length === 1 ? "" : "s"} on this machine (${serviceKind(t)}):`);
	for (const r of rows) {
		say(`  ${r.dataDir}`);
		say(`    service ${r.service} · ${r.state}${r.enabled ? " · enabled" : ""}${r.link ? ` · ${r.link}` : ""}${r.enrolled ? "" : " · not enrolled"}`);
		say(`    manage: yard runner service status|logs|restart${dataDirFlag(r.dataDir)}`);
	}
	return 0;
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
	say(`Background service ${serviceName(inst, t)} (${serviceKind(t)}) for ${config.dataDir}`);
	if (!installed) {
		say(`  installed  no. Install it with: yard runner service install${d}`);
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
	say(`  log        ${manager === "launchd" ? logTarget : `the journal (${logsCommand(config.dataDir, t, { follow: true }, inst).slice(0, 4).join(" ")})`} · follow: yard runner service logs -f${d}`);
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
	const inst = findInstance(config.dataDir, t);
	const d = dataDirFlag(config.dataDir);
	const manager = serviceManager(t);
	if (!manager) {
		fail(`there is no background service on ${process.platform}: run the runner in a terminal with: yard runner start`);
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
		say(`The background service would only wait for it. Stop that runner first, then: yard runner service start${d}`);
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
		return now.running && (action === "start" || now.pid !== before.pid);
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
	if (code === 0) say("The runner is online.");
	return code;
}

/** `yard runner service logs [-f] [-n <lines>]`: the log, in this terminal. */
async function serviceLogsCommand(config: RunnerConfig): Promise<number> {
	const t = currentTarget();
	const inst = findInstance(config.dataDir, t);
	if (!serviceManager(t)) {
		fail(`there is no background service on ${process.platform}`);
		return 1;
	}
	if (serviceManager(t) === "launchd" && !existsSync(logFile(config.dataDir))) {
		say(`no log yet at ${logFile(config.dataDir)}`);
		return 0;
	}
	const lines = Number(arg("lines") ?? arg("n") ?? 50);
	const argv = logsCommand(config.dataDir, t, { follow: has("follow") || process.argv.includes("-f"), lines: Number.isFinite(lines) ? lines : 50 }, inst);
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

/** Data directories under `base` named like a second runner's (`runner-2`, …). */
function runnerDirs(base: string): string[] {
	try {
		return readdirSync(base)
			.filter((name) => /^runner-\d+$/.test(name))
			.map((name) => join(base, name));
	} catch {
		return [];
	}
}

/** A runner has used this data directory: a saved token, or an owner record a runner claimed. */
const holdsRunner = (dir: string) => !!loadPersistedConfig(dir)?.token || !!readOwner(dir)?.runnerId;

/**
 * Where a second runner goes: the folder this token's runner already uses (set up earlier), else the first free
 * `runner-N` under the default data directory, as in the compose setup.
 */
function secondRunnerDir(base: string, token: string): { dir: string; existing: boolean } {
	for (const dir of [...installedServices().map((s) => s.instance.dataDir), ...runnerDirs(base)]) {
		if (dir !== base && loadPersistedConfig(dir)?.token === token) return { dir, existing: true };
	}
	for (let n = 2; ; n++) {
		const dir = join(base, `runner-${n}`);
		const checked = validateDataDir(dir);
		if ("dir" in checked && !holdsRunner(dir)) return { dir, existing: false };
	}
}

type DataDirChoice = { dir: string; note?: string };

/**
 * Step 1 of the setup. `--data-dir` (or RUNNER_DATA_DIR) decides. A fresh machine asks, with the default shown. A
 * data directory that already has another runner (a different token) is never taken over silently: the person
 * chooses between a second runner next to it and replacing it, and without a terminal nothing is changed.
 */
async function chooseDataDir(token: string | undefined, tty: boolean): Promise<DataDirChoice | number> {
	const current = loadConfig().dataDir;
	if (dataDirGiven || process.env.RUNNER_DATA_DIR) return { dir: current };
	const saved = loadPersistedConfig(current);
	const owner = readOwner(current);
	if (!holdsRunner(current)) {
		if (!tty || has("yes")) return { dir: current };
		for (let tries = 0; tries < 3; tries++) {
			const answer = ask(`Where should this runner keep its data? [${current}]: `);
			if (!answer) return { dir: current };
			const checked = validateDataDir(answer);
			if ("dir" in checked) return { dir: checked.dir };
			fail(checked.error);
		}
		return 1;
	}
	if (!token || token === saved?.token) return { dir: current };
	const second = secondRunnerDir(current, token);
	if (second.existing) return { dir: second.dir, note: "this token's runner, set up earlier" };
	if (owner?.runnerId) {
		// A new token for the same runner (rotated in Yard) is an update, not another runner. Asked without the device
		// key first: another runner's token must not get pinned to this directory's key, which would hold it for an
		// admin once it runs from a directory of its own. Only a runner already pinned (this one) is asked with it.
		const api = (arg("api") ?? saved?.apiUrl ?? DEFAULT_API_URL).replace(/\/$/, "");
		let check = await checkToken(loadConfig(), api, token, { device: false });
		if (!check.ok && check.refused && /refused this machine/.test(check.reason)) check = await checkToken(loadConfig(), api, token);
		if (check.ok && check.runnerId === owner.runnerId) return { dir: current, note: "a new token for the runner that is here" };
		if (!check.ok && check.refused) {
			fail(stepLine("Token", "failed", check.reason));
			return 1;
		}
	}
	if (has("replace")) return { dir: current, note: "replacing the runner that was here" };
	const t = currentTarget();
	const inst = findInstance(current, t);
	const state = serviceManager(t) && existsSync(serviceFile(t, inst)) ? await serviceState(hostExec, t, inst) : null;
	const runnerId = owner?.runnerId ?? readRuntimeStatus(current)?.runnerId;
	say(`This machine already has a runner in ${current}`);
	say(`  ${[runnerId ? `runner ${runnerId}` : "a runner", saved?.apiUrl ? `connected to ${saved.apiUrl}` : null, state ? `service ${serviceName(inst, t)} (${state.running ? "running" : state.state})` : "no service"].filter(Boolean).join("  ·  ")}`);
	say("What should this token do?");
	say(`  1) Add a second runner next to it, in ${second.dir} (recommended)`);
	say(`  2) Replace that runner: move its service to this token (its workspaces stay in ${current})`);
	const replaceSteps = owner?.runnerId ? `yard runner service stop && yard runner adopt-data-dir --yes, then: yard runner up --token <token> --replace` : "yard runner up --token <token> --replace";
	let answer: string | null;
	if (has("yes")) answer = "1";
	else {
		answer = ask("Choose 1 or 2 [1]: ");
		if (answer === null) {
			fail("Nothing was changed: there is no terminal to ask on. Run one of:");
			fail(`  add a second runner:  yard runner up --token <token> --data-dir ${second.dir}   (the install script takes --data-dir too)`);
			fail(`  replace that runner:  ${replaceSteps}`);
			return 1;
		}
	}
	if (answer.trim() === "2") {
		if (owner?.runnerId) {
			// Its workspaces belong to that runner: the new one would be refused the data directory at its first connection.
			fail(`The workspaces in ${current} belong to runner ${owner.runnerId}. Release them first, only if that runner is gone for good:`);
			fail(`  ${replaceSteps}`);
			return 1;
		}
		return { dir: current, note: "replacing the runner that was here" };
	}
	return { dir: second.dir, note: `a second runner on this machine, next to ${current}` };
}

/**
 * `yard runner up`: the guided setup. Data directory, token, mode, Docker, box image, service, online: each step is
 * printed done or failed, questions are asked only for what is missing (each has a flag), and running it again
 * carries on from what was saved. "Setup complete" only once the runner is connected.
 */
async function up(): Promise<number> {
	const tokenArg = arg("token");
	const tty = hasTerminal();
	let before = loadConfig();
	if (arg("api") && !tokenArg && before.token) {
		fail("usage: yard runner up --token <token> [--api <url>]   (--api goes with a token; to change only the API: yard runner config set api <url>)");
		return 1;
	}
	let holder = otherInstance(before.dataDir);
	if (holder !== null && !has("service") && waitsForLock()) {
		// A container's pid 1 (a redeploy starting the new container before the old one stops) or a service: refusing means
		// exiting, and Docker or the service manager would start this again in a loop. Wait, then go on as on a free machine.
		const token = tokenArg ?? before.token;
		say(heldByOtherRunner(before.dataDir, token) ? `${sharedDataDirFix(before.dataDir)}. Waiting for it to stop…` : `another runner (pid ${holder}) still uses this data directory: waiting for it to stop…`);
		await waitForOtherRunner(before.dataDir, holder, token);
	}
	say(`Setting up a Yard runner (yard ${RUNNER_VERSION})`);
	if (process.platform === "win32") say("Windows support is experimental: Linux boxes run through Docker Desktop.");
	sayPathNotice();

	// 1. Data directory
	const chosen = await chooseDataDir(tokenArg, tty);
	if (typeof chosen === "number") return chosen;
	process.env.RUNNER_DATA_DIR = chosen.dir;
	before = loadConfig();
	const d = dataDirFlag(before.dataDir);
	say(stepLine("Data directory", "done", `${before.dataDir}${chosen.note ? ` (${chosen.note})` : ""}`));

	const t = currentTarget();
	const inst = findInstance(before.dataDir, t);
	holder = otherInstance(before.dataDir);
	const kind = holder !== null ? await holderKind(before.dataDir, holder) : null;
	const saved = loadPersistedConfig(before.dataDir);
	const skips = resumeSkips({ token: !!before.token, mode: saved?.mode ?? null, service: !!serviceManager(t) && existsSync(serviceFile(t, inst)) });
	if (holder !== null && !kind) {
		// A runner started in a terminal: the setup would only fight it for the link.
		alreadyRunning(holder, null, readRuntimeStatus(before.dataDir), { dataDir: before.dataDir, token: tokenArg ?? before.token });
		say("Stop it first (Ctrl-C in its terminal), then run this again.");
		return 0;
	}
	let asService: boolean;
	if (!serviceManager(t) || has("no-service")) asService = false;
	else if (has("service") || holder !== null || skips.includes("Service") || has("yes")) asService = true;
	else if (saved?.service !== undefined) asService = saved.service;
	else if (tty) asService = yes(ask("Run this runner as a background service, started at boot? [Y/n] "));
	// No terminal and no flag: a container, or a script that wants the runner in the foreground, as before.
	else asService = false;

	// 2. Token: checked and saved before anything that can fail, so it is never asked for twice.
	let token = tokenArg ?? null;
	if (!token && !before.token) {
		token = tty ? askSecret("Runner token (Yard → Runners → Register runner): ") : null;
		if (!token) {
			fail(stepLine("Token", "failed", "no token given"));
			fail(`usage: yard runner up --token <token> [--api <url>]${d}   (the token is shown in Yard → Runners → Register runner)`);
			return 1;
		}
	}
	if (token) {
		const apiUrl = (arg("api") ?? (tokenArg ? DEFAULT_API_URL : (before.apiUrl ?? DEFAULT_API_URL))).replace(/\/$/, "");
		if (token === before.token && apiUrl === before.apiUrl && holder !== null) say(stepLine("Token", "done", "saved; the running service uses it"));
		else {
			const enrolled = await enroll(before, apiUrl, token);
			if (!enrolled.ok) {
				fail(stepLine("Token", "failed", enrolled.reason));
				fail("Nothing else was changed. Check the token in Yard → Runners (a new one is made with Register runner), then run this again.");
				return 1;
			}
			say(stepLine("Token", "done", enrolled.confirmed ? `checked and saved (runner ${enrolled.runnerId})` : `saved, not confirmed yet: ${enrolled.reason}. It is confirmed when the runner connects.`));
		}
	} else say(stepLine("Token", "done", before.tokenFromEnv ? "from the environment (RUNNER_TOKEN)" : `saved earlier${saved?.enrolledAt ? "" : ", not confirmed yet"}`));
	if (!loadConfig().apiUrl) {
		fail(stepLine("Token", "failed", "no API URL. Run: yard runner up --token <token> [--api <url>]   (or set RUNNER_API_URL and RUNNER_TOKEN)"));
		return 1;
	}

	if (serviceManager(t) && (tty || has("service") || has("no-service")) && loadPersistedConfig(before.dataDir)?.service !== asService) updatePersistedConfig(before.dataDir, { service: asService });

	// 3. Mode
	if (!(await chooseMode(loadConfig()))) return 1;
	let config = loadConfig();
	say(stepLine("Mode", "done", config.mode === "direct" ? `direct: no containers${config.posixMode === "host" ? ", one POSIX user per workspace" : ", everything runs as this account"}` : `docker: one container per workspace${config.posixMode === "host" ? ", one POSIX user per workspace" : ""}`));

	// 4, 5. Docker and the box image
	if (!(await setup(config, has("rebuild")))) {
		fail(`Fix that, then run: yard runner up${d}   (the token is saved and not asked for again)`);
		return 1;
	}
	config = loadConfig();
	const available = await checkForUpdate(config.apiUrl!, { timeoutMs: 4_000 }).catch(() => null);
	if (available) say(updateNotice(available));

	// 6, 7. Service, and online
	if (asService) return service(config, { guided: true });
	say(stepLine("Service", "skipped", serviceManager(t) ? "runs in this terminal (add --service to keep it running in the background)" : `no background service on ${process.platform}: runs in this terminal`));
	say(stepLine("Online", "waiting", "connecting… (Ctrl-C stops the runner)"));
	return start(config, {
		onConnected: (runnerId) => {
			say(stepLine("Online", "done", `connected to ${config.apiUrl} as ${runnerId}`));
			say("Setup complete. This runner shows as online under Yard → Runners while this terminal runs it (Ctrl-C stops it).");
		},
	});
}

/** The workspaces running on this runner right now: a mode change would cut them off. */
async function runningWorkspaces(config: RunnerConfig): Promise<string[]> {
	if (config.mode === "direct") {
		const holder = runningInstance(config.dataDir);
		return holder !== null ? [`every workspace of the running runner (pid ${holder}): in direct mode they run as its own processes`] : [];
	}
	const owner = readOwner(config.dataDir);
	const res = await hostExec(["docker", "ps", "--filter", "label=yard.box", ...(owner ? ["--filter", `label=yard.runner=${owner.instanceId}`] : []), "--format", '{{.Label "yard.workspace"}}'], { timeoutMs: 15_000 });
	if (res.code !== 0) return [];
	return [...new Set(res.stdout.split("\n").map((l) => l.trim()).filter(Boolean))];
}

/** `yard runner config show | set <key> <value>`. */
async function configCommand(): Promise<number> {
	const sub = process.argv[3];
	const config = loadConfig();
	const t = currentTarget();
	const inst = findInstance(config.dataDir, t);
	const d = dataDirFlag(config.dataDir);
	const installed = !!serviceManager(t) && existsSync(serviceFile(t, inst));
	const usage = `usage: yard runner config show [--json] | yard runner config set ${CONFIG_KEYS.join("|")} <value> [--no-restart]${d}`;
	if (!sub || sub === "show") {
		const state = installed ? await serviceState(hostExec, t, inst) : null;
		const view = configView({
			dataDir: config.dataDir,
			dataDirSource: dataDirGiven ? "flag" : process.env.RUNNER_DATA_DIR ? "environment" : "default",
			env: process.env,
			persisted: loadPersistedConfig(config.dataDir),
			defaultApiUrl: DEFAULT_API_URL,
			runnerId: readOwner(config.dataDir)?.runnerId ?? readRuntimeStatus(config.dataDir)?.runnerId ?? null,
			service: state ? { name: serviceName(inst, t), state: state.running ? "running" : state.state, enabled: state.enabled } : null,
		});
		if (has("json")) say(JSON.stringify(view, null, 2));
		else for (const line of formatConfigView(view)) say(line);
		return 0;
	}
	if (sub !== "set") {
		fail(usage);
		return 1;
	}
	const key = process.argv[4];
	const raw = process.argv[5];
	const value = raw && !raw.startsWith("--") ? raw : undefined;
	if (!isConfigKey(key)) {
		fail(`unknown setting "${key ?? ""}". Settings: ${CONFIG_KEYS.join(", ")}`);
		fail(usage);
		return 1;
	}
	const envWins = key === "data-dir" ? null : envWinsNotice(key, process.env, "this shell, or the compose file or unit that starts the runner");
	if (envWins) {
		fail(envWins);
		return 1;
	}
	/** After a change: the service is installed again with it (its unit carries the mode) and followed until online. */
	const apply = async (): Promise<number> => {
		if (!installed) {
			say("saved. It applies at the next yard runner start.");
			return 0;
		}
		if (has("no-restart")) {
			say(`saved. It applies when the service restarts: yard runner service restart${d}`);
			return 0;
		}
		return service(loadConfig());
	};
	/** The handshake, and the data directory's owner must be the token's runner. */
	const check = async (apiUrl: string, token: string): Promise<TokenCheck> => {
		const result = await checkToken(config, apiUrl, token);
		const owner = readOwner(config.dataDir);
		if (result.ok && owner?.runnerId && owner.runnerId !== result.runnerId)
			return { ok: false, refused: true, reason: `that token is runner ${result.runnerId}'s, and ${config.dataDir} belongs to runner ${owner.runnerId}. Set up a second runner instead: yard runner up --token <token>` };
		return result;
	};
	const save = (patch: Parameters<typeof updatePersistedConfig>[1]) => updatePersistedConfig(config.dataDir, patch);

	if (key === "token" || key === "api") {
		const token = key === "token" ? (value ?? (hasTerminal() ? askSecret("New runner token: ") : null)) : config.token;
		if (!token) {
			fail(key === "token" ? `usage: yard runner config set token <token>${d}` : `not enrolled yet: yard runner up --token <token>${d}`);
			return 1;
		}
		const apiUrl = key === "api" ? (value ?? "").replace(/\/$/, "") : (config.apiUrl ?? DEFAULT_API_URL);
		const problem = apiUrlProblem(apiUrl);
		if (problem) {
			fail(key === "api" && !value ? `usage: yard runner config set api <url>${d}` : problem);
			return 1;
		}
		const result = await setToken({ token, apiUrl, check, save });
		if (!result.ok) {
			fail(`not saved: ${result.refused ? result.reason : `${result.reason}, so the ${key} could not be checked`}. The runner keeps its current settings.`);
			return 1;
		}
		say(`${key === "token" ? "token" : `api ${apiUrl}`} checked and saved (runner ${result.runnerId}).`);
		return apply();
	}

	if (key === "mode") {
		const parsed = RunnerMode.safeParse(value);
		if (!parsed.success) {
			fail(`usage: yard runner config set mode docker|direct${d}`);
			return 1;
		}
		const mode = parsed.data;
		if (mode === config.mode) {
			say(`this runner already runs in ${mode} mode.`);
			return 0;
		}
		const busy = await runningWorkspaces(config);
		if (busy.length) {
			fail(`workspaces are running on this runner: ${busy.join(", ")}.`);
			fail(`Stop them first (in Yard, or: yard runner service stop${d}). Their data stays where it is.`);
			return 1;
		}
		const next = loadConfig({ ...process.env, RUNNER_MODE: mode });
		if (mode === "direct") {
			say(DIRECT_WARNING(next.posixMode === "host"));
			if (!has("yes")) {
				const answer = ask('Type "direct" to run without containers: ');
				if (answer === null) {
					fail("direct mode needs confirmation: run this in a terminal, or pass --yes.");
					return 1;
				}
				if (answer.toLowerCase() !== "direct") {
					say("not changed.");
					return 1;
				}
			}
		}
		if (!(await setup(next, false))) return 1;
		save({ mode });
		say(`mode set to ${mode}.`);
		return apply();
	}

	// data-dir: points the service at another data directory. Nothing is moved.
	if (!value) {
		fail(`usage: yard runner config set data-dir <path>${d}`);
		return 1;
	}
	const checked = validateDataDir(value);
	if ("error" in checked) {
		fail(checked.error);
		return 1;
	}
	const target = checked.dir;
	if (target === config.dataDir) {
		say(`the runner already uses ${target}.`);
		return 0;
	}
	if (!serviceManager(t)) {
		fail(`there is no background service on ${process.platform}: start the runner with --data-dir ${target} instead.`);
		return 1;
	}
	if (!isYardDataDir(target) || !loadPersistedConfig(target)?.token) {
		say(`${target} has no runner yet: a service there would start as a new runner that is not enrolled. ${config.dataDir} is left as it is (nothing is moved).`);
		say(`Set one up there with: yard runner up --data-dir ${target}`);
		if (installed) say(`and remove this one's service afterwards if it should stop: yard runner service uninstall${d}`);
		return 1;
	}
	say(`Pointing the service at ${target}. ${config.dataDir} is left as it is: no data is moved.`);
	if (!has("yes") && hasTerminal() && !yes(ask("Go ahead? [Y/n] "))) {
		say("not changed.");
		return 1;
	}
	if (installed) {
		const removed = await uninstallService(hostExec, t, inst);
		if (removed) say(`removed ${serviceName(inst, t)} (${removed})`);
	}
	process.env.RUNNER_DATA_DIR = target;
	return service(loadConfig());
}

/** Commands that belong to `yard runner`. Given on their own they still work: that is how `yard-runner` was used. */
const RUNNER_COMMANDS = new Set(["up", "setup", "enroll", "start", "service", "doctor", "status", "direct", "adopt-data-dir"]);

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
	// `--data-dir <path>` picks the runner for every command: read before any loadConfig(), and taken out of argv so
	// positional arguments stay where they were.
	const at = process.argv.indexOf("--data-dir");
	if (at > -1) {
		const given = process.argv[at + 1];
		process.argv.splice(at, 2);
		const checked = validateDataDir(given ?? "");
		if ("error" in checked) {
			fail(checked.error);
			return 1;
		}
		process.env.RUNNER_DATA_DIR = checked.dir;
		dataDirGiven = true;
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
						service: serviceFile(currentTarget(), findInstance(config.dataDir)),
						direct: config.directListen ? { listen: config.directListen, tls: !!(config.directCert && config.directKey) ? "certificate files" : "none here (a proxy or tunnel in front must terminate https)" } : null,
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
			const saved = loadPersistedConfig(config.dataDir);
			const file = serviceFile(currentTarget(), findInstance(config.dataDir));
			say(
				JSON.stringify(
					{
						version: RUNNER_VERSION,
						dataDir: config.dataDir,
						configFile: configPath(config.dataDir),
						apiUrl: config.apiUrl,
						enrolled: !!config.token,
						token: !config.token ? "none" : config.tokenFromEnv ? "from the environment" : saved?.enrolledAt ? `saved, confirmed ${saved.enrolledAt}` : "token saved, not confirmed yet",
						mode: config.mode,
						boxImage: config.mode === "docker" ? config.boxImage : null,
						logFile: logFile(config.dataDir),
						runningPid: runningInstance(config.dataDir),
						running: runtime ? { pid: runtime.pid, startedAt: runtime.startedAt, by: runtime.service ?? "terminal", connected: runtime.connected, runnerId: runtime.runnerId, since: runtime.changedAt } : null,
						service: existsSync(file) ? file : null,
						latest: available?.latest ?? RUNNER_VERSION,
					},
					null,
					2,
				),
			);
			if (available) say(updateNotice(available));
			return 0;
		}
		case "adopt-data-dir": {
			const config = loadConfig();
			const owner = readOwner(config.dataDir);
			if (!owner?.runnerId) {
				say(`${config.dataDir} is not claimed by any runner yet; the next one to connect claims it.`);
				return 0;
			}
			const holder = runningInstance(config.dataDir);
			if (holder !== null) {
				fail(`a runner is running from ${config.dataDir} (pid ${holder}); stop it first.`);
				return 1;
			}
			if (!has("yes")) {
				say(`${config.dataDir} belongs to runner ${owner.runnerId} (claimed ${owner.claimedAt ?? "earlier"} on ${owner.host || "another host"}).`);
				say("The next runner to connect from it would take over every workspace in it. Only do this when that runner is gone for good.");
				say("Run again with --yes to go ahead.");
				return 1;
			}
			releaseOwner(config.dataDir);
			say(`Released ${config.dataDir}: the next runner to connect claims it.`);
			return 0;
		}
		case "setup":
			return (await setup(loadConfig(), has("rebuild"))) ? 0 : 1;
		case "direct":
			return directCommand(loadConfig());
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
			const enrolled = await enroll(current, apiUrl, token);
			if (!enrolled.ok) {
				fail(`enrolment failed: ${enrolled.reason}`);
				return 1;
			}
			say(enrolled.confirmed ? `enrolled as ${enrolled.runnerId}` : `token saved, not confirmed yet (${enrolled.reason}); the first start confirms it`);
			say(`start it with: yard runner start${dataDirFlag(current.dataDir)}`);
			return 0;
		}
		case "up":
			return up();
		case "list":
			return listCommand();
		case "config":
			return configCommand();
		case "update":
			return update(loadConfig());
		case "service": {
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
		case "start":
			return start(loadConfig());
		default:
			say(USAGE);
			return command && !["help", "--help", "-h"].includes(command) ? 1 : 0;
	}
}

process.exit(await main());
