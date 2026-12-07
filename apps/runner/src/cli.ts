#!/usr/bin/env bun
import { accessSync, chmodSync, closeSync, constants, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, statfsSync, statSync } from "node:fs";
import { cpus, homedir, hostname, tmpdir, totalmem, userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { materializeBoxContext } from "./box/context.ts";
import { checkoutRoot, compiled } from "./compiled.ts";
import { actionBlock, defaultWindowsHomeRoot, homeRootProblem, missingToolsBlock, windowsDirectWarning } from "./windows/setup.ts";
import { ensureWindowsTools } from "./windows/resolve.ts";
import { accountFile, accountNames, ASSIGN_FILE, assignAccount, elevatedArgv, grantArgv, loadAssignments, loadSavedAccounts, loadSharedFolders, POOL_SIZE, removeScript, revokeArgv, SHARED_FILE, setupScript, updateSharedFolders } from "./windows/account.ts";
import { runAsFromEnv } from "./windows/runas.ts";
import { writeToolLaunchers } from "./windows/launchers.ts";
import { DOCKER_SIDECAR_IMAGE } from "./box/docker-sidecar.ts";
import { ensureBoxImage, ensureDockerSidecarImage, looksRemote } from "./box/image.ts";
import { detectCapabilities, detectTools } from "./capabilities.ts";
import { DECLARED_AUTO, parseGpu } from "./declared.ts";
import { missingToolsAction, toolChecks, toolLines } from "./setup-tools.ts";
import { defaultDataDir, directToolsDir, isRoot, isYardDataDir, loadConfig, normalizeServer, orgRoot, type RunnerConfig, serverFromEnv, validateDataDir } from "./config.ts";
import { configView, envWinsNotice, formatConfigView, isConfigKey, CONFIG_KEYS, setToken, type TokenCheck } from "./config-command.ts";
import { type DockerGroup, dockerGroup, dockerPlan, dockerProblem, yes } from "./docker-install.ts";
import { commandChain, detailLine, emitSetup, failureCause, imageProgress, headerLine, type SetupStep, nextLine, noUserSessionLines, preflight, prompt, resumeSkips, setSetupSink, stepErrorCode, stepLine, tildePath, yesNoPrompt } from "./setup-steps.ts";
import { dockerErrorCode, type RunnerErrorCode, runnerError, windowsToolErrorCode } from "@yard/shared";
import { checkLine, checksReady, type Probe, runChecks } from "./deps/check.ts";
import { DesktopBackend } from "./desktop/backend.ts";
import { hostDesktopDeps } from "./desktop/host.ts";
import { type Fixture, FIXTURES, fixtureDeps } from "./desktop/fixtures.ts";
import { serveDesktop } from "./desktop/server.ts";
import { autoUpdateOn, decideUpdate, type GuardPlan, guardPlanPath, loadHistory, readGuardPlan, runGuard, saveHistory, setAutoUpdate, UPDATE_POLICY } from "./desktop-update.ts";
import { RELEASE_PUBLIC_KEYS, verifyRelease } from "@yard/shared/release-signing";
import { checkFor, DEPS, installPlan, isDep } from "./deps/install.ts";
import { hostCwd, hostExec, resolveProgram, spawnError, unrunnableOnPath } from "./exec.ts";
import { encryptionKeyFingerprint } from "./vault/keys.ts";
import { acquireInstanceLock, clearRuntimeStatus, heartbeatInstanceLock, heldByOtherRunner, readRuntimeStatus, otherInstance, releaseInstanceLock, type RuntimeStatus, runningInstance, writeRuntimeStatus } from "./instance-lock.ts";
import { readPreviousExit } from "./previous-exit.ts";
import { loginCommand, logoutCommand, openBrowser, whoamiCommand } from "./cli/login.ts";
import { connectRunner, forgetConnection, localIdFor, saveConnections } from "./cli/connect.ts";
import { orgCommand, workspaceCommand } from "./cli/workspace.ts";
import { entityCommand } from "./cli/entity.ts";
import { featureCommand, modCommand } from "./cli/mod.ts";
import { computerCommand } from "./cli/computer.ts";
import { agentCommand } from "./cli/agent.ts";
import { contextCommand, searchCommand } from "./cli/context.ts";
import { hosterAlias } from "./cli/hoster.ts";
import { hostingClash, hostingCommand } from "./cli/hosting.ts";
import { DEFAULT_API_URL, serverLabel } from "./cli/util.ts";
import { loadConfig as loadCliConfig } from "./cli/credentials.ts";
import { saveCliKey, type SavedKey, storeText } from "./cli/login.ts";
import { apiUrl as cliServer, connectHint, explain, NotSignedIn, session, unwrap } from "./cli/api.ts";
import { checkDataDirShared, setDataDirProblem } from "./data-dir-mount.ts";
import { readOwner, releaseOwner } from "./data-dir-owner.ts";
import { loadDevice } from "./device.ts";
import { Link } from "./link.ts";
import { log, logToFile, muteLog, redact, setDebug } from "./log.ts";
import { addToProcessPath, hostToolProbe, resolveToolPath } from "./tool-path.ts";
import { configPath, currentToken, loadPersistedConfig, RunnerMode, updatePersistedConfig, writeFileAtomic } from "./persist.ts";
import { RpcError, RpcRegistry } from "./rpc.ts";
import { addOrg, adoptOrgLayout, applyAddOrg, listOrgs, orgNamespace, PRIMARY_ORG, type OrgTokenCheck, planAddOrg, removeOrg, rollbackOrgLayout } from "./orgs.ts";
import { OrgSessions } from "./org-sessions.ts";
import { Runner } from "./runner.ts";
import {
	controlService,
	currentTarget,
	ensureUserSession,
	EXIT_CONFIG,
	findInstance,
	installedServices,
	installService,
	logFile,
	logsCommand,
	NoUserSessionError,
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
	serviceExtraEnv,
	serviceState,
	uninstallService,
	userBusEnv,
} from "./service.ts";
import { type AvailableUpdate, checkForUpdate, checkoutUpdateCommands, checkoutUpdateLine, installUpdate, pathNotice, shadowingYard, shadowWarning, updateNotice } from "./update.ts";
import { RUNNER_VERSION } from "./version.ts";
import { LocalControl } from "./control/local-control.ts";
import { ControlSocket } from "./control/socket.ts";
import { machineStatus } from "./control/status.ts";
import { CONTROL_LEVEL_TEXT, setControlLevel } from "./control/command.ts";
import { serverCommand } from "./cli/server.ts";

const USAGE = `yard ${RUNNER_VERSION}

Getting started:
  yard connect [--server <url>] [--mode docker|direct] [--service] [--no-browser] [--json]
                                                  Connect this machine: it shows a code and a link; confirm them in the
                                                  browser and choose what it may do. yard commands then act as you, and,
                                                  if you chose it, it runs workspaces (just you, or organizations you run).
                                                  yard login and yard runner connect do the same.
  yard status [--json]                            Which Yard, who you are signed in as, and this computer

Usage:
  yard runner up [--token <token>] [--server <url>] [--mode docker|direct] [--home-root <folder>] [--service | --no-service]
                 [--install-docker | --no-install-docker] [--wait <seconds>] [--yes] [--verbose]
                                                  Set up this computer step by step, enrol it, and start it.
                                                  Asks for what is missing; run it again to carry on after a failure.
                                                  --verbose also shows Yard's log and what host commands said.
  yard runner setup [--rebuild]                   Check Docker (offers to install it on Linux) and build or pull the box image
  yard runner enroll --token <token> [--server <url>]
                                                  Register this machine with an API
  yard runner start [--debug]                     Connect and serve workspaces (in this terminal; also logged to <data-dir>/logs/runner.log).
                                                  --debug logs every git command with its timing and git's own trace
  yard runner service install | uninstall [--no-wait]
                                                  Keep this computer serving Yard in the background (launchd on macOS, systemd on Linux)
  yard runner service status [--json]             Is the service installed and running, is its link up, its last log lines
  yard runner service start | stop | restart [--no-wait]
                                                  Control the background service; start and restart follow it until it is online
  yard runner service logs [-f] [-n <lines>]      Show (or follow) Yard's log (the service's, or the file of one started in a terminal)
  yard runner list [--json]                       Every Yard service on this machine, with its data directory and state
  yard runner config show [--json]                This computer's settings and where each comes from
  yard runner config set token|mode|api|data-dir|home-root|debug|gpu|display <value> [--no-restart]
                                                  Change one setting; the service is restarted and followed until online.
                                                  gpu auto|off|"<name>" and display auto|on|off report the GPU and desktop
                                                  session by hand when detection misses them (direct mode)
  yard runner direct set --listen <host:port> [--cert <file> --key <file>]
                                                  Serve browsers on this computer's own address (an org admin sets the URL on the Computers page)
  yard runner direct off                          Stop serving browsers directly
  yard runner hosting status | doctor             This computer's hosting (turned on in its settings in Yard): what it reports,
                                                  and DNS, the TXT record, Docker, ports and the edge tunnel checked
  yard runner hosting set [--listen <host:port>] [--cert <file> --key <file>] [--acme-email <email>] [--dns-token-file <file>]
                                                  Hosting's settings that stay on this machine
  yard connect --add                              Workspaces only, for a computer already set up: serve more organizations
  yard connect --no-start                         Save what was confirmed; Yard starts with its service or container
  yard runner add-org <org-id> <token>            Add an organization to this computer: it serves it too, within seconds, no restart.
                                                  Again for an org already added: checks both tokens and replaces a stale one (--replace for a live one)
  yard runner remove-org <org-id>                 Stop serving an organization; its data stays under <data-dir>/orgs/<org-id>
  yard runner org-layout rollback                 Restore the state taken before the per-org layout (stop Yard first,
                                                  then start the previous version)
  yard runner doctor                              Check this machine can host workspaces
  yard runner doctor --fix                        Check git, git-lfs and an agent CLI (direct mode), and offer to install what is missing
  yard runner check [--mode docker|direct] [--json]
                                                  What this computer has and lacks to host workspaces, each with its error code and guide
  yard runner install docker|git|python|wsl [--yes] [--json]
                                                  Install what check found missing (winget, the Docker Desktop download, get.docker.com)
  yard runner config set control ask|approved|org What Yard may do on this computer without asking you (local control)
  yard runner config set auto-update on|off       The desktop app: install signed updates by themselves (on), or only offer them (off)
  yard runner status                              Show the saved configuration
  yard runner adopt-data-dir --yes                Let the next computer to connect claim this data directory (it belonged to another one)
  yard runner adopt-data-dir --org <id> --yes     The same for one added org's directory (<data-dir>/orgs/<id>)
  yard update [--check] [--force]                 Install the newest build (from the API this machine is enrolled with, else api.useyard.app)
                                                  and restart every Yard service on this machine. --force installs it again
  yard version

Running your own Yard:
  yard server [--runner] [--data-dir <dir>] [--port 8080] [--api-port 8787] [--host 127.0.0.1] [--public-url <url>] [--api-url <url>]
                                                  The whole instance (API, web app, database) on this machine; --runner also runs
                                                  workspaces on it.
                                                  yard server --help for every option (docs/self-hosting.md)

  One computer serves many organizations (yard runner add-org). A machine rarely needs to be more than one computer;
  for an advanced setup with several, every yard runner command takes --data-dir <path> to pick one, each with its
  own service (default: /var/lib/yard as root on Linux, ~/.yard otherwise).

Working with Yard:
  yard login --with-key                           Sign in with an API key from stdin or YARD_API_KEY (CI; otherwise: yard connect)
  yard logout | yard whoami [--json]
  yard org list | yard org use <slug>
  yard workspace list [--json]                    Workspaces in the current organization
  yard workspace status <ws> [--json]
  yard workspace shell <ws> [--project <slug>]    A shell in the workspace's box, here
  yard workspace pull <ws> [path] [--to dir]      Copy files from the workspace
  yard workspace push <ws> <local> [path]         Copy text files into the workspace (changes there are merged)
  yard entity list [--kind k] [--json] --workspace <ws>
                                                  Entities: docs, chats, monitors, projects, tasks, what mods add
  yard entity get <id> | yard entity delete <id>  (--workspace, or $YARD_WORKSPACE in a box)
  yard entity set <id> <Component> <json>         Set one component: yard entity set stat:ent_… Title '{"text":"MRR"}'
  yard search "<words>" [--kinds doc,task,…]      Search the workspace; prints each thing's key for --context
  yard mod list | show | on | off | run | draft | setup | secret | connect | webhooks | report | add | remove
                                                  The workspace's mods: yard mod help for each
  yard feature list | on <feature> | off <feature>
                                                  Yard's features (By Yard mods): Actions, Insights, Health checks, …
  yard agent list | show <agent> | run <agent> "<task>" [--project <slug>] [--context <key>]…
                                                  The workspace's agents, and giving one a task
  yard context list | add | forget --project <slug> | preview <key>…
                                                  What a project was given, and what context would cost in tokens
  yard computer list | show <name>                The computers you and the organization can use, what each has and runs
  (These take --workspace <ws>, or $YARD_WORKSPACE in a box. Add --json for the API's answer.)

Hosting apps: turn on Hosting in a computer's settings in Yard (Computers); see yard runner hosting --help.

Modes (how this computer runs workspaces):
  docker   (default, recommended) every workspace runs in its own container.
  direct   (discouraged) no containers: agents, terminals and repository code
           run as processes on this machine. Asks for confirmation; --yes skips it.

Several computers on one machine (say one per organization): give each its own data directory. yard runner up offers
that when this machine is already set up and the token is another computer's; start and up never run two on one
data directory.

--server defaults to YARD_SERVER, then the server this machine last connected to, then the official ${DEFAULT_API_URL};
give it only for a self-hosted Yard (a bare host is fine: --server yard.example.com).
Settings come from the environment (YARD_SERVER, RUNNER_TOKEN, RUNNER_DATA_DIR, …; see docs/runner.md).
`;

function arg(name: string): string | undefined {
	const i = process.argv.indexOf(name.length === 1 ? `-${name}` : `--${name}`);
	return i > -1 ? process.argv[i + 1] : undefined;
}
const has = (name: string) => process.argv.includes(`--${name}`);

/** `--server`, or its older name `--api`. */
const serverArg = () => arg("server") ?? arg("api");

/** The Yard a runner command talks to: the flag, then `YARD_SERVER` (or the older variables), then `saved`, then the official one. */
function serverFor(saved: string | null | undefined): string {
	const flag = serverArg();
	return flag ? normalizeServer(flag) : (serverFromEnv() ?? saved ?? DEFAULT_API_URL);
}

/** True inside a `bun build --compile` binary: the sources live in the embedded filesystem. */
/** What a service should run to get this same program. */
const selfArgv = () => [...(compiled ? [process.execPath] : [process.execPath, import.meta.path]), "runner"];

/** `--json` on `up`, `setup`, `check` and `install`: stdout carries only JSON lines (`SetupEvent`); people's text goes to stderr. */
let structured = false;
const jsonMode = () => structured;

/** Turns on JSON lines for a setup command that was given `--json`. */
function startJson(): void {
	if (!has("json")) return;
	structured = true;
	setSetupSink((event) => process.stdout.write(`${JSON.stringify(event)}\n`));
}

/** The last JSON line of a setup command: how it ended. */
function jsonDone(exitCode: number): number {
	if (structured) emitSetup({ type: "done", ok: exitCode === 0, exitCode });
	return exitCode;
}
const say = (line: string) => (jsonMode() ? console.error(line) : console.log(line));
const fail = (line: string) => console.error(line);
/** `--verbose`: also what host commands said when the setup has its own words for it. */
const verbose = () => has("verbose");
/** Started by the install script, which has said where yard is and what else is on PATH already. */
const fromInstaller = () => process.env.YARD_INSTALLER === "1";

/** `--data-dir` named the data directory (main() moves it into RUNNER_DATA_DIR). */
let dataDirGiven = false;

/** ` --data-dir <dir>` for commands printed for a runner outside the default data directory, so they address that runner. */
const dataDirFlag = (dataDir: string) => (resolve(dataDir) === resolve(defaultDataDir()) ? "" : ` --data-dir ${dataDir}`);

/** The orgs added with `add-org` as `yard runner status` lists them: saved, and what the running service says of each. */
function orgsStatus(orgs: NonNullable<ReturnType<typeof loadPersistedConfig>>["orgs"] & {}, runtime: RuntimeStatus | null) {
	return orgs.map((o) => {
		const live = runtime?.orgs?.find((l) => l.id === o.id);
		const state = live ? (live.connected ? "connected" : "connecting") : o.failed ? "failed" : runtime ? "not open" : "Yard not running";
		return { id: o.id, state, runnerId: live?.runnerId ?? null, since: live?.changedAt ?? o.failed?.at ?? null, ...(o.failed && !live ? { reason: o.failed.reason, fix: `yard runner add-org ${o.id} <token>   (a new token from Yard → Computers; it replaces the old one)` } : {}) };
	});
}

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
	const path = resolveProgram(argv[0] ?? "");
	if (!path) {
		onLine(`${argv[0]} not found in $PATH`);
		return 127;
	}
	const cwd = hostCwd();
	try {
		proc = Bun.spawn([path, ...argv.slice(1)], { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	} catch (err) {
		onLine(spawnError(err, path, cwd));
		return 126;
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
	if (parsed.protocol !== "https:" && !local && !has("insecure")) return "refusing a non-HTTPS API URL (the computer's token would travel in the clear). Pass --insecure to allow it.";
	return null;
}

/**
 * The handshake alone: does the API accept this token. Saves nothing. Refused fails in seconds; an API that cannot be
 * reached is not a refusal. `device: false` asks without this data directory's device key, so a runner that is not
 * pinned yet is not pinned to it (see `chooseDataDir`).
 */
async function checkToken(config: RunnerConfig, apiUrl: string, token: string, options: { device?: boolean; ownerDir?: string } = {}): Promise<TokenCheck> {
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
		if (link.runnerId) return { ok: true, runnerId: link.runnerId, org: link.org };
		if (link.refusal) return { ok: false, refused: true, reason: link.refusal };
		// The API knows the token, but this runner is connected already (its service, still on the old settings).
		if (link.duplicate) return { ok: true, runnerId: readOwner(options.ownerDir ?? config.dataDir)?.runnerId ?? (options.ownerDir ? null : readRuntimeStatus(config.dataDir)?.runnerId) ?? "connected elsewhere" };
		if (link.pendingApproval) return { ok: false, refused: false, reason: "an admin has to approve this machine on the Computers page first" };
		return { ok: false, refused: false, reason: `could not reach ${apiUrl}` };
	} finally {
		link.stop();
		muteLog(false);
	}
}

/** A token checked for `add-org`: without the device key first, so asking pins nothing (see `chooseDataDir`). */
async function checkOrgToken(apiUrl: string, token: string, ownerDir: string): Promise<TokenCheck> {
	let check = await checkToken(loadConfig(), apiUrl, token, { device: false, ownerDir });
	if (!check.ok && check.refused && /refused this machine/.test(check.reason)) check = await checkToken(loadConfig(), apiUrl, token, { ownerDir });
	return check;
}

/**
 * `yard runner add-org <id> <token>`, and option 1 of `yard runner up` on a machine that has a runner: checks the new
 * token, and the saved one when the org is listed already, then adds, updates or refuses (`planAddOrg`). A live runner
 * is replaced only with `replace` or a yes on the terminal. Throws with what to do when nothing was changed.
 */
/**
 * `yard connect` (also `yard login` and `yard runner connect`): connects this machine with one code confirmed in the
 * browser, no token to copy. The terminal always gets an API key (kept as `yard login --with-key` keeps one); when
 * the person chose to run workspaces on it, a new machine is enrolled with the first runner it became (`up`, which
 * carries on with Docker, the image and the service as always) and serves the others as more organizations. On a
 * machine that runs already, every runner that comes back is added as an organization. `--add`: runners only, more
 * organizations for the runner here (what older desktop builds ask for). `--runner-only` (the compose file): runners
 * only, no key. `--no-start`: save what came back and leave starting the runner to its service or container.
 */
async function connectCommand(): Promise<number> {
	const config = loadConfig();
	const saved = loadPersistedConfig(config.dataDir);
	const adding = has("add");
	if (adding && !saved?.token) {
		fail("This computer does not run workspaces yet, so no organizations can be added. Connect it first: yard connect");
		return 1;
	}
	const hasRunner = !!saved?.token && !has("yes");
	const api = serverFor(saved?.apiUrl ?? loadCliConfig().current);
	const purpose = adding || (has("runner-only") && hasRunner) ? "add" : has("runner-only") ? "setup" : "connect";
	const flagged = arg("mode");
	const mode = flagged === "direct" || flagged === "docker" ? flagged : (saved?.mode ?? config.mode ?? "docker");
	const official = api === DEFAULT_API_URL;
	say(`${"Server".padEnd(9)}${serverLabel(api)} (${official ? "official · another: yard connect --server yard.example.com" : "self-hosted · the official one: yard connect --server useyard.app"})`);
	const result = await connectRunner(api, mode, purpose, {
		onCode: async (code, verifyUrl, expiresAt) => {
			emitSetup({ type: "connect", code, verifyUrl, expiresAt });
			say(`${"Code".padEnd(9)}${code}`);
			const opened = !jsonMode() && !has("no-browser") && (await openBrowser(verifyUrl));
			say(`${"Open".padEnd(9)}${verifyUrl}${opened ? "  (opened in your browser)" : ""}`);
			say("Check that the page shows this code, and confirm it there. Waiting… (Ctrl-C stops)");
		},
	}).catch((err: unknown) => ({ ok: false as const, reason: err instanceof Error ? err.message : String(err) }));
	if (!result.ok) {
		fail(`Not connected: ${result.reason}.`);
		emitSetup({ type: "next", text: `Not connected: ${result.reason}.`, error: null });
		return 1;
	}
	say("✓ Confirmed");
	let cliKey: SavedKey["store"] | null = null;
	if (result.key) {
		try {
			const kept = await saveCliKey(api, result.key, result.keyId ?? null);
			cliKey = kept.store;
			say(`✓ ${"Terminal".padEnd(11)}yard commands act as you, ${kept.name} <${kept.email}> (key in ${storeText(kept.store)})`);
		} catch (err) {
			fail(`! Terminal: the key could not be kept: ${err instanceof Error ? err.message : String(err)}. Sign in later with: yard login --with-key`);
		}
	}
	const regs = result.registrations;
	const main = adding || hasRunner ? null : (regs[0] ?? null);
	const extra = main ? regs.slice(1) : regs;
	// Written by hand rather than through emitSetup: `cliKey` is this command's own field (where the CLI key was kept, null when none was).
	if (jsonMode()) process.stdout.write(`${JSON.stringify({ type: "connected", runners: regs.map((r) => ({ name: r.name, scope: r.scope, orgName: r.orgName })), cliKey, server: api })}\n`);
	if (!regs.length) {
		say(`  ${"Computer".padEnd(11)}not chosen: this machine does not run workspaces (yard connect again to change that)`);
		return 0;
	}
	say(`✓ ${"Computer".padEnd(11)}runs workspaces for ${regs.map((r) => (r.scope === "personal" ? "you" : r.orgName)).join(", ")}`);
	const at = new Date().toISOString();
	// The other organizations first: a runner that keeps running in this terminal (`up` without a service) does not return.
	mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
	for (const r of extra) {
		const local = localIdFor(r);
		addOrg(config.dataDir, local, r.token);
		saveConnections(config.dataDir, [{ runnerId: r.runnerId, name: r.name, scope: r.scope, orgId: r.orgId, orgSlug: r.orgSlug, orgName: r.orgName, local, at }]);
		say(`  Added ${r.orgName ?? r.name}: this computer serves it ${otherInstance(config.dataDir) !== null ? "within a few seconds" : "once it starts"}.`);
	}
	if (!main) return 0;
	saveConnections(config.dataDir, [{ runnerId: main.runnerId, name: main.name, scope: main.scope, orgId: main.orgId, orgSlug: main.orgSlug, orgName: main.orgName, local: PRIMARY_ORG, at }]);
	if (has("no-start")) {
		const enrolled = await enroll(config, api, currentToken(config.dataDir, main.token));
		if (!enrolled.ok) {
			fail(`Not enrolled: ${enrolled.reason}`);
			return 1;
		}
		say(`  Saved in ${config.dataDir}${enrolled.confirmed ? ` (computer ${enrolled.runnerId})` : ""}: this computer connects when Yard starts.`);
		return 0;
	}
	// `up` reads the API from --api next to a token: the one this connection was made with.
	process.argv.push("--api", api);
	return up(main.token);
}

/** What `yard runner status` prints: the saved configuration, the running runner, its organizations. */
async function runnerStatus(config: RunnerConfig) {
	const available = await checkForUpdate(config.apiUrl ?? DEFAULT_API_URL, { timeoutMs: 4_000 }).catch(() => null);
	const runtime = readRuntimeStatus(config.dataDir);
	const saved = loadPersistedConfig(config.dataDir);
	const file = serviceFile(currentTarget(), findInstance(config.dataDir));
	const status = {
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
		// Each added org has a key of its own, in its directory: what its admin compares.
		orgs: await Promise.all(orgsStatus(saved?.orgs ?? [], runtime).map(async (o) => ({ ...o, encryptionKey: await encryptionKeyFingerprint(orgNamespace(config.dataDir, o.id).dir) }))),
		service: existsSync(file) ? file : null,
		latest: available?.latest ?? RUNNER_VERSION,
		// What an admin compares before approving this runner's vault access (decision 22).
		encryptionKey: await encryptionKeyFingerprint(orgRoot(config)),
	};
	return { status, available };
}

/** `yard status`: which Yard, who the terminal acts as, and this machine's runner. `--json` for scripts. */
async function overviewCommand(config: RunnerConfig): Promise<number> {
	const server = cliServer();
	const official = server === DEFAULT_API_URL;
	let user: { name: string; email: string } | null = null;
	let signedOut: string | null = null;
	try {
		const s = await session();
		const me = await unwrap(s.client.GET("/v1/auth/me"));
		user = { name: me.user.name, email: me.user.email };
	} catch (err) {
		signedOut = err instanceof NotSignedIn ? `not signed in: ${connectHint(server)}` : explain(err);
	}
	const { status: runner } = await runnerStatus(config);
	if (has("json")) {
		say(JSON.stringify({ server, official, user, runner }, null, 2));
		return 0;
	}
	const running = runner.running && runner.runningPid === runner.running.pid ? runner.running : null;
	const runnerLine = !runner.enrolled
		? `not set up on this machine (${connectHint(server)}, and choose to run workspaces on it)`
		: running
			? `${running.connected ? `connected as ${running.runnerId}` : "running, not connected"} since ${when(running.since)} · ${running.by}${runner.apiUrl && runner.apiUrl !== server ? ` · to ${serverLabel(runner.apiUrl)}` : ""}`
			: `set up, not running (yard runner service start${dataDirFlag(config.dataDir)})`;
	say(`${"Server".padEnd(9)}${serverLabel(server)} (${official ? "official" : "self-hosted"})`);
	say(`${"You".padEnd(9)}${user ? `${user.name} <${user.email}>` : signedOut}`);
	say(`${"Computer".padEnd(9)}${runnerLine}`);
	for (const o of runner.orgs) say(`${"".padEnd(9)}+ org ${o.id}: ${o.state}`);
	return 0;
}

async function addOrgCommand(dataDir: string, apiUrl: string, id: string, token: string, replace: boolean): Promise<string> {
	const saved = loadPersistedConfig(dataDir);
	const dir = orgNamespace(dataDir, id).dir;
	const existing = saved?.orgs?.find((o) => o.id === id);
	const quick = planAddOrg(saved, id, token);
	if (quick.action === "unchanged") return `Org ${id} is already added with this token; nothing changed.`;
	if (quick.action === "refuse" && !/already added/.test(quick.reason)) throw new Error(quick.reason);
	const next = await checkOrgToken(apiUrl, token, dir);
	const previous = existing && next.ok ? await checkOrgToken(apiUrl, existing.token, dir) : undefined;
	if (next.ok && previous?.ok && next.org && previous.org && next.org !== previous.org) throw new Error(`this token belongs to org ${next.org}, but ${id} is served with a token of org ${previous.org}; nothing was changed`);
	const checks = { next: toOrgCheck(next), previous: previous && toOrgCheck(previous), owner: readOwner(dir)?.runnerId ?? null, replace };
	let plan = planAddOrg(saved, id, token, checks);
	if (plan.action === "confirm") {
		const answer = hasTerminal() ? ask(yesNoPrompt(plan.question)) : null;
		if (answer === null) throw new Error(`${plan.question} Nothing was changed. To replace it: yard runner add-org ${id} <token> --replace${dataDirFlag(dataDir)}`);
		if (!yes(answer)) throw new Error("nothing was changed");
		plan = planAddOrg(saved, id, token, { ...checks, replace: true });
	}
	applyAddOrg(dataDir, id, token, plan);
	const running = otherInstance(dataDir);
	const session = running !== null ? `The running service (pid ${running}) opens its session within a few seconds.` : "Its session opens when Yard starts.";
	const released = "release" in plan && plan.release ? ` orgs/${id} belonged to computer ${plan.release}; it is released, so this token's computer claims it.` : "";
	if (plan.action === "update") return `Org ${id} updated with the new token${plan.replaces ? ` (it replaces computer ${plan.replaces})` : ""}.${released} ${session}`;
	return `Org ${id} added (${listOrgs(dataDir).length} extra).${released} ${session}`;
}

const toOrgCheck = (check: TokenCheck): OrgTokenCheck => (check.ok ? { ok: true, runnerId: check.runnerId } : check);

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
				reason: `${config.dataDir} belongs to computer ${owner.runnerId}, not to this token's computer ${result.runnerId}. Give this computer its own data directory (--data-dir <path>), or, when ${owner.runnerId} is gone for good: yard runner adopt-data-dir --yes${dataDirFlag(config.dataDir)}`,
			};
	}
	updatePersistedConfig(config.dataDir, { apiUrl, token, enrolledAt: result.ok ? new Date().toISOString() : undefined });
	return result.ok ? { ok: true, runnerId: result.runnerId, confirmed: true } : { ok: true, confirmed: false, reason: result.reason };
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

