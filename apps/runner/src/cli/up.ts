/** `yard connect` and `yard runner up`: connecting this machine, and the guided setup that follows. */
import { accessSync, constants, existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, join } from "node:path";
import { checkoutRoot, compiled } from "../compiled.ts";
import { loadConfig, validateDataDir } from "../config.ts";
import { readOwner, releaseOwner } from "../data-dir-owner.ts";
import { yes } from "../docker-install.ts";
import { hostExec } from "../exec.ts";
import { heldByOtherRunner, otherInstance, readRuntimeStatus, runningInstance } from "../instance-lock.ts";
import { PRIMARY_ORG } from "../orgs.ts";
import { currentToken, loadPersistedConfig, updatePersistedConfig } from "../persist.ts";
import { currentTarget, ensureUserSession, findInstance, installedServices, serviceFile, serviceManager, serviceName, serviceState } from "../service.ts";
import { commandChain, detailLine, emitSetup, headerLine, nextLine, preflight, prompt, resumeSkips, stepLine, tildePath, yesNoPrompt } from "../setup-steps.ts";
import { checkForUpdate, shadowWarning, updateNotice } from "../update.ts";
import { RUNNER_VERSION } from "../version.ts";
import { connectRunner, saveConnections } from "./connect.ts";
import { loadConfig as loadCliConfig } from "./credentials.ts";
import { checkToken, enroll } from "./enroll.ts";
import { openBrowser, type SavedKey, saveCliKey, storeText } from "./login.ts";
import { addConnectedOrgs, addOrgCommand } from "./orgs.ts";
import { accountName, ask, askSecret, cliState, dataDirFlag, fail, failStep, fromInstaller, hasTerminal, jsonMode, say } from "./runner-shared.ts";
import { service, serviceControlCommand } from "./service-cmd.ts";
import { accountDockerGroup, chooseHomeRoot, chooseMode, leaveUnenterableCwd, setup } from "./setup.ts";
import { alreadyRunning, holderKind, sharedDataDirFix, start, waitForOtherRunner, waitsForLock } from "./start.ts";
import { sayPathNotice, shadowedBy } from "./update-cmd.ts";
import { arg, DEFAULT_API_URL, has, serverArg, serverFor, serverLabel } from "./util.ts";

/**
 * `yard connect` (also `yard login` and `yard runner connect`): connects this machine with one code confirmed in the
 * browser, no token to copy. The terminal always gets an API key (kept as `yard login --with-key` keeps one); when
 * the person chose to run workspaces on it, a new machine is enrolled with the first runner it became (`up`, which
 * carries on with Docker, the image and the service as always) and serves the others as more organizations. On a
 * machine that runs already, every runner that comes back is added as an organization. `--add`: runners only, more
 * organizations for the runner here (what older desktop builds ask for). `--runner-only` (the compose file): runners
 * only, no key. `--no-start`: save what came back and leave starting the runner to its service or container.
 */
export async function connectCommand(): Promise<number> {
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
	let notAdded = 0;
	for (const { reg: r, local, updated, kept, error } of await addConnectedOrgs(config.dataDir, api, extra)) {
		const name = r.scope === "personal" ? "your own workspaces" : (r.orgName ?? r.name);
		if (error) {
			notAdded++;
			fail(`! Not added ${name}: ${error}`);
			continue;
		}
		const soon = otherInstance(config.dataDir) !== null ? "within a few seconds" : "once it starts";
		if (kept) {
			// Its workspaces and vault key stay with the computer that serves it: the new one would leave them offline.
			say(`  Kept ${name}: served here by computer ${kept}, whose token still works; it reconnects ${soon}. The computer "${r.name}" (${r.runnerId}) made for it now is not used: remove it in Yard → Computers.`);
			continue;
		}
		saveConnections(config.dataDir, [{ runnerId: r.runnerId, name: r.name, scope: r.scope, orgId: r.orgId, orgSlug: r.orgSlug, orgName: r.orgName, local, at }]);
		say(updated ? `  Updated ${name}: served here already, now with this computer's new token; its data under orgs/${local} stays. It reconnects ${soon}.` : `  Added ${name}: this computer serves it ${soon}.`);
	}
	if (!main) return notAdded ? 1 : 0;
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
	// `up` reads the API from --server next to a token: the one this connection was made with.
	process.argv.push("--server", api);
	return up(main.token);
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
	if (cliState.dataDirGiven || process.env.RUNNER_DATA_DIR) return { dir: current };
	const saved = loadPersistedConfig(current);
	const owner = readOwner(current);
	if (!holdsRunner(current)) {
		// Almost everyone keeps the default: it is asked for only when it cannot be used (--data-dir picks another).
		const problem = dataDirProblem(current);
		if (!problem) return { dir: current };
		if (!tty || has("yes")) {
			failStep("Data directory", problem, [], `${cliState.upCommand} --data-dir <path>`);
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
		failStep("Data directory", "no usable data directory given", [], `${cliState.upCommand} --data-dir <path>`);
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
		answer = ask(prompt("Choose 1, 2 or 3", "Enter for 1"));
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
export async function up(given?: string): Promise<number> {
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
	cliState.upCommand = `yard runner up${d}`;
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
		cwd: cliState.startCwd ?? process.cwd(),
		cwdEnterable: cliState.startCwd === null,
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
