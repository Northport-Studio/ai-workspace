/** `yard runner start`: the daemon, one per data directory, and what it says when another one holds it. */
import { existsSync } from "node:fs";
import { RELEASE_PUBLIC_KEYS, verifyRelease } from "@yard/shared/release-signing";
import { checkoutRoot, compiled } from "../compiled.ts";
import type { RunnerConfig } from "../config.ts";
import { LocalControl } from "../control/local-control.ts";
import { ControlSocket } from "../control/socket.ts";
import { machineStatus } from "../control/status.ts";
import { checkDataDirShared, setDataDirProblem } from "../data-dir-mount.ts";
import { autoUpdateOn, decideUpdate, type GuardPlan, guardPlanPath, loadHistory, saveHistory, UPDATE_POLICY } from "../desktop-update.ts";
import { hostExec } from "../exec.ts";
import { acquireInstanceLock, clearRuntimeStatus, heartbeatInstanceLock, heldByOtherRunner, otherInstance, readRuntimeStatus, releaseInstanceLock, type RuntimeStatus, writeRuntimeStatus } from "../instance-lock.ts";
import { log, logToFile, redact, setDebug } from "../log.ts";
import { OrgSessions } from "../org-sessions.ts";
import { adoptOrgLayout } from "../orgs.ts";
import { loadPersistedConfig, updatePersistedConfig, writeFileAtomic } from "../persist.ts";
import { readPreviousExit } from "../previous-exit.ts";
import { RpcError } from "../rpc.ts";
import { Runner } from "../runner.ts";
import { currentTarget, EXIT_CONFIG, findInstance, logFile, type ServiceManager, serviceFile, serviceLabel, serviceManager, serviceState } from "../service.ts";
import { type AvailableUpdate, checkForUpdate, checkoutUpdateLine, installUpdate } from "../update.ts";
import { RUNNER_VERSION } from "../version.ts";
import { ensureWindowsTools } from "../windows/resolve.ts";
import { missingToolsBlock } from "../windows/setup.ts";
import { cliState, fail, pause, say, selfArgv } from "./runner-shared.ts";
import { hostWindowsProbe, refreshBoxImage } from "./setup.ts";
import { has } from "./util.ts";

const UPDATE_CHECK_EVERY_MS = 6 * 3600_000;
/** How often a service that found another runner holding this machine looks again. */
const LOCK_RETRY_MS = 5_000;

/** What to do when a different runner (another token, say another organization's) holds this data directory. */
export const sharedDataDirFix = (dataDir: string) =>
	`a different computer (another token) uses ${dataDir}, and two cannot share a data directory. Give each one on this machine its own: set RUNNER_DATA_DIR, e.g. RUNNER_DATA_DIR=${dataDir}/runner-2 (with the compose file, a folder under the mounted /var/lib/yard)`;

/** Says once that this runner waits for the one holding the data directory (`runner_waiting`), or that it is another runner's (`data_dir_taken`). */
function logWaiting(dataDir: string, holder: number, token: string | null): void {
	if (heldByOtherRunner(dataDir, token)) log.error("data_dir_taken", { pid: holder, note: `${sharedDataDirFix(dataDir)}. This one waits until that one stops.` });
	else log.warn("runner_waiting", { pid: holder, note: "Yard is already running from this data directory (two would take turns on the link); this one starts when it stops" });
}

/** Waits until no other runner holds this data directory, saying once that it does. */
export async function waitForOtherRunner(dataDir: string, holder: number, token: string | null): Promise<void> {
	logWaiting(dataDir, holder, token);
	while (otherInstance(dataDir) !== null) await pause(LOCK_RETRY_MS);
}

/** The service manager that started this process, or null when a person did (a terminal, a script). */
function startedBy(): ServiceManager | null {
	const flagged = process.env.YARD_SERVICE;
	if (flagged === "launchd" || flagged === "systemd" || flagged === "schtasks") return flagged;
	// Services installed before YARD_SERVICE existed: launchd names the job in the environment.
	const job = process.env.XPC_SERVICE_NAME;
	if (job === serviceLabel || job?.startsWith(`${serviceLabel}.`)) return "launchd";
	return null;
}

/** Whether a runner already on this data directory is waited for rather than refused: started by launchd/systemd, or a container's pid 1 (exiting would only have Docker start it again, in a loop). */
export const waitsForLock = () => startedBy() !== null || process.pid === 1;

/** Exit code for "starting again will not help" (refused token, not enrolled); see EXIT_CONFIG. */
const configExit = () => (startedBy() === "launchd" ? 0 : EXIT_CONFIG);