/** `yard runner update-guard`: started by `startUpdateGuard` from the previous build; waits, then keeps or puts back. */
async function updateGuardCommand(): Promise<number> {
	const config = loadConfig();
	const plan = readGuardPlan(config.dataDir);
	if (!plan) return 0;
	const t = currentTarget();
	const inst = findInstance(config.dataDir, t);
	const outcome = await runGuard(plan, {
		readStatus: () => readRuntimeStatus(plan.dataDir),
		restore: async () => {
			await controlService("stop", hostExec, t, inst).catch(() => {});
			await Bun.write(plan.target, Bun.file(plan.previous));
			chmodSync(plan.target, 0o755);
		},
		restart: () => controlService("start", hostExec, t, inst),
	});
	rmSync(guardPlanPath(plan.dataDir), { force: true });
	log.info("update_guard_done", { from: plan.from, to: plan.to, outcome, ...(outcome === "rolled_back" ? { code: "YRD-UPDATE-001" } : {}) });
	return 0;
}

/**
 * `yard desktop [--ui <dir>] [--port-file <file>] [--port <n>]`: Yard for desktop's backend, started by its window
 * (apps/desktop). Serves the window's pages and its API on 127.0.0.1 until stopped (`desktop/server.ts`).
 */
async function desktopCommand(): Promise<number> {
	const config = loadConfig();
	// `--fixture <name>`: stand-in machines for screenshots and the window's browser test (desktop/fixtures.ts).
	const fixture = arg("fixture") as Fixture | undefined;
	if (fixture && !FIXTURES.includes(fixture)) {
		fail(`fixtures: ${FIXTURES.join(", ")}`);
		return 1;
	}
	const backend = new DesktopBackend(
		fixture
			? fixtureDeps(fixture)
			: hostDesktopDeps({
					version: RUNNER_VERSION,
					compiled,
					defaultDataDir: config.dataDir,
					yardArgv: selfArgv(),
					serverArgv: [...selfArgv().slice(0, -1), "server"],
					probe: hostProbe,
					boxImage: () => loadConfig().boxImage,
				}),
	);
	backend.note(`Yard for desktop ${RUNNER_VERSION} on ${process.platform}, data folder ${backend.dataDir}`);
	await backend.refreshAccount();
	// After an update of the app: the service's copy of yard is brought up to this build, and started if it is not running.
	if (!fixture) void backend.upgradeRunner().catch(() => {});
	// `cli-runner` opens as a real start does: no checks run before the window's first state.
	if (fixture && fixture !== "cli-runner") {
		await backend.check();
		if (fixture === "setup") void backend.install("docker");
	}
	const ui = arg("ui") ?? null;
	const server = serveDesktop(backend, { ui, port: arg("port") ? Number(arg("port")) : undefined, portFile: arg("port-file") });
	// The key goes to whoever started this (the window), never into a log.
	if (!arg("port-file")) say(`${server.url}/#key=${server.key}`);
	await new Promise<void>((resolve) => {
		process.on("SIGINT", resolve);
		process.on("SIGTERM", resolve);
	});
	server.stop();
	return 0;
}

