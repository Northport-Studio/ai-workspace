#!/usr/bin/env bun
import { chmodSync, closeSync, existsSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { materializeBoxContext } from "./box/context.ts";
import { ensureBoxImage } from "./box/image.ts";
import { detectCapabilities } from "./capabilities.ts";
import { directToolsDir, isRoot, loadConfig, type RunnerConfig } from "./config.ts";
import { hostExec } from "./exec.ts";
import { acquireInstanceLock, releaseInstanceLock, runningInstance } from "./instance-lock.ts";
import { Link } from "./link.ts";
import { log, redact } from "./log.ts";
import { configPath, loadPersistedConfig, RunnerMode, updatePersistedConfig } from "./persist.ts";
import { RpcRegistry } from "./rpc.ts";
import { Runner } from "./runner.ts";
import { installService, logFile, restartService, serviceFile, uninstallService } from "./service.ts";
import { type AvailableUpdate, checkForUpdate, installUpdate, updateNotice } from "./update.ts";
import { RUNNER_VERSION } from "./version.ts";

const USAGE = `yard ${RUNNER_VERSION}

Usage:
  yard runner up --api <url> --token <token> [--mode docker|direct] [--service]
                                                  Prepare this machine, enrol and run
  yard runner setup [--rebuild]                   Check Docker and build or pull the box image
  yard runner enroll --api <url> --token <token>  Register this machine with an API
  yard runner start                               Connect and serve workspaces
  yard runner service install | uninstall         Keep the runner running (launchd on macOS, systemd on Linux)
  yard runner doctor                              Check this machine can host workspaces
  yard runner status                              Show the saved configuration
  yard update [--check]                           Install the newest build from the API this machine is enrolled with
  yard version

Coming later: yard login, yard workspace.

Runner modes:
  docker   (default, recommended) every workspace runs in its own container.
  direct   (discouraged) no containers: agents, terminals and repository code
           run as processes on this machine. Asks for confirmation; --yes skips it.

Settings come from the environment (RUNNER_API_URL, RUNNER_TOKEN, RUNNER_DATA_DIR, …; see docs/runner.md).
`;

function arg(name: string): string | undefined {
	const i = process.argv.indexOf(`--${name}`);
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
	const link = new Link({ apiUrl, token, registry: new RpcRegistry(), capabilities: () => detectCapabilities(config) });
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

const UPDATE_CHECK_EVERY_MS = 6 * 3600_000;

/** Runs the daemon until SIGINT/SIGTERM or a fatal link error. */
async function start(config: RunnerConfig): Promise<number> {
	if (!config.apiUrl || !config.token) {
		fail("this runner is not enrolled. Run: yard runner up --api <url> --token <token>");
		return 1;
	}
	redact(config.token);
	const holder = acquireInstanceLock(config.dataDir);
	if (holder !== null) {
		// Two runners on one token take turns on the link, and neither stays reachable.
		const service = existsSync(serviceFile());
		fail(
			`a runner is already running from ${config.dataDir} (pid ${holder})${service ? ", most likely the background service" : ""}. Only one may run at a time.` +
				(service ? ` Its log: ${logFile(config.dataDir)}. To run it in this terminal instead: yard runner service uninstall, then yard runner start.` : ` Stop it first (kill ${holder}).`),
		);
		return 1;
	}
	process.on("exit", () => releaseInstanceLock(config.dataDir));
	const runner = new Runner(config);
	log.info("runner_starting", { version: RUNNER_VERSION, api: config.apiUrl, mode: config.mode, posixMode: config.posixMode, dataDir: config.dataDir });
	if (config.mode === "direct") log.warn("not_containerized", { note: "direct mode: workspaces run as processes on this machine" });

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
	// One handler failing must not take the daemon, or its link, down with it.
	process.on("uncaughtException", (err) => log.error("uncaught", { error: String(err), stack: err instanceof Error ? err.stack?.split("\n").slice(0, 6).join(" | ") : undefined }));
	process.on("unhandledRejection", (err) => log.error("unhandled_rejection", { error: String(err) }));

	let noticed: string | null = null;
	const stopped = new Promise<void>((resolve) => {
		const stop = () => resolve();
		process.on("SIGINT", stop);
		process.on("SIGTERM", stop);
		runner.connect(config.apiUrl!, config.token!, {
			onFatal: (reason) => {
				state.outcome = "fatal";
				if (/protocol/.test(reason)) fail("this runner is too old for the API. Run: yard update");
				resolve();
			},
		});

		const check = async () => {
			try {
				const update = await checkForUpdate(config.apiUrl!);
				if (!update) return;
				if (noticed !== update.latest) {
					noticed = update.latest;
					log.warn("update_available", { current: update.current, latest: update.latest, kind: update.kind, run: "yard update" });
				}
				// Only between jobs: a terminal or an agent turn is never cut off for an update.
				if (!config.autoUpdate || !compiled || runner.boxes.anyBusy()) return;
				await installUpdate(update, process.execPath, hostExec);
				log.info("updated", { from: update.current, to: update.latest });
				state.outcome = "updated";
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
	releaseInstanceLock(config.dataDir);
	// After an update the service manager starts the new executable; a non-zero exit makes every one of them do so.
	return state.outcome === "fatal" ? 1 : state.outcome === "updated" ? 75 : 0;
}

/** `yard update`: swap the executable for the newest build and restart the service. */
async function update(config: RunnerConfig): Promise<number> {
	if (!config.apiUrl) {
		fail("this runner is not enrolled, so there is no API to ask for builds. Run: yard runner up --api <url> --token <token>");
		return 1;
	}
	let available: AvailableUpdate | null;
	try {
		available = await checkForUpdate(config.apiUrl);
	} catch (err) {
		fail(`could not ask ${config.apiUrl} for the newest build: ${err instanceof Error ? err.message : err}`);
		return 1;
	}
	if (!available) {
		say(`yard ${RUNNER_VERSION} is up to date`);
		return 0;
	}
	if (has("check")) {
		say(updateNotice(available));
		return 0;
	}
	if (!compiled) {
		say(`${available.latest} is available, but this runner runs from a checkout: update the checkout instead (git pull && bun install).`);
		return 1;
	}
	say(`updating ${available.current} → ${available.latest}…`);
	try {
		await installUpdate(available, process.execPath, hostExec);
	} catch (err) {
		fail(`update failed: ${err instanceof Error ? err.message : err}`);
		return 1;
	}
	say(`installed ${available.latest} at ${process.execPath}`);
	if (await restartService(hostExec)) say("service restarted ✓");
	else say("restart the runner to use it (stop the running one, then: yard runner start)");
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
		say(`it starts now and after every reboot. Follow its output with: ${out.logs}`);
		return 0;
	} catch (err) {
		fail(err instanceof Error ? err.message : String(err));
		return 1;
	}
}

/** Commands that belong to `yard runner`. Given on their own they still work: that is how `yard-runner` was used. */
const RUNNER_COMMANDS = new Set(["up", "setup", "enroll", "start", "service", "doctor", "status"]);

async function main(): Promise<number> {
	const top = process.argv[2];
	if (top === "login" || top === "workspace") {
		say(`\`yard ${top}\` is not available yet. For now the CLI runs runners: yard runner --help`);
		return 1;
	}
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
			const available = config.apiUrl ? await checkForUpdate(config.apiUrl, { timeoutMs: 4_000 }).catch(() => null) : null;
			say(
				JSON.stringify(
					{ version: RUNNER_VERSION, configFile: configPath(config.dataDir), apiUrl: config.apiUrl, enrolled: !!config.token, mode: config.mode, boxImage: config.mode === "docker" ? config.boxImage : null, logFile: logFile(config.dataDir), runningPid: runningInstance(config.dataDir), service: existsSync(serviceFile()) ? serviceFile() : null, latest: available?.latest ?? RUNNER_VERSION },
					null,
					2,
				),
			);
			if (available) say(updateNotice(available));
			return 0;
		}
		case "setup":
			return (await setup(loadConfig(), has("rebuild"))) ? 0 : 1;
		case "enroll": {
			const apiUrl = arg("api")?.replace(/\/$/, "");
			const token = arg("token");
			if (!apiUrl || !token) {
				fail("usage: yard runner enroll --api <url> --token <token>");
				return 1;
			}
			if (!(await enroll(loadConfig(), apiUrl, token))) return 1;
			say("start it with: yard runner start");
			return 0;
		}
		case "up": {
			const apiUrl = arg("api")?.replace(/\/$/, "");
			const token = arg("token");
			if ((apiUrl && !token) || (!apiUrl && token)) {
				fail("usage: yard runner up --api <url> --token <token> [--mode docker|direct] [--service]");
				return 1;
			}
			if (!(await chooseMode(loadConfig()))) return 1;
			const config = loadConfig();
			const how = config.mode === "direct" ? "direct (no containers)" : "one container per workspace";
			say(`yard ${RUNNER_VERSION} · data in ${config.dataDir} · ${how} · ${config.posixMode === "host" ? "one POSIX user per workspace" : "files owned by this account"}`);
			if (process.platform === "win32") say("Windows support is experimental: Linux boxes run through Docker Desktop.");
			if (!(await setup(config, has("rebuild")))) return 1;
			if (apiUrl && token) {
				if (!(await enroll(config, apiUrl, token))) return 1;
			} else if (!config.apiUrl || !config.token) {
				// RUNNER_API_URL and RUNNER_TOKEN count as enrolled: that is how a container is configured.
				fail("not enrolled yet. Run: yard runner up --api <url> --token <token>   (or set RUNNER_API_URL and RUNNER_TOKEN)");
				return 1;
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
			fail("usage: yard runner service install | uninstall");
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