/** Whether the runner holding this machine is the background service; null when it runs in a terminal. */
export async function holderKind(dataDir: string, holder: number): Promise<ServiceManager | null> {
	const status = readRuntimeStatus(dataDir);
	if (status?.pid === holder) return status.service;
	// An older runner writes no status: ask the service manager whose process it is.
	const t = currentTarget();
	const inst = findInstance(dataDir, t);
	const state = existsSync(serviceFile(t, inst)) ? await serviceState(hostExec, t, inst).catch(() => null) : null;
	return state?.pid === holder ? serviceManager() : null;
}

export const linkLine = (status: RuntimeStatus) =>
	`${status.connected ? `connected to ${status.apiUrl} as ${status.runnerId} (since ${status.changedAt})` : `not connected to ${status.apiUrl ?? "the API"} since ${status.changedAt}; it keeps trying`}${status.updatePending ? "; an update installs once nothing runs" : ""}`;

/** What `start` and `up` say instead of starting a second runner. */
export function alreadyRunning(holder: number, service: ServiceManager | null, status: RuntimeStatus | null, shared?: { dataDir: string; token: string | null }): void {
	if (shared && heldByOtherRunner(shared.dataDir, shared.token)) say(`Not starting: ${sharedDataDirFix(shared.dataDir)}.`);
	say(`Yard is already running on this data directory (pid ${holder}, ${service ? `the background service, ${service}` : "started in a terminal"}). Not starting a second one.`);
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
	log.info("restarting", { note: "starting the updated build in place" });
	const child = Bun.spawn([...selfArgv(), "start"], { stdio: ["inherit", "inherit", "inherit"], env: process.env });
	for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => child.kill(sig));
	return await child.exited;
}

/**
 * Starts the update guard: the build that worked (`<exe>.prev`), detached, so it outlives this process. It puts that
 * build back when the new one is not online within 2 minutes (`desktop-update.ts`).
 */
function startUpdateGuard(dataDir: string, target: string, update: AvailableUpdate): void {
	const previous = `${target}.prev`;
	const plan: GuardPlan = { dataDir, target, previous, from: update.current, to: update.latest, deadline: new Date(Date.now() + UPDATE_POLICY.onlineWithinMs + 30_000).toISOString() };
	writeFileAtomic(guardPlanPath(dataDir), `${JSON.stringify(plan)}\n`, 0o600);
	try {
		Bun.spawn([previous, "runner", "update-guard", "--data-dir", dataDir], { stdin: "ignore", stdout: "ignore", stderr: "ignore", env: { ...process.env, BUN_BE_BUN: undefined } }).unref();
		log.info("update_guard_started", { from: update.current, to: update.latest });
	} catch (err) {
		log.warn("update_guard_failed", { error: String(err instanceof Error ? err.message : err) });
	}
}