/** What `yard runner check` and `install` ask this machine. */
function hostProbe(): Probe {
	return {
		platform: process.platform,
		cpus: cpus().length,
		memBytes: totalmem(),
		diskFree: (dir) => {
			// The data directory may not exist yet: its nearest existing parent is on the same disk.
			for (let d = resolve(dir); ; d = dirname(d)) {
				try {
					const s = statfsSync(d);
					return Number(s.bavail) * Number(s.bsize);
				} catch {
					if (dirname(d) === d) return null;
				}
			}
		},
		run: (argv, timeoutMs) => hostExec(argv, { timeoutMs }),
		which: (tool) => resolveProgram(tool),
	};
}

/** `yard runner check [--json]`: what this computer has and lacks (`deps/check.ts`). Exits 0 when it can host workspaces. */
async function checkCommand(): Promise<number> {
	const config = loadConfig();
	const checks = await runChecks(hostProbe(), { dataDir: config.dataDir, mode: (arg("mode") as "docker" | "direct" | undefined) ?? config.mode, boxImage: config.boxImage });
	for (const c of checks) {
		emitSetup({ type: "check", result: c });
		say(checkLine(c));
	}
	const ready = checksReady(checks);
	if (!ready) {
		const first = checks.find((c) => c.install) ?? checks.find((c) => c.error);
		if (first) fail(nextLine(first.install ? `yard runner install ${first.install}` : "follow the guide, then run: yard runner check", first.error?.code ?? null));
	}
	return ready ? 0 : 1;
}

/** `yard runner install <docker|git|python|wsl> [--yes]`: installs one missing dependency, then checks again. */
async function installCommand(): Promise<number> {
	const dep = process.argv[4];
	if (!isDep(dep)) {
		fail(`usage: yard runner install ${DEPS.join("|")} [--yes] [--json]`);
		return 1;
	}
	const probe = hostProbe();
	const wslPresent = process.platform === "win32" ? (await probe.run(["wsl", "--status"], 15_000)).code === 0 : false;
	const plan = installPlan(dep, { platform: process.platform, arch: process.arch, root: isRoot(), wslPresent, tmpDir: mkdtempSync(join(tmpdir(), "yard-install-")) });
	if (!plan.ok) {
		emitSetup({ type: "install", dep, label: `Install ${dep}`, state: "failed", error: runnerError(plan.code, plan.reason) });
		fail(`cannot install ${dep} here: ${plan.reason}`);
		fail(nextLine(`install ${dep} yourself`, plan.code));
		return 1;
	}
	// Consent: the desktop app asked already and passes --yes; a terminal is asked here; anything else is refused.
	if (!has("yes")) {
		const answer = ask(yesNoPrompt(`Install ${dep}: ${plan.steps.map((s) => s.label.toLowerCase()).join(", then ")}?`));
		if (answer === null) {
			fail(`not installed: nobody was asked. Run it in a terminal, or add --yes once you agreed to install ${dep}.`);
			return 1;
		}
		if (!yes(answer)) {
			fail("not installed.");
			return 1;
		}
	}
	for (const step of plan.steps) {
		emitSetup({ type: "install", dep, label: step.label, state: "running", error: null });
		say(`${step.label}…${step.elevated ? " (your computer may ask for an administrator)" : ""}`);
		const code = await streamCommand(step.argv, (line) => say(detailLine(line)));
		if (code !== 0 && !step.okCodes?.includes(code)) {
			const err = runnerError(dep === "docker" ? "YRD-DOCKER-001" : dep === "git" ? "YRD-GIT-001" : dep === "python" ? "YRD-PY-001" : "YRD-WSL-001", `${step.argv.join(" ")} exited with code ${code}`);
			emitSetup({ type: "install", dep, label: step.label, state: "failed", error: err });
			fail(`${step.label} failed (exit code ${code}).`);
			fail(nextLine(`install ${dep} yourself`, err.code));
			return 1;
		}
		emitSetup({ type: "install", dep, label: step.label, state: "done", error: null });
	}
	if (plan.after) say(plan.after);
	// Checked again with the same check that found it missing.
	const config = loadConfig();
	const id = checkFor(dep);
	if (id === "python") return (await probe.run(process.platform === "win32" ? ["py", "-3", "--version"] : ["python3", "--version"], 10_000)).code === 0 ? 0 : 1;
	const after = (await runChecks(probe, { dataDir: config.dataDir, mode: dep === "git" ? "direct" : "docker", boxImage: config.boxImage })).find((c) => c.id === id);
	if (after) {
		emitSetup({ type: "check", result: after });
		say(checkLine(after));
	}
	// Docker Desktop installed but not started yet is still progress: the app starts it next.
	return !after || after.state === "ready" || (dep === "docker" && after.error?.code === "YRD-DOCKER-002") ? 0 : 1;
}

/** One line typed by the person at the terminal, or null when there is no terminal to ask (a service, CI, a pipe with no tty). */
function ask(question: string): string | null {
	// The desktop app asks its own questions and passes the answers as flags.
	if (jsonMode()) return null;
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

const DIRECT_WARNING = (posixUsers: boolean) => (process.platform === "win32" ? windowsDirectWarning(accountName()) : POSIX_DIRECT_WARNING(posixUsers));

const POSIX_DIRECT_WARNING = (posixUsers: boolean) => `
  Direct mode is NOT containerized.

  Agents, terminals and everything a repository runs become ordinary
  processes on this machine. They can reach its network and devices and use
  whatever is installed here. ${
		posixUsers
			? `Each workspace gets its own POSIX user, so one
  workspace cannot read another's files or this runner's data, but nothing
  else separates it from the machine.`
			: `On this machine they run as YOUR user
  account (${process.env.USER ?? "the account running Yard"}): they can read and change your files.`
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
			failStep("Mode", `unknown mode "${flagged}"`, [], `${upCommand} --mode docker   (or --mode direct)`);
			return false;
		}
		mode = parsed.data;
	} else if (saved) {
		mode = saved;
	} else {
		const answer = ask(prompt("Mode  1) Docker, recommended: a container per workspace   2) Direct, no containers", "Enter for 1"));
		mode = answer === "2" || answer?.toLowerCase() === "direct" ? "direct" : "docker";
	}
	if (mode === "direct" && saved !== "direct") {
		const posixUsers = loadConfig({ ...process.env, RUNNER_MODE: "direct" }).posixMode === "host";
		say(DIRECT_WARNING(posixUsers));
		if (!has("yes")) {
			const answer = ask(prompt('Type "direct" to run without containers', "Enter for Docker"));
			if (answer === null) {
				failStep("Mode", "direct mode needs confirmation", ["There is no terminal to ask on."], `${upCommand} --mode direct --yes`);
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
	if (process.platform === "win32") return setupDirectWindows(config);
	const present = async (tool: string) => (await hostExec(["sh", "-c", `command -v ${tool}`])).code === 0;
	const missing: string[] = [];
	for (const tool of ["git", "python3", "bash", "tar"]) if (!(await present(tool))) missing.push(tool);
	if (missing.length) {
		failStep("Box image", `direct mode needs these on this machine: ${missing.join(", ")}`, [], `install ${missing.join(", ")}, then run "${upCommand}"`, windowsToolErrorCode(missing[0]!));
		return false;
	}
	const dir = await materializeBoxContext(directToolsDir(config.dataDir));
	// Workspace users run these helpers, so they must be able to reach them; git runs the credential helper directly.
	chmodSync(dir, 0o755);
	for (const script of ["askpass.sh", "yard-display.sh", "yard-pty.py"]) chmodSync(join(dir, script), 0o755);
	writeToolLaunchers(dir, { platform: process.platform, runner: compiled ? process.execPath : null });
	say(stepLine("Docker", "skipped", "not needed in direct mode"));
	say(stepLine("Box image", "done", "none in direct mode: git, python3, bash and tar found"));
	return toolsStep(upCommand);
}

/**
 * Windows: Git for Windows brings bash, sh and the Unix tools; Python 3 and tar are looked for where they are
 * installed, not on Path (Git only puts git.exe there, and `python3` is usually the Microsoft Store stub).
 */
/** How Windows tools are looked for on this PC: `where`, `py -3 -c …` and file checks. */
function hostWindowsProbe() {
	const run = async (argv: string[]) => {
		const res = await hostExec(argv, { timeoutMs: 15_000 });
		return { code: res.code, stdout: res.stdout };
	};
	return { env: process.env, exists: existsSync, run };
}

async function setupDirectWindows(config: RunnerConfig): Promise<boolean> {
	const { run } = hostWindowsProbe();
	const where = async (tool: string) => (await run(["where", tool])).code === 0;
	// Found again on every `up`: tools saved by an earlier setup may have moved.
	const found = await ensureWindowsTools({ ...config, windowsTools: null }, { probe: hostWindowsProbe(), save: updatePersistedConfig });
	const git = await where("git");
	if (!found.tools || !git) {
		const missing = [...found.missing];
		if (!git && !missing.some((m) => m.tool === "Git for Windows")) missing.unshift({ tool: "Git for Windows", why: "git itself (git.exe is not on Path)", install: ["Install it again with the default options, so git.exe is on Path:", "  winget install --id Git.Git -e"] });
		failStep("Box image", `direct mode on Windows needs: ${missing.map((m) => m.tool).join(", ")}`, [], `install ${missing.map((m) => m.tool).join(" and ")} (see above), then run "${upCommand}" in a new PowerShell window`, windowsToolErrorCode(missing[0]!.tool));
		fail(missingToolsBlock(missing, upCommand));
		return false;
	}
	config.windowsTools = found.tools;
	const terminals = await ensurePywinpty(config, found.tools.python);
	const dir = await materializeBoxContext(directToolsDir(config.dataDir));
	writeToolLaunchers(dir, { platform: "win32", runner: compiled ? process.execPath : null, sh: found.tools.sh });
	say(stepLine("Docker", "skipped", "not needed in direct mode"));
	say(stepLine("Box image", "done", `none in direct mode: Git Bash (${found.tools.bash}), Python (${found.tools.python}) and tar found`));
	say(detailLine(terminals ? "terminals: ConPTY (pywinpty)" : "terminals: not available (pywinpty could not be installed; agents still run)"));
	if (!terminals) fail(actionBlock("terminals need pywinpty", ["Terminals in Yard need the pywinpty package and it could not be installed (no network?).", "On this PC, run:", `  "${found.tools.python}" -m pip install --target "${join(config.dataDir, "pylib")}" pywinpty`, "Agents run without it."]));
	// git, git-lfs and an agent CLI: each missing one offered to install; the agent block only when none was found.
	return toolsStep(upCommand);
}

/**
 * Windows: a program installed a moment ago (winget, the Claude Code installer) is on the user's or machine's Path in
 * the registry, not yet on this process's. Read them again so it is found without a new window. Elsewhere: the
 * folders installers put programs in that a fresh shell may not have yet.
 */
async function refreshPath(): Promise<void> {
	if (process.platform === "win32") {
		const res = await hostExec(["powershell.exe", "-NoProfile", "-Command", "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"], { timeoutMs: 15_000 }).catch(() => null);
		const fresh = res?.code === 0 ? res.stdout.trim() : "";
		if (fresh) process.env.PATH = `${fresh};${process.env.PATH ?? process.env.Path ?? ""}`;
		return;
	}
	const extra = [join(homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin"].filter((dir) => existsSync(dir) && !(process.env.PATH ?? "").split(":").includes(dir));
	if (extra.length) process.env.PATH = `${process.env.PATH ?? ""}:${extra.join(":")}`;
}

/** Runs an install command the person said yes to, its output going straight to their terminal. */
async function runInstall(command: string): Promise<boolean> {
	say(`  running: ${command}`);
	const argv = process.platform === "win32" ? ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command] : ["sh", "-c", command];
	try {
		const proc = Bun.spawn(argv, { stdin: "inherit", stdout: "inherit", stderr: "inherit" });
		return (await proc.exited) === 0;
	} catch (err) {
		fail(`  could not run it: ${err instanceof Error ? err.message : err}`);
		return false;
	}
}

/**
 * The machine's tools for direct mode, as lines under the setup's step: git (required), git-lfs and an agent CLI. In a
 * terminal each missing one is offered to install (Enter for yes) with this platform's command, then everything is
 * checked again. What is still missing is said once, in an ACTION NEEDED block with the commands. False when a
 * required tool is still missing.
 */
async function toolsStep(then: string, options: { offer?: boolean } = {}): Promise<boolean> {
	const detect = async () => toolChecks(await detectTools(), process.platform);
	// What the running runner does too (`Runner.findTools`): a git-lfs outside this PATH is looked for and used.
	const found = await resolveToolPath(hostToolProbe(loadPersistedConfig(loadConfig().dataDir)?.windowsTools?.bash));
	addToProcessPath(found.add);
	let checks = await detect();
	say(detailLine("tools on this machine:"));
	for (const line of toolLines(checks)) say(detailLine(`  ${line}`));
	if (found.add.length) say(detailLine(`  git-lfs is in ${found.add[0]}, which this PATH lacks: Yard adds that folder to its own PATH and uses it.`));
	if (!found.gitLfs && found.msys2) say(detailLine(`  only an MSYS2 git-lfs is here (${found.msys2}): the Git for Windows Yard uses cannot use it. Install Git LFS for Windows: winget install --id GitHub.GitLFS -e`));
	const offer = (options.offer ?? true) && hasTerminal() && !has("yes");
	if (offer && checks.some((c) => !c.ok)) {
		let installed = false;
		for (const check of checks.filter((c) => !c.ok)) {
			for (const choice of check.install) {
				if (!choice.runnable) continue;
				const answer = ask(yesNoPrompt(`Install ${choice.label} now (${choice.command})?`));
				if (answer === null) break;
				if (answer !== "" && !/^y/i.test(answer)) continue;
				if (await runInstall(choice.command)) installed = true;
				else fail(`  ${choice.label} did not install; the command is in the block below`);
				break;
			}
		}
		if (installed) {
			await refreshPath();
			checks = await detect();
			say(detailLine("checked again:"));
			for (const line of toolLines(checks)) say(detailLine(`  ${line}`));
		}
	}
	const block = missingToolsAction(checks, then);
	if (block) fail(block);
	return !checks.some((c) => c.required && !c.ok);
}

/**
 * Terminals on Windows run through ConPTY, which Python reaches with the pywinpty package: installed once into
 * `<dataDir>/pylib` (not the user's site-packages, which a workspace's own APPDATA would hide). True when it is there.
 */
async function ensurePywinpty(config: RunnerConfig, python: string): Promise<boolean> {
	const target = join(config.dataDir, "pylib");
	const check = () => hostExec([python, "-c", `import sys; sys.path.insert(0, ${JSON.stringify(target)}); import winpty`], { timeoutMs: 30_000 });
	if ((await check()).code === 0) return true;
	say(detailLine("installing pywinpty for terminals…"));
	const res = await hostExec([python, "-m", "pip", "install", "--disable-pip-version-check", "--quiet", "--upgrade", "--target", target, "pywinpty"], { timeoutMs: 5 * 60_000 });
	if (res.code !== 0) return false;
	return (await check()).code === 0;
}

/**
 * Where workspace homes go: `--home-root`, else the saved choice. On Windows' first direct `up` it is asked, with a
 * short default (worktrees add their own depth under the 260-character path limit).
 */
function chooseHomeRoot(config: RunnerConfig, tty: boolean): boolean {
	const given = arg("home-root");
	const saved = loadPersistedConfig(config.dataDir)?.homeRoot;
	let dir = given;
	if (!dir && !saved && !process.env.RUNNER_HOME_ROOT && config.mode === "direct" && process.platform === "win32") {
		const fallback = defaultWindowsHomeRoot(process.env);
		dir = (tty ? ask(prompt("Folder for workspaces", `Enter for ${fallback}`)) : null) || fallback;
	}
	if (!dir) return true;
	const problem = homeRootProblem(dir);
	if (problem) {
		failStep("Mode", problem, [], `${upCommand} --home-root <folder>`, "YRD-DATADIR-001");
		return false;
	}
	const target = resolve(dir);
	if (target !== saved) updatePersistedConfig(config.dataDir, { homeRoot: target });
	if (process.env.RUNNER_HOME_ROOT && resolve(process.env.RUNNER_HOME_ROOT) !== target) fail(`! RUNNER_HOME_ROOT=${process.env.RUNNER_HOME_ROOT} is set in this shell and wins over --home-root.`);
	return true;
}

const dockerVersion = () => hostExec(["docker", "version", "--format", "{{.Server.Version}}"], { timeoutMs: 15_000 });

/** A failed step: its line, what to do under it, and the one `Next:` line every failed run ends with. */
function failStep(step: SetupStep, headline: string, details: string[], next: string, code: RunnerErrorCode | null = stepErrorCode(step)): void {
	fail(stepLine(step, "failed", headline));
	for (const line of details) fail(detailLine(line));
	fail(nextLine(next, code));
}

/** The account the runner runs as, by name: `$USER`, which a shell from `su` may not have, else the password database's. */
function accountName(): string {
	if (process.env.USER) return process.env.USER;
	try {
		return userInfo().username;
	} catch {
		return "this account";
	}
}

/** This account may enter `dir`. */
function enterable(dir: string): boolean {
	try {
		accessSync(dir, constants.R_OK | constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

/** The `docker` group of /etc/group for this account, against the groups this process has. Null off Linux or without one. */
function accountDockerGroup(): DockerGroup | null {
	if (process.platform !== "linux") return null;
	try {
		return dockerGroup(readFileSync("/etc/group", "utf8"), accountName(), process.getgroups?.() ?? []);
	} catch {
		return null;
	}
}

/** Whether `sudo` works for this account: without a password now, or it is in the sudo/wheel group. */
async function canSudo(): Promise<boolean> {
	if (isRoot() || !resolveProgram("sudo")) return false;
	if ((await hostExec(["sudo", "-n", "true"], { timeoutMs: 5_000 })).code === 0) return true;
	const groups = await hostExec(["id", "-Gn"], { timeoutMs: 5_000 });
	return /(^|\s)(sudo|wheel|admin)(\s|$)/.test(groups.stdout);
}

/** What runs the setup again: `yard runner up`, with `--data-dir` for a runner outside the default data directory. */
let upCommand = "yard runner up";

/** The working directory the setup started in, when this account could not enter it (the setup then moved out of it). */
let startCwd: string | null = null;

/** Out of a working directory this account cannot enter (`su <user>` from `/root`), into the home directory. */
function leaveUnenterableCwd(): void {
	let cwd: string | null = null;
	try {
		cwd = process.cwd();
	} catch {
		// Removed under us.
	}
	if (cwd && enterable(cwd)) return;
	startCwd = cwd ?? "(removed)";
	try {
		process.chdir(hostCwd());
	} catch {
		// hostCwd() passes the directory to every host command anyway.
	}
}

/**
 * Docker is there and running, or made so: on Linux as root it offers to install Docker Engine (get.docker.com) or to
 * start a stopped daemon; `--install-docker` does it without asking, `--no-install-docker` never offers. Everywhere
 * else it says what to run, and who runs it.
 */
async function checkDocker(): Promise<boolean> {
	let res = await dockerVersion();
	let problem = dockerProblem(res, accountDockerGroup());
	let did: string | null = null;
	if (problem !== "ok") {
		const flag = has("install-docker") ? "install" : has("no-install-docker") ? "never" : undefined;
		const error = res.stderr.trim().split("\n")[0] || undefined;
		const cwd = startCwd ?? hostCwd();
		const plan = dockerPlan({
			problem,
			platform: process.platform,
			root: isRoot(),
			tty: hasTerminal(),
			flag,
			user: accountName(),
			sudo: problem === "no-permission" || problem === "cli-missing" || problem === "daemon-down" ? await canSudo() : false,
			dockerPath: resolveProgram("docker") ?? unrunnableOnPath("docker"),
			cwd,
			cwdEnterable: enterable(cwd),
			error,
			upCommand,
		});
		if (plan.action === "fail") {
			const shown = problem === "unknown" || problem === "cannot-exec" || !verbose() || !error ? plan.lines : [...plan.lines, `(docker said: ${error})`];
			failStep("Docker", plan.headline, shown, plan.next, dockerErrorCode(problem));
			return false;
		}
		if (plan.action === "ask" && !yes(ask(plan.question))) {
			failStep("Docker", `not changed. To ${plan.what} yourself, run:`, plan.commands.map((argv) => `  ${argv[0] === "sh" ? argv[2] : argv.join(" ")}`), `run those, then "${upCommand}"`, dockerErrorCode(problem));
			return false;
		}
		for (const argv of plan.commands) {
			const shown = argv[0] === "sh" ? argv[2]! : argv.join(" ");
			say(detailLine(`$ ${shown}`));
			const code = await streamCommand(argv, (line) => say(detailLine(`  ${line}`)));
			if (code !== 0) {
				failStep("Docker", `${shown} exited with code ${code}`, ["Install Docker Engine by hand: https://docs.docker.com/engine/install/"], `install Docker Engine, then run "${upCommand}"`, dockerErrorCode(problem));
				return false;
			}
		}
		did = problem === "cli-missing" ? "installed just now" : "started just now";
		res = await dockerVersion();
		problem = dockerProblem(res, accountDockerGroup());
		// Docker Desktop starts its engine a while after its window: asked again every few seconds, for so long.
		const until = Date.now() + (plan.action === "ask" ? (plan.waitMs ?? 0) : 0);
		if (problem !== "ok" && until > Date.now()) say(detailLine(`waiting for Docker to answer (up to ${Math.round((until - Date.now()) / 60_000)} minutes)…`));
		while (problem !== "ok" && Date.now() < until) {
			await new Promise((resolve) => setTimeout(resolve, 3_000));
			res = await dockerVersion();
			problem = dockerProblem(res, accountDockerGroup());
		}
		if (problem !== "ok") {
			const error = res.stderr.trim().split("\n")[0];
			failStep("Docker", `still not running after trying to ${plan.what}`, error ? [`(${error})`] : [], process.platform === "linux" ? `look at "systemctl status docker", then run "${upCommand}"` : `look at Docker Desktop (it may still be starting), then run "${upCommand}"`, dockerErrorCode(problem));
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
		const result = await ensureBoxImage({
			image: config.boxImage,
			contextDir: join(config.dataDir, "box"),
			gpu,
			force,
			exec: hostExec,
			onLine: (l) => {
				const progress = imageProgress(l);
				if (progress) emitSetup({ type: "progress", step: "Box image", ...progress });
				say(detailLine(l));
			},
		});
		say(stepLine("Box image", "done", `${config.boxImage} ${result}`));
		if (gpu && result === "built") {
			const gpuImage = `${config.boxImage.replace(/:[^/]*$/, "")}:gpu`;
			updatePersistedConfig(config.dataDir, { boxImage: gpuImage });
			config.boxImage = gpuImage;
			say(detailLine(`GPU found (${caps.gpu.join(", ")}): boxes use ${gpuImage}`));
		}
		// With Sysbox, workspaces may turn on Docker inside containers: their sidecar's image is built now, not on first use.
		if (caps.sandboxedDocker) {
			const sidecar = await ensureDockerSidecarImage({ image: DOCKER_SIDECAR_IMAGE, contextDir: join(config.dataDir, "box"), force, exec: hostExec, onLine: (l) => say(detailLine(l)) });
			say(detailLine(`Sysbox found: ${DOCKER_SIDECAR_IMAGE} ${sidecar} for Docker inside containers`));
		}
		return true;
	} catch (err) {
		failStep("Box image", err instanceof Error ? err.message : String(err), [], `fix that, then run "${upCommand}" (yard runner setup --rebuild builds the image again)`);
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
	`a different computer (another token) uses ${dataDir}, and two cannot share a data directory. Give each one on this machine its own: set RUNNER_DATA_DIR, e.g. RUNNER_DATA_DIR=${dataDir}/runner-2 (with the compose file, a folder under the mounted /var/lib/yard)`;

/** Says once that this runner waits for the one holding the data directory (`runner_waiting`), or that it is another runner's (`data_dir_taken`). */
function logWaiting(dataDir: string, holder: number, token: string | null): void {
	if (heldByOtherRunner(dataDir, token)) log.error("data_dir_taken", { pid: holder, note: `${sharedDataDirFix(dataDir)}. This one waits until that one stops.` });
	else log.warn("runner_waiting", { pid: holder, note: "Yard is already running from this data directory (two would take turns on the link); this one starts when it stops" });
}

/** Waits until no other runner holds this data directory, saying once that it does. */
async function waitForOtherRunner(dataDir: string, holder: number, token: string | null): Promise<void> {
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

const linkLine = (status: RuntimeStatus) =>
	`${status.connected ? `connected to ${status.apiUrl} as ${status.runnerId} (since ${status.changedAt})` : `not connected to ${status.apiUrl ?? "the API"} since ${status.changedAt}; it keeps trying`}${status.updatePending ? "; an update installs once nothing runs" : ""}`;

/** What `start` and `up` say instead of starting a second runner. */
function alreadyRunning(holder: number, service: ServiceManager | null, status: RuntimeStatus | null, shared?: { dataDir: string; token: string | null }): void {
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

/** Runs the daemon until SIGINT/SIGTERM or a fatal link error. `onConnected` runs once, at the first welcome (the setup's "Online" step). */
async function start(config: RunnerConfig, hooks: { onConnected?: (runnerId: string) => void } = {}): Promise<number> {
	const by = startedBy();
	if (!config.apiUrl || !config.token) {
		fail("this computer is not enrolled. Run: yard runner up --token <token> [--api <url>]");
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
			fail(missingToolsBlock(found.missing, upCommand));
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

/**
 * A `yard` the shell does not find: the line that puts its folder on `PATH`, on stderr so that what a command
 * prints for scripts (`yard version`) stays what it was. Only an installed build has a folder of its own.
 */
function sayPathNotice(): void {
	const notice = compiled ? pathNotice(dirname(process.execPath), { exe: process.execPath }) : null;
	// Framed: a plain line here was lost among the setup's step lines.
	if (notice) fail(actionBlock("add yard to your PATH", notice.split("\n")));
}

/** The path and version of another `yard` that the shell finds before this one, or null. */
async function shadowedBy(): Promise<{ path: string; version: string | null } | null> {
	if (!compiled) return null;
	const path = shadowingYard(process.execPath);
	if (!path) return null;
	const res = await hostExec([path, "version"], { timeoutMs: 5_000 });
	const version = res.code === 0 ? (res.stdout.trim().split("\n")[0] ?? "").replace(/^yard\s+/, "") || null : null;
	return { path, version };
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
		say(same ? `yard ${RUNNER_VERSION} is up to date (yard update --force installs it again)` : updateNotice(available, checkoutRoot));
		return 0;
	}
	if (!compiled) return updateCheckout(available, same);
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
	if (!restarted.length) say("restart Yard to use it (stop the running one, then: yard runner start)");
	sayPathNotice();
	return 0;
}

/**
 * `yard update` on a checkout: it runs as `bun`, so there is no executable to swap. Without `--pull` it prints the
 * commands that update it, with the checkout's folder; with `--pull` it runs them (a clean tree, a fast-forward only)
 * and restarts the services as `yard update` does for a build.
 */
async function updateCheckout(available: AvailableUpdate, same: boolean): Promise<number> {
	const root = checkoutRoot ?? process.cwd();
	const commands = checkoutUpdateCommands(root);
	if (!has("pull")) {
		say(`${same ? `${available.latest} cannot be reinstalled` : `${available.latest} is available`}, but Yard here runs from a checkout (${root}), so yard update cannot swap it.`);
		say("Update the checkout with:");
		for (const line of commands) say(`  ${line}`);
		say("then restart Yard. Or run: yard update --pull (does the same and restarts the service)");
		return 1;
	}
	const git = (args: string[]) => hostExec(["git", "-C", root, ...args], { timeoutMs: 5 * 60_000 });
	const status = await git(["status", "--porcelain", "--untracked-files=no"]);
	if (status.code !== 0) {
		fail(`could not read the checkout at ${root}: ${status.stderr.trim() || "git status failed"}`);
		return 1;
	}
	if (status.stdout.trim()) {
		fail(`the checkout at ${root} has changes; commit or stash them first, nothing was pulled:\n${status.stdout.trimEnd()}`);
		return 1;
	}
	say(`pulling ${root}…`);
	const pull = await git(["pull", "--ff-only"]);
	if (pull.code !== 0) {
		fail(`git pull --ff-only failed (is the branch ahead of or diverged from its upstream?): ${pull.stderr.trim()}`);
		return 1;
	}
	say("bun install…");
	const install = await hostExec([process.execPath, "install"], { cwd: root, timeoutMs: 10 * 60_000 });
	if (install.code !== 0) {
		fail(`bun install failed: ${install.stderr.trim()}`);
		return 1;
	}
	const t = currentTarget();
	const restarted = await restartAllServices(hostExec, t);
	for (const r of restarted) say(r.restarted ? `service ${serviceName(r.instance, t)} restarted (${r.instance.dataDir}) ✓` : `could not restart ${serviceName(r.instance, t)} (${r.instance.dataDir}): yard runner service status${dataDirFlag(r.instance.dataDir)}`);
	if (!restarted.length) say("updated; restart Yard to use it (stop the running one, then start it again)");
	return 0;
}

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
async function service(config: RunnerConfig, options: { guided?: boolean } = {}): Promise<number> {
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
async function serviceControlCommand(config: RunnerConfig, action: ServiceAction): Promise<number> {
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

/**
 * `yard runner direct set|off`: where this runner listens for browsers that reach it on its own address. Saved in
 * the data directory; the running runner picks it up when restarted. The address itself (https://…) is set by an org
 * admin on the Runners page, and checked by the API against this machine's device key.
 */
function directCommand(config: RunnerConfig): number {
	const action = process.argv[3];
	if (action === "off") {
		updatePersistedConfig(config.dataDir, { direct: undefined });
		say("direct serving is off. Restart Yard (yard runner service restart) to stop listening.");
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
	say("Restart Yard (yard runner service restart), then an org admin sets the https address on the Computers page → Settings.");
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
		if (dir !== base && loadPersistedConfig(dir)?.token === currentToken(dir, token)) return { dir, existing: true };
	}
	for (let n = 2; ; n++) {
		const dir = join(base, `runner-${n}`);
		const checked = validateDataDir(dir);
		if ("dir" in checked && !holdsRunner(dir)) return { dir, existing: false };
	}
}

type DataDirChoice = { dir: string; note?: string };

/** Why a new runner cannot keep its data in `dir`, or null: it must be valid, and this account must be able to write there. */
function dataDirProblem(dir: string): string | null {
	const checked = validateDataDir(dir);
	if ("error" in checked) return checked.error;
	let at = checked.dir;
	while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
	try {
		accessSync(at, constants.W_OK | constants.X_OK);
		return null;
	} catch {
		return `${accountName()} cannot write to ${at}`;
	}
}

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
		// Almost everyone keeps the default: it is asked for only when it cannot be used (--data-dir picks another).
		const problem = dataDirProblem(current);
		if (!problem) return { dir: current };
		if (!tty || has("yes")) {
			failStep("Data directory", problem, [], `${upCommand} --data-dir <path>`);
			return 1;
		}
		fail(detailLine(problem));
		for (let tries = 0; tries < 3; tries++) {
			const answer = ask(prompt("Data directory", "type a path, or Enter to stop"));
			if (!answer) break;
			const checked = validateDataDir(answer);
			const why = "error" in checked ? checked.error : dataDirProblem(checked.dir);
			if ("dir" in checked && !why) return { dir: checked.dir };
			fail(detailLine(why ?? "not usable"));
		}
		failStep("Data directory", "no usable data directory given", [], `${upCommand} --data-dir <path>`);
		return 1;
	}
	if (!token || currentToken(current, token) === saved?.token) return { dir: current };
	const second = secondRunnerDir(current, token);
	if (second.existing) return { dir: second.dir, note: "this token's computer, set up earlier" };
	if (owner?.runnerId) {
		// A new token for the same runner (rotated in Yard) is an update, not another runner. Asked without the device
		// key first: another runner's token must not get pinned to this directory's key, which would hold it for an
		// admin once it runs from a directory of its own. Only a runner already pinned (this one) is asked with it.
		const api = serverFor(saved?.apiUrl);
		let check = await checkToken(loadConfig(), api, token, { device: false });
		if (!check.ok && check.refused && /refused this machine/.test(check.reason)) check = await checkToken(loadConfig(), api, token);
		if (check.ok && check.runnerId === owner.runnerId) return { dir: current, note: "a new token for the computer that is here" };
		if (!check.ok && check.refused) {
			failStep("Token", check.reason, [], "check the token in Yard → Computers (Register computer makes a new one), then run this again");
			return 1;
		}
	}
	if (has("replace")) return { dir: current, note: "replacing the computer that was here" };
	const t = currentTarget();
	const inst = findInstance(current, t);
	const state = serviceManager(t) && existsSync(serviceFile(t, inst)) ? await serviceState(hostExec, t, inst) : null;
	const runnerId = owner?.runnerId ?? readRuntimeStatus(current)?.runnerId;
	say(`This machine is already set up as a computer, in ${current}`);
	say(`  ${[runnerId ? `computer ${runnerId}` : "a computer", saved?.apiUrl ? `connected to ${saved.apiUrl}` : null, state ? `service ${serviceName(inst, t)} (${state.running ? "running" : state.state})` : "no service"].filter(Boolean).join("  ·  ")}`);
	const replaceSteps = owner?.runnerId ? commandChain(["yard runner service stop", "yard runner adopt-data-dir --yes", "yard runner up --token <token> --replace"]) : "yard runner up --token <token> --replace";
	const secondCommand = `yard runner up --token <token> --data-dir ${second.dir}   (the install script takes --data-dir too)`;
	// The org the token belongs to: what `add-org` needs. Asked without the device key, so nothing is pinned by asking.
	const api = serverFor(saved?.apiUrl);
	let who = await checkToken(loadConfig(), api, token, { device: false });
	if (!who.ok && who.refused && /refused this machine/.test(who.reason)) who = await checkToken(loadConfig(), api, token);
	const orgId = who.ok ? who.org : null;
	if (!orgId) {
		failStep("Data directory", `this token's organization could not be resolved${who.ok ? " (a personal or official computer has none)" : `: ${who.reason}`}`, [`to add a second computer:  ${secondCommand}`, `to replace that computer:  ${replaceSteps}`], "to add an organization to the existing computer: yard runner add-org <org-id> <token>");
		return 1;
	}
	const addCommand = `yard runner add-org ${orgId} <token>${dataDirFlag(current)}`;
	say("What should this token do?");
	say(`  1) Add this org (${orgId}) to the existing computer: no new service, no restart (recommended)`);
	say(`  2) Add a second computer next to it, in ${second.dir} (advanced)`);
	say(`  3) Replace that computer: move its service to this token (its workspaces stay in ${current})`);
	let answer: string | null;
	if (has("yes")) answer = "1";
	else {
		answer = ask(prompt("Choose 1, 2 or 3", "Enter for 1")) ;
		if (answer === null) {
			failStep("Data directory", "nothing was changed: there is no terminal to ask on", [`to add a second computer:  ${secondCommand}`, `to replace that computer:  ${replaceSteps}`], `to add this org to the existing computer: ${addCommand}`);
			return 1;
		}
		if (answer.trim() === "") answer = "1";
	}
	if (answer.trim() === "1") {
		try {
			say(stepLine("Data directory", "done", await addOrgCommand(current, api, orgId, token, has("replace"))));
		} catch (error) {
			failStep("Data directory", error instanceof Error ? error.message : String(error), [`to add a second computer:  ${secondCommand}`, `to replace that computer:  ${replaceSteps}`], addCommand);
			return 1;
		}
		return 0;
	}
	if (answer.trim() === "3") {
		if (owner?.runnerId) {
			// Its workspaces belong to that runner: the new one would be refused the data directory at its first connection.
			// Asked here, the steps are done here: its service stopped, the directory released, then this runner takes it.
			const pid = runningInstance(current);
			say(`The workspaces in ${current} belong to computer ${owner.runnerId}, which ${pid !== null ? `is running on this machine now (pid ${pid})` : "is not running on this machine now"}.`);
			if (yes(ask(yesNoPrompt(pid !== null ? "Stop it and let this token's computer take the data directory over?" : "Let this token's computer take the data directory over?")))) {
				if (pid !== null && state?.running && (await serviceControlCommand(loadConfig(), "stop")) !== 0) {
					failStep("Data directory", `the service of computer ${owner.runnerId} did not stop`, [], replaceSteps);
					return 1;
				}
				const still = runningInstance(current);
				if (still !== null) {
					failStep("Data directory", `Yard still runs from ${current} (pid ${still}): stop it first`, [], replaceSteps);
					return 1;
				}
				releaseOwner(current);
				return { dir: current, note: `replacing computer ${owner.runnerId}: ${pid !== null ? "it was stopped and " : ""}its data directory released` };
			}
			failStep("Data directory", `the workspaces in ${current} belong to computer ${owner.runnerId}`, ["Release them first, only if that computer is gone for good."], replaceSteps);
			return 1;
		}
		return { dir: current, note: "replacing the computer that was here" };
	}
	return { dir: second.dir, note: `a second computer on this machine, next to ${current}` };
}