/** Runs the daemon until SIGINT/SIGTERM or a fatal link error. `onConnected` runs once, at the first welcome (the setup's "Online" step). */
export async function start(config: RunnerConfig, hooks: { onConnected?: (runnerId: string) => void } = {}): Promise<number> {
	const by = startedBy();
	if (!config.apiUrl || !config.token) {
		fail("this computer is not enrolled. Run: yard runner up --token <token> [--server <url>]");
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
	// Read before this process writes its own status: a status left behind means the previous one died.
	const previousExit = await readPreviousExit(config.dataDir, hostExec);
	const runtime: RuntimeStatus = { pid: process.pid, startedAt: new Date().toISOString(), version: RUNNER_VERSION, service: by, apiUrl: config.apiUrl, connected: false, runnerId: null, changedAt: new Date().toISOString() };
	writeRuntimeStatus(config.dataDir, runtime);
	// The first start under the per-org layout moves the single-org state to `orgs/default` (backup kept).
	await adoptOrgLayout(config, hostExec);
	// Direct mode on Windows: the tools `up` saved, or found now (a config without them, Git moved since). Without them
	// every command would be a bare `sh -c …`, which PowerShell cannot start.
	if (process.platform === "win32" && config.mode === "direct") {
		const found = await ensureWindowsTools(config, { probe: hostWindowsProbe(), save: updatePersistedConfig });
		if (!found.tools) {
			fail(`direct mode on Windows needs: ${found.missing.map((m) => m.tool).join(", ")}`);
			fail(missingToolsBlock(found.missing, cliState.upCommand));
			return configExit();
		}
	}
	// A runner in a terminal has no service writing its output to a file: it keeps the same log file itself, so
	// `yard runner service logs` and a person looking for what went wrong find one there too.
	if (by === null && process.pid !== 1) logToFile(logFile(config.dataDir));
	// `--debug`, YARD_DEBUG=git or `yard runner config set debug git`: every git command logged with git's own trace.
	const debug = has("debug") ? "git" : process.env.YARD_DEBUG || loadPersistedConfig(config.dataDir)?.debug;
	setDebug(debug);
	// Local control: one per machine, shared by every org session; changed only through its socket on this machine.
	const control = new LocalControl(config.dataDir);
	const runner = new Runner(config, { control });
	runner.previousExit = previousExit;
	control.knownWorkspaces = () => runner.accounts.workspaceIds();
	log.info("runner_starting", { version: RUNNER_VERSION, api: config.apiUrl, mode: config.mode, posixMode: config.posixMode, dataDir: config.dataDir, ...(debug ? { debug } : {}) });
	if (config.mode === "direct") log.warn("not_containerized", { note: "direct mode: workspaces run as processes on this machine" });
	else if (config.driver === "docker") {
		// The runner still comes online, so Yard shows the problem on it (`capabilities.dataDirProblem`) and boxes are refused with it.
		const unshared = await checkDataDirShared(config.dataDir, hostExec);
		setDataDirProblem(unshared);
		if (unshared) log.error("data_dir_not_shared", { dataDir: config.dataDir, note: unshared });
		void refreshBoxImage(config);
	}

	// A Mac that idles to sleep drops the link and every workspace with it. The assertion ends with this process.
	if (process.platform === "darwin" && config.keepAwake) {
		try {
			Bun.spawn(["caffeinate", "-i", "-w", String(process.pid)], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();
			log.info("keep_awake", { note: "holding a no-idle-sleep assertion while Yard runs (RUNNER_KEEP_AWAKE=0 turns this off)" });
		} catch {
			// No caffeinate: the link still reconnects after a sleep.
		}
	}

	// Orgs added with `yard runner add-org` are served by this process too, each in a session of its own.
	const sessions: OrgSessions = new OrgSessions(runner, config, {
		apiUrl: config.apiUrl,
		runner: () => ({ control }),
		onChange: () => {
			runtime.orgs = sessions.status();
			writeRuntimeStatus(config.dataDir, runtime);
		},
	});
	sessions.watch();
	control.onChange = () => {
		runner.reportControl();
		for (const { runner: session } of sessions.runners()) session.reportControl();
	};
	const controlSocket = new ControlSocket(config.dataDir, control, () => machineStatus({ runtime, runners: [{ org: config.orgId ?? "default", runner }, ...sessions.runners()] }));
	await controlSocket.listen().catch((err) => log.warn("control_socket_failed", { error: String(err instanceof Error ? err.message : err), note: "the desktop app cannot reach Yard here; local control still applies" }));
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
		// Direct mode: a git-lfs installed where the runner's PATH does not reach is found before anything is cloned.
		void runner.findTools();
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
				// The API's own sentence when it names the oldest runner it supports (`runner_outdated`).
				const outdated = /runner_outdated: (.*)\)$/.exec(reason)?.[1];
				if (outdated) fail(outdated);
				if (/protocol/.test(reason)) fail("Yard on this computer is too old for the API. Run: yard update");
				resolve();
			},
		});

		const apply = async (update: AvailableUpdate) => {
			installing = true;
			try {
				// The desktop app's runners: signed builds only, and the previous build kept for the guard.
				await installUpdate(update, process.execPath, hostExec, config.desktop ? { requireSignature: RELEASE_PUBLIC_KEYS, keepPrevious: true } : {});
			} finally {
				installing = false;
			}
			if (config.desktop) startUpdateGuard(config.dataDir, process.execPath, update);
			log.info("updated", { from: update.current, to: update.latest, restart: restartBy });
			state.outcome = "updated";
		};
		// "Update when idle" from the app: `yard runner service status` says so while it waits.
		runner.onUpdatePending = (pending) => {
			runtime.updatePending = pending;
			writeRuntimeStatus(config.dataDir, runtime);
		};
		// Asked for by an admin in the app.
		runner.selfUpdate = async (force = false) => {
			if (!compiled) throw new RpcError("update_unavailable", `Yard on this computer runs from a checkout. Update it there: ${checkoutUpdateLine(checkoutRoot ?? ".")}, then restart Yard (or run: yard update --pull).`);
			if (installing || state.outcome === "updated") throw new RpcError("update_in_progress", "An update is already being installed.");
			// Asked to anyway (the person saw what stops): the turns are carried on by the API once the runner is back.
			if (!force && runner.boxes.anyBusy()) throw new RpcError("runner_busy", "A command or an agent turn is running on this computer. Try again when it is idle.");
			if (force) log.info("update_forced", { work: runner.boxes.busyWork().length });
			const update = await checkForUpdate(config.apiUrl!);
			if (!update) throw new RpcError("up_to_date", `yard ${RUNNER_VERSION} is already the newest build.`);
			log.info("update_requested", { from: update.current, to: update.latest });
			// A failed download or check throws with installUpdate's message; nothing was changed.
			await apply(update);
			// Let the answer reach the API before the link closes.
			setTimeout(resolve, 500);
			return { from: update.current, to: update.latest, restart: restartBy };
		};

		// Asked for by an admin in the app: the same exit as after an update, on the build already installed.
		runner.selfRestart = async (force = false) => {
			if (installing || state.outcome === "updated") throw new RpcError("update_in_progress", "An update or restart is already under way.");
			if (!force && runner.boxes.anyBusy()) throw new RpcError("runner_busy", "A command or an agent turn is running on this computer. Try again when it is idle.");
			if (force) log.info("restart_forced", { work: runner.boxes.busyWork().length });
			log.info("restart_requested", { restart: restartBy });
			state.outcome = "updated";
			setTimeout(resolve, 500);
			return { restart: restartBy };
		};

		const check = async () => {
			if (config.desktop && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(config.apiUrl ?? "") && !autoUpdateOn(config.dataDir)) return;
			// An update asked for "when idle" whose last hold ended without the runner noticing.
			await runner.installPendingUpdate();
			try {
				const update = await checkForUpdate(config.apiUrl!);
				if (!update) return;
				if (noticed !== update.latest) {
					noticed = update.latest;
					log.warn("update_available", { current: update.current, latest: update.latest, kind: update.kind, run: compiled ? "yard update" : `${checkoutUpdateLine(checkoutRoot ?? ".")} (or: yard update --pull), then restart Yard` });
				}
				if (config.desktop && compiled && !installing && state.outcome !== "updated") {
					// No prompt: when idle, or new turns wait after 24 hours (`desktop-update.ts`). Unless the person turned
					// automatic updates off: then the build is only offered, and installs on their "Update now".
					const history = loadHistory(config.dataDir);
					const auto = autoUpdateOn(config.dataDir);
					const decision = decideUpdate({ latest: update.latest, current: update.current, busy: runner.boxes.anyBusy(), now: new Date(), history, signed: !!update.file && verifyRelease(update.file), auto });
					if (decision.action === "offer") {
						if (history.available?.version !== update.latest) saveHistory(config.dataDir, { ...history, waiting: undefined, available: { version: update.latest, since: new Date().toISOString() } });
						runner.updateDrain = false;
						runner.setUpdatePending(false);
						return;
					}
					if (decision.action === "none") {
						if (decision.reason) log.warn("update_skipped", { latest: update.latest, reason: decision.reason });
						return;
					}
					if (decision.action === "wait") {
						saveHistory(config.dataDir, { ...history, waiting: { version: update.latest, since: decision.since } });
						runner.updateDrain = decision.drain;
						runner.setUpdatePending(true);
						return;
					}
					await apply(update);
					resolve();
					return;
				}
				// Only between jobs: a terminal or an agent turn is never cut off for an update.
				if (!config.autoUpdate || !compiled || installing || state.outcome === "updated" || runner.boxes.anyBusy()) return;
				await apply(update);
				resolve();
			} catch (err) {
				log.warn("update_check_failed", { error: String(err instanceof Error ? err.message : err) });
			}
		};
		// "Update now" from the desktop app while automatic updates are off: this version installs, this once.
		controlSocket.onUpdateNow = async () => {
			if (!config.desktop || !compiled) throw new Error("only the desktop app's installed build updates from here");
			const update = await checkForUpdate(config.apiUrl!);
			if (!update) return { upToDate: true, version: RUNNER_VERSION };
			saveHistory(config.dataDir, { ...loadHistory(config.dataDir), installNow: update.latest });
			void check();
			return { installing: update.latest };
		};
		setTimeout(check, 30_000).unref?.();
		setInterval(check, config.desktop ? UPDATE_POLICY.checkEveryMs : config.autoUpdate ? UPDATE_CHECK_EVERY_MS / 6 : UPDATE_CHECK_EVERY_MS).unref?.();
	});
	await stopped;
	controlSocket.close();
	control.close();
	await sessions.stop();
	await runner.stop();
	clearRuntimeStatus(config.dataDir);
	releaseInstanceLock(config.dataDir);
	// A runner nothing supervises starts the new executable itself.
	if (state.outcome === "updated" && restartBy === "self") return restartSelf();
	// After an update the service manager starts the new executable; a non-zero exit makes every one of them do so.
	return state.outcome === "fatal" ? configExit() : state.outcome === "updated" ? 75 : 0;
}