/**
 * `yard runner up`: the guided setup. Data directory, token, mode, Docker, box image, service, online: each step is
 * printed done or failed, questions are asked only for what is missing (each has a flag), and running it again
 * carries on from what was saved. "Setup complete" only once the runner is connected.
 */
async function up(given?: string): Promise<number> {
	leaveUnenterableCwd();
	// `given`: from `yard runner connect`. `--token-stdin`: the desktop app hands the token over on stdin, never on a
	// command line other accounts can list.
	const tokenArg = given ?? (has("token-stdin") ? (await new Response(Bun.stdin.stream()).text()).trim() || undefined : arg("token"));
	const tty = hasTerminal();
	let before = loadConfig();
	if (serverArg() && !tokenArg && before.token) {
		fail("--server goes with a token: yard runner up --token <token> --server <url>");
		fail(nextLine("yard runner config set api <url>   (to change only the API)"));
		return 1;
	}
	let holder = otherInstance(before.dataDir);
	if (holder !== null && !has("service") && waitsForLock()) {
		// A container's pid 1 (a redeploy starting the new container before the old one stops) or a service: refusing means
		// exiting, and Docker or the service manager would start this again in a loop. Wait, then go on as on a free machine.
		const token = tokenArg ?? before.token;
		say(heldByOtherRunner(before.dataDir, token) ? `${sharedDataDirFix(before.dataDir)}. Waiting for it to stop…` : `another Yard process (pid ${holder}) still uses this data directory: waiting for it to stop…`);
		await waitForOtherRunner(before.dataDir, holder, token);
	}
	const user = accountName();
	say(headerLine({ version: RUNNER_VERSION, exe: compiled ? process.execPath : null, user, host: hostname().split(".")[0] ?? "", home: homedir() }));
	if (process.platform === "win32") say("Windows support is experimental. Docker mode runs Linux boxes through Docker Desktop; direct mode (--mode direct) runs agents as Windows programs on this PC.");
	// The install script has said both already.
	if (!fromInstaller()) {
		sayPathNotice();
		const shadow = await shadowedBy();
		if (shadow) fail(`! ${shadowWarning(shadow.path, shadow.version)}`);
	}

	// 1. Data directory
	const chosen = await chooseDataDir(tokenArg, tty);
	if (typeof chosen === "number") return chosen;
	process.env.RUNNER_DATA_DIR = chosen.dir;
	before = loadConfig();
	const d = dataDirFlag(before.dataDir);
	upCommand = `yard runner up${d}`;
	say(stepLine("Data directory", "done", `${tildePath(before.dataDir, homedir())}${chosen.note ? ` (${chosen.note})` : ""}`));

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
	else if (tty) asService = yes(ask(yesNoPrompt("Run as a background service, started at boot?")));
	// No terminal and no flag: a container, or a script that wants the runner in the foreground, as before.
	else asService = false;

	// Before the token is asked for: what would otherwise fail later, in one short block.
	const mode = arg("mode") ?? (has("direct") ? "direct" : (process.env.RUNNER_MODE ?? saved?.mode ?? "docker"));
	// A user unit needs a user manager; only where systemd runs at all (not in a container).
	const needsSession = t.platform === "linux" && !t.root && existsSync("/run/systemd/system");
	const session = needsSession ? (asService ? await ensureUserSession(hostExec, t) : await ensureUserSession(hostExec, t, { enable: false, waitMs: 0 })) : null;
	const checks = preflight({
		user,
		home: homedir(),
		cwd: startCwd ?? process.cwd(),
		cwdEnterable: startCwd === null,
		dockerGroup: accountDockerGroup(),
		docker: mode !== "direct",
		userSession: session ? { ok: session.ok, service: asService } : null,
	});
	for (const note of checks) {
		fail(`! ${note[0]}`);
		for (const line of note.slice(1)) fail(`  ${line}`);
	}

	// 2. Token: checked and saved before anything that can fail, so it is never asked for twice.
	let token = tokenArg ? currentToken(before.dataDir, tokenArg) : null;
	if (!token && !before.token) {
		token = tty ? askSecret(prompt("Computer token", "from Yard → Computers → Register computer; typing is hidden; Enter without one: connect with a code instead (yard connect)")) : null;
		if (!token) {
			failStep("Token", "not connected yet", ["Connect this machine with a code confirmed in the browser, no token to copy."], `yard connect${d}`);
			return 1;
		}
	}
	if (token) {
		const apiUrl = serverFor(loadPersistedConfig(before.dataDir)?.apiUrl);
		if (token === before.token && apiUrl === before.apiUrl && holder !== null) say(stepLine("Token", "done", "saved; the running service uses it"));
		else {
			const enrolled = await enroll(before, apiUrl, token);
			if (!enrolled.ok) {
				failStep("Token", enrolled.reason, ["Nothing else was changed."], `check the token in Yard → Computers (Register computer makes a new one), then: yard runner up --token <token>${d}`);
				return 1;
			}
			say(stepLine("Token", "done", enrolled.confirmed ? `checked and saved (computer ${enrolled.runnerId})` : `saved, not confirmed yet: ${enrolled.reason}. It is confirmed when this computer connects.`));
		}
	} else say(stepLine("Token", "done", before.tokenFromEnv ? "from the environment (RUNNER_TOKEN)" : `saved earlier${saved?.enrolledAt ? "" : ", not confirmed yet"}`));
	if (!loadConfig().apiUrl) {
		failStep("Token", "no server", ["(or set YARD_SERVER and RUNNER_TOKEN)"], `yard connect${d}`);
		return 1;
	}

	if (serviceManager(t) && (tty || has("service") || has("no-service")) && loadPersistedConfig(before.dataDir)?.service !== asService) updatePersistedConfig(before.dataDir, { service: asService });

	// 3. Mode
	if (!(await chooseMode(loadConfig()))) return 1;
	if (!chooseHomeRoot(loadConfig(), tty)) return 1;
	let config = loadConfig();
	say(stepLine("Mode", "done", config.mode === "direct" ? `direct: no containers${config.posixMode === "host" ? ", one POSIX user per workspace" : ", everything runs as this account"}` : `docker: one container per workspace${config.posixMode === "host" ? ", one POSIX user per workspace" : ""}`));

	// 4, 5. Docker and the box image
	// A failed step has said what to do next; the token is saved and not asked for again.
	if (!(await setup(config, has("rebuild")))) return 1;
	config = loadConfig();
	const available = await checkForUpdate(config.apiUrl!, { timeoutMs: 4_000 }).catch(() => null);
	if (available) say(updateNotice(available, checkoutRoot));

	// 6, 7. Service, and online
	if (asService) return service(config, { guided: true });
	say(stepLine("Service", "skipped", serviceManager(t) ? "runs in this terminal (add --service to keep it running in the background)" : `no background service on ${process.platform}: runs in this terminal`));
	say(stepLine("Online", "waiting", "connecting… (Ctrl-C stops Yard)"));
	return start(config, {
		onConnected: (runnerId) => {
			say(stepLine("Online", "done", `connected to ${config.apiUrl} as ${runnerId}`));
			say("Setup complete. This computer shows as online under Yard → Computers while this terminal runs it (Ctrl-C stops it).");
		},
	});
}

/** The workspaces running on this runner right now: a mode change would cut them off. */
async function runningWorkspaces(config: RunnerConfig): Promise<string[]> {
	if (config.mode === "direct") {
		const holder = runningInstance(config.dataDir);
		return holder !== null ? [`every workspace Yard runs here now (pid ${holder}): in direct mode they run as its own processes`] : [];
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
	// Local control: this machine's owner only (docs/runner.md → Trust model). Not a service setting: no restart.
	if (key === "control") {
		const result = await setControlLevel(config.dataDir, value ?? "");
		if (!result.ok) {
			fail(result.error);
			return 1;
		}
		say(`control: ${result.level}, ${CONTROL_LEVEL_TEXT[result.level]}.${result.live ? "" : " Saved; it applies when Yard starts."}`);
		return 0;
	}
	// Desktop runners' automatic updates. Read at every update check: no restart.
	if (key === "auto-update") {
		if (value !== "on" && value !== "off") {
			fail(`usage: yard runner config set auto-update on|off${d}`);
			return 1;
		}
		if (loadPersistedConfig(config.dataDir)?.desktop !== true) {
			fail(`auto-update is the desktop app's setting; other computers use RUNNER_AUTO_UPDATE=1 (docs/runner.md)${d}`);
			return 1;
		}
		setAutoUpdate(config.dataDir, value === "on");
		say(value === "on" ? "auto-update: on. Signed updates install when no agent is working." : "auto-update: off. A new version is only offered; install it from the desktop app's Help & logs, or with yard update.");
		return 0;
	}
	if (!isConfigKey(key)) {
		fail(`unknown setting "${key ?? ""}". Settings: ${CONFIG_KEYS.join(", ")}, control, auto-update`);
		fail(usage);
		return 1;
	}
	const envWins = key === "data-dir" ? null : envWinsNotice(key, process.env, "this shell, or the compose file or unit that starts Yard");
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
			return { ok: false, refused: true, reason: `that token is computer ${result.runnerId}'s, and ${config.dataDir} belongs to computer ${owner.runnerId}. Set up a second computer instead: yard runner up --token <token>` };
		return result;
	};
	const save = (patch: Parameters<typeof updatePersistedConfig>[1]) => updatePersistedConfig(config.dataDir, patch);

	if (key === "token" || key === "api") {
		const token = key === "token" ? (value ?? (hasTerminal() ? askSecret("New computer token: ") : null)) : config.token;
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
			fail(`not saved: ${result.refused ? result.reason : `${result.reason}, so the ${key} could not be checked`}. This computer keeps its current settings.`);
			return 1;
		}
		say(`${key === "token" ? "token" : `api ${apiUrl}`} checked and saved (computer ${result.runnerId}).`);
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
			say(`this computer already runs in ${mode} mode.`);
			return 0;
		}
		const busy = await runningWorkspaces(config);
		if (busy.length) {
			fail(`workspaces are running on this computer: ${busy.join(", ")}.`);
			fail(`Stop them first (in Yard, or: yard runner service stop${d}). Their data stays where it is.`);
			return 1;
		}
		const next = loadConfig({ ...process.env, RUNNER_MODE: mode });
		if (mode === "direct") {
			say(DIRECT_WARNING(next.posixMode === "host"));
			if (!has("yes")) {
				const answer = ask(prompt('Type "direct" to run without containers', "Enter changes nothing"));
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

	if (key === "debug") {
		const wanted = value?.toLowerCase();
		if (wanted !== "git" && wanted !== "off") {
			fail(`usage: yard runner config set debug git|off${d}`);
			return 1;
		}
		save({ debug: wanted === "off" ? undefined : wanted });
		say(wanted === "off" ? "debug output off." : "debug output on for git: every git command is logged with its timing, and git's own trace.");
		return apply();
	}

	// What remote runs are matched against (`runnerMeets`): the owner confirms hardware detection missed, or hides it.
	if (key === "gpu" || key === "display") {
		const wanted = key === "gpu" ? (value ? parseGpu(value) : null) : value && ["auto", "on", "off"].includes(value.toLowerCase()) ? value.toLowerCase() : null;
		if (!wanted) {
			fail(`usage: yard runner config set ${key === "gpu" ? 'gpu auto|off|"<GPU name>"' : "display auto|on|off"}${d}`);
			return 1;
		}
		if (key === "gpu" && wanted !== "auto" && wanted !== "off" && config.driver !== "process") {
			fail(`a GPU named by hand counts only in direct mode: Docker boxes reach a GPU through Docker's nvidia runtime (docs/runner.md, GPU and desktop machines).`);
			return 1;
		}
		save(key === "gpu" ? { gpu: wanted === "auto" ? undefined : wanted } : { display: wanted === "auto" ? undefined : (wanted as "on" | "off") });
		const found = await detectCapabilities({ ...config, declared: DECLARED_AUTO });
		const detected = key === "gpu" ? (found.gpu.length ? found.gpu.join(", ") : "none") : found.display ? "a desktop session" : "no desktop session";
		say(wanted === "auto" ? `${key}: detected again (now: ${detected}).` : `${key}: ${wanted}, set by hand (detected: ${detected}). Yard shows it as set by hand; remote runs that need it are offered this computer.`);
		if (key === "display" && wanted === "on" && config.mode === "direct" && process.platform === "win32") say("Windows: programs open their windows only while Yard runs in your signed-in session (its logon task), not as a service.");
		return apply();
	}

	if (key === "home-root") {
		if (!value) {
			fail(`usage: yard runner config set home-root <folder>${d}`);
			return 1;
		}
		const problem = homeRootProblem(value);
		if (problem) {
			fail(problem);
			return 1;
		}
		const target = resolve(value);
		if (target === config.homeRoot) {
			say(`workspaces are already kept in ${target}.`);
			return 0;
		}
		const busy = await runningWorkspaces(config);
		if (busy.length) {
			fail(`workspaces are running on this computer: ${busy.join(", ")}. Stop them first (in Yard, or: yard runner service stop${d}).`);
			return 1;
		}
		save({ homeRoot: target });
		say(`new workspaces go to ${target}. Workspaces already in ${config.homeRoot} are not moved: move their folders there yourself while Yard is stopped.`);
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
		say(`Yard already uses ${target}.`);
		return 0;
	}
	if (!serviceManager(t)) {
		fail(`there is no background service on ${process.platform}: start Yard with --data-dir ${target} instead.`);
		return 1;
	}
	if (!isYardDataDir(target) || !loadPersistedConfig(target)?.token) {
		say(`${target} has no computer set up yet: a service there would start as a new computer that is not enrolled. ${config.dataDir} is left as it is (nothing is moved).`);
		say(`Set one up there with: yard runner up --data-dir ${target}`);
		if (installed) say(`and remove this one's service afterwards if it should stop: yard runner service uninstall${d}`);
		return 1;
	}
	say(`Pointing the service at ${target}. ${config.dataDir} is left as it is: no data is moved.`);
	if (!has("yes") && hasTerminal() && !yes(ask(yesNoPrompt("Go ahead?")))) {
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
const RUNNER_COMMANDS = new Set(["up", "connect", "setup", "enroll", "start", "service", "doctor", "status", "direct", "hosting", "adopt-data-dir"]);

/**
 * `yard runner isolate on|more|off|status`, `allow <folder> --workspace <id> [--write]`, `deny <folder> --workspace <id>`:
 * direct mode on Windows, each workspace runs as a hidden account of its own, without access to your files or other
 * workspaces' (`windows/account.ts`). `on`, `more` and `off` ask Windows for administrator rights once (UAC) and restart
 * the background service; `allow` and `deny` change which folders outside it one workspace may use, at once.
 */
async function isolateCommand(): Promise<number> {
	const config = loadConfig();
	const d = dataDirFlag(config.dataDir);
	const sub = process.argv[3] ?? "status";
	const file = accountFile(config.dataDir);
	const saved = loadSavedAccounts(config.dataDir);
	const names = saved?.accounts.map((a) => a.name) ?? [];
	const shared = loadSharedFolders(config.dataDir);
	const assignments = loadAssignments(config.dataDir);
	if (sub === "status") {
		const status = { on: !!saved, accounts: names.length, assigned: assignments, mode: config.mode, shared };
		if (has("json")) console.log(JSON.stringify(status));
		else {
			say(saved ? `Each workspace runs as a hidden account of its own (${names.length} made, ${Object.keys(assignments).length} in use), without access to your files.` : "Workspaces run as you: they can read and change your files.");
			for (const f of shared) say(`  ${f.workspace ?? "every workspace"}: ${f.write ? "read and write" : "read only"} ${f.path}`);
		}
		return 0;
	}
	if (process.platform !== "win32") {
		fail("separate workspace accounts are for direct mode on Windows; elsewhere workspaces run in containers, or as their own Unix users");
		return 1;
	}
	const restart = async () => {
		const t = currentTarget();
		const inst = findInstance(config.dataDir, t);
		if (existsSync(serviceFile(t, inst)) && (await serviceState(hostExec, t, inst)).running) return serviceControlCommand(config, "restart");
		say("It applies when Yard next starts.");
		return 0;
	};
	if (sub === "on" || sub === "more") {
		if (config.mode !== "direct") {
			fail(`this computer runs workspaces in containers already; workspace accounts are for direct mode. Switch with: yard runner config set mode direct${d}`);
			return 1;
		}
		if (sub === "on" && saved) {
			say(`Workspaces run as their own accounts already (${names.length}). More with: yard runner isolate more${d}`);
			return 0;
		}
		const add = Math.max(1, Math.min(32, Number.parseInt(arg("accounts") ?? String(POOL_SIZE), 10) || POOL_SIZE));
		const all = [...names, ...accountNames(config.dataDir, add, names.length)];
		say(`Windows asks for administrator rights once, to make ${sub === "on" ? `${add} workspace accounts` : `${add} more workspace accounts`}.`);
		const r = Bun.spawnSync(elevatedArgv(setupScript(all, file)), { stdout: "inherit", stderr: "inherit", stdin: "ignore" });
		if (r.exitCode !== 0 || (loadSavedAccounts(config.dataDir)?.accounts.length ?? 0) !== all.length) {
			fail(r.exitCode === 1223 ? "not set up: the administrator prompt was declined." : `not set up: the setup ended with code ${r.exitCode}.`);
			return 1;
		}
		say(`Each workspace now runs as a hidden account of its own (${all.length}), without access to your files or other workspaces'.`);
		return restart();
	}
	if (sub === "off") {
		if (!saved) {
			say("Workspaces run as you already.");
			return 0;
		}
		say("Windows asks for administrator rights once, to remove the workspace accounts.");
		const r = Bun.spawnSync(elevatedArgv(removeScript(names, file)), { stdout: "inherit", stderr: "inherit", stdin: "ignore" });
		if (existsSync(file)) {
			fail(r.exitCode === 1223 ? "not changed: the administrator prompt was declined." : `not changed: the removal ended with code ${r.exitCode}.`);
			return 1;
		}
		rmSync(join(config.dataDir, ASSIGN_FILE), { force: true });
		say("Workspaces run as you again: they can read and change your files.");
		return restart();
	}
	if (sub === "allow" || sub === "deny") {
		const folder = process.argv[4];
		const workspace = arg("workspace");
		if (!folder || folder.startsWith("--") || !workspace) {
			fail(`usage: yard runner isolate ${sub} <folder> --workspace <id>${sub === "allow" ? " [--write]" : ""}${d}`);
			return 1;
		}
		const target = { path: resolve(folder), write: has("write"), workspace };
		if (sub === "allow" && !existsSync(target.path)) {
			fail(`${target.path} does not exist`);
			return 1;
		}
		const next = updateSharedFolders(shared, target, sub === "deny");
		writeFileAtomic(join(config.dataDir, SHARED_FILE), `${JSON.stringify(next, null, 2)}\n`, 0o600);
		// At once, for a workspace already running: its account's access to that folder, given or taken back.
		const account = assignments[workspace] ?? (saved && sub === "allow" ? assignAccount(assignments, names, workspace, null)?.name : undefined);
		if (account) {
			if (!assignments[workspace]) writeFileAtomic(join(config.dataDir, ASSIGN_FILE), `${JSON.stringify({ ...assignments, [workspace]: account }, null, 2)}\n`, 0o600);
			const argv = sub === "allow" ? grantArgv(target.path, account, target.write ? "M" : "RX", statSync(target.path).isDirectory()) : revokeArgv(target.path, account);
			const r = Bun.spawnSync(argv, { stdout: "ignore", stderr: "pipe", stdin: "ignore" });
			if (r.exitCode !== 0 && sub === "allow") {
				fail(`could not give ${workspace} ${target.path}: ${r.stderr.toString().trim()}`);
				return 1;
			}
		}
		say(sub === "allow" ? `${workspace} may ${target.write ? "read and change" : "read"} ${target.path}.` : `${workspace} may no longer use ${target.path}.`);
		return 0;
	}
	fail(`usage: yard runner isolate on|more|off|status|allow <folder> --workspace <id> [--write]|deny <folder> --workspace <id>${d}`);
	return 1;
}

async function main(): Promise<number> {
	// `yard __runas`: one command as a workspace account (windows/runas.ts), started by the runner itself.
	if (process.argv[2] === "__runas") return runAsFromEnv();
	// `yard hoster …` from before hosting was part of the runner: says where it went, and runs that.
	if (process.argv[2] === "hoster") {
		const moved = hosterAlias();
		if ("code" in moved) return moved.code;
		process.argv.splice(2, process.argv.length - 2, ...moved.argv);
	}
	// `yard login` and `yard runner connect` are `yard connect`; `yard login --with-key` keeps its path for CI.
	if (process.argv[2] === "login" && !has("with-key")) process.argv[2] = "connect";
	const top = process.argv[2];
	// `yard status` is the overview; `yard runner status` stays the runner's JSON.
	const overview = top === "status";
	// Working with an instance from a terminal: src/cli/.
	if (top === "login" && has("with-key")) return loginCommand();
	if (top === "logout") return logoutCommand();
	if (top === "whoami") return whoamiCommand();
	if (top === "desktop") return desktopCommand();
	if (top === "server") return serverCommand(selfArgv);
	if (top === "org") return orgCommand();
	if (top === "workspace" || top === "ws") return workspaceCommand();
	if (top === "entity" || top === "entities") return entityCommand();
	if (top === "mod" || top === "mods") return modCommand();
	if (top === "feature" || top === "features") return featureCommand();
	if (top === "computer" || top === "computers") return computerCommand();
	if (top === "agent" || top === "agents") return agentCommand();
	if (top === "context") return contextCommand();
	if (top === "search") return searchCommand();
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
		case "-v": {
			if (has("json")) {
				// For the install script: this build, and another yard that would run instead of it.
				const shadow = await shadowedBy();
				say(JSON.stringify({ version: RUNNER_VERSION, path: compiled ? process.execPath : null, shadowedBy: shadow, warning: shadow ? shadowWarning(shadow.path, shadow.version) : null }));
				return 0;
			}
			say(RUNNER_VERSION);
			sayPathNotice();
			return 0;
		}
		case "doctor": {
			const config = loadConfig();
			// `--fix`: the tools check of the setup, with its offers to install what is missing, on a runner set up already.
			if (has("fix")) {
				if (config.mode !== "direct") {
					say("Docker mode: the box image brings git, git-lfs and the agent CLIs. Rebuild it with: yard runner up --rebuild");
					return 0;
				}
				const ok = await toolsStep(`restart Yard so it uses them: yard runner service restart${dataDirFlag(config.dataDir)}`);
				return ok ? 0 : 1;
			}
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
						hosting: { listen: config.hosting.listen, clash: hostingClash(config), doctor: "yard runner hosting doctor" },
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
			if (overview) return overviewCommand(config);
			const { status, available } = await runnerStatus(config);
			say(JSON.stringify(status, null, 2));
			if (available) say(updateNotice(available, checkoutRoot));
			return 0;
		}
		case "adopt-data-dir": {
			const config = loadConfig();
			const org = arg("org");
			if (org) {
				// An org added with `add-org`: its own directory. The running service opens its session again by itself.
				if (!listOrgs(config.dataDir).some((o) => o.id === org)) {
					fail(`org ${org} is not added to this computer (yard runner status lists the orgs)`);
					return 1;
				}
				const dir = orgNamespace(config.dataDir, org).dir;
				const held = readOwner(dir);
				if (!held?.runnerId) {
					say(`${dir} is not claimed by any computer yet; org ${org}'s next connection claims it.`);
					return 0;
				}
				if (!has("yes")) {
					say(`${dir} belongs to computer ${held.runnerId} (claimed ${held.claimedAt ?? "earlier"} on ${held.host || "another host"}).`);
					say(`Org ${org}'s computer would take over every workspace in it. Only do this when ${held.runnerId} is gone for good.`);
					say("Run again with --yes to go ahead.");
					return 1;
				}
				releaseOwner(dir);
				const running = otherInstance(config.dataDir);
				say(`Released ${dir}: org ${org}'s computer claims it ${running !== null ? `when the running service (pid ${running}) opens its session again, within a few seconds` : "when Yard starts"}.`);
				return 0;
			}
			const owner = readOwner(config.dataDir);
			if (!owner?.runnerId) {
				say(`${config.dataDir} is not claimed by any computer yet; the next one to connect claims it.`);
				return 0;
			}
			const holder = runningInstance(config.dataDir);
			if (holder !== null) {
				fail(`Yard is running from ${config.dataDir} (pid ${holder}); stop it first.`);
				return 1;
			}
			if (!has("yes")) {
				say(`${config.dataDir} belongs to computer ${owner.runnerId} (claimed ${owner.claimedAt ?? "earlier"} on ${owner.host || "another host"}).`);
				say("The next computer to connect from it would take over every workspace in it. Only do this when that computer is gone for good.");
				say("Run again with --yes to go ahead.");
				return 1;
			}
			releaseOwner(config.dataDir);
			say(`Released ${config.dataDir}: the next computer to connect claims it.`);
			return 0;
		}
		case "org-layout": {
			const config = loadConfig();
			if (process.argv[3] !== "rollback") {
				fail("usage: yard runner org-layout rollback   (restores the state taken before the per-org layout; stop Yard first, then start the previous version)");
				return 1;
			}
			const running = otherInstance(config.dataDir);
			if (running !== null) {
				fail(`Yard is running on this data directory (pid ${running}). Stop it first.`);
				return 1;
			}
			try {
				rollbackOrgLayout(config.dataDir);
				say(`Restored the single-org layout in ${config.dataDir} from backup-pre-orgs. Start the previous version of Yard now.`);
				return 0;
			} catch (error) {
				fail(error instanceof Error ? error.message : String(error));
				return 1;
			}
		}
		case "add-org":
		case "remove-org": {
			const config = loadConfig();
			const [id, token] = process.argv.slice(3).filter((a, i, all) => !a.startsWith("-") && !["--api", "--data-dir"].includes(all[i - 1] ?? ""));
			try {
				if (command === "remove-org") {
					if (!id) throw new Error("usage: yard runner remove-org <org-id>");
					removeOrg(config.dataDir, id);
					forgetConnection(config.dataDir, id);
					const running = otherInstance(config.dataDir);
					say(`Org ${id} removed from this computer${running !== null ? `; the running service (pid ${running}) closes its session within a few seconds` : ""}. Its data stays under ${config.dataDir}/orgs/${id}.`);
				} else {
					const t = token ?? process.env.RUNNER_ORG_TOKEN;
					if (!id || !t) throw new Error("usage: yard runner add-org <org-id> <token> [--replace]   (or RUNNER_ORG_TOKEN)");
					const api = serverFor(config.apiUrl);
					say(await addOrgCommand(config.dataDir, api, id, t, has("replace")));
				}
				return 0;
			} catch (error) {
				fail(error instanceof Error ? error.message : String(error));
				return 1;
			}
		}
		case "update-guard":
			return updateGuardCommand();
		case "check":
			startJson();
			return jsonDone(await checkCommand());
		case "install":
			startJson();
			return jsonDone(await installCommand());
		case "setup":
			startJson();
			return jsonDone((await setup(loadConfig(), has("rebuild"))) ? 0 : 1);
		case "direct":
			return directCommand(loadConfig());
		case "hosting":
			return hostingCommand(loadConfig());
		case "enroll": {
			const given = arg("token");
			const token = given ? currentToken(loadConfig().dataDir, given) : undefined;
			const apiUrl = serverFor(loadPersistedConfig(loadConfig().dataDir)?.apiUrl);
			if (!token) {
				fail("usage: yard runner enroll --token <token> [--api <url>]");
				return 1;
			}
			const current = loadConfig();
			const running = otherInstance(current.dataDir);
			if (running !== null) {
				// Its handshake would be refused while the running one holds the link on this token, and a new token would not reach it.
				if (token === current.token && apiUrl === current.apiUrl) say(`already enrolled with this token, and running (pid ${running}).`);
				else fail(`Yard is running on this data directory (pid ${running}). Stop it first, or move the service to the new token with: yard runner up --token <token> [--api <url>] --service`);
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
			startJson();
			return jsonDone(await up());
		case "connect":
			startJson();
			return jsonDone(await connectCommand());
		case "list":
			return listCommand();
		case "config":
			return configCommand();
		case "isolate":
			return isolateCommand();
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
