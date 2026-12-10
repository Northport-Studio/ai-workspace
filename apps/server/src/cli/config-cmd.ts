/** `yard server config show | set <key> <value>`: this computer's settings. */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { detectCapabilities } from "../capabilities.ts";
import { isYardDataDir, loadConfig, type RunnerConfig, validateDataDir } from "../config.ts";
import { CONFIG_KEYS, configView, envWinsNotice, formatConfigView, isConfigKey, setToken, type TokenCheck } from "../config-command.ts";
import { CONTROL_LEVEL_TEXT, setControlLevel } from "../control/command.ts";
import { readOwner } from "../data-dir-owner.ts";
import { DECLARED_AUTO, parseGpu } from "../declared.ts";
import { setAutoUpdate } from "../desktop-update.ts";
import { yes } from "../docker-install.ts";
import { hostExec } from "../exec.ts";
import { readRuntimeStatus, runningInstance } from "../instance-lock.ts";
import { loadPersistedConfig, RunnerMode, updatePersistedConfig } from "../persist.ts";
import { currentTarget, findInstance, serviceFile, serviceManager, serviceName, serviceState, uninstallService } from "../service.ts";
import { prompt, yesNoPrompt } from "../setup-steps.ts";
import { homeRootProblem } from "../windows/setup.ts";
import { apiUrlProblem, checkToken } from "./enroll.ts";
import { ask, askSecret, cliState, dataDirFlag, fail, hasTerminal, say } from "./runner-shared.ts";
import { service } from "./service-cmd.ts";
import { DIRECT_WARNING, setup } from "./setup.ts";
import { DEFAULT_API_URL, has } from "./util.ts";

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

/** `yard server config show | set <key> <value>`. */
export async function configCommand(): Promise<number> {
	const sub = process.argv[3];
	const config = loadConfig();
	const t = currentTarget();
	const inst = findInstance(config.dataDir, t);
	const d = dataDirFlag(config.dataDir);
	const installed = !!serviceManager(t) && existsSync(serviceFile(t, inst));
	const usage = `usage: yard server config show [--json] | yard server config set ${CONFIG_KEYS.join("|")} <value> [--no-restart]${d}`;
	if (!sub || sub === "show") {
		const state = installed ? await serviceState(hostExec, t, inst) : null;
		const view = configView({
			dataDir: config.dataDir,
			dataDirSource: cliState.dataDirGiven ? "flag" : process.env.RUNNER_DATA_DIR ? "environment" : "default",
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
			fail(`usage: yard server config set auto-update on|off${d}`);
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
			say("saved. It applies at the next yard server start.");
			return 0;
		}
		if (has("no-restart")) {
			say(`saved. It applies when the service restarts: yard server service restart${d}`);
			return 0;
		}
		return service(loadConfig());
	};
	/** The handshake, and the data directory's owner must be the token's runner. */
	const check = async (apiUrl: string, token: string): Promise<TokenCheck> => {
		const result = await checkToken(config, apiUrl, token);
		const owner = readOwner(config.dataDir);
		if (result.ok && owner?.runnerId && owner.runnerId !== result.runnerId)
			return { ok: false, refused: true, reason: `that token is computer ${result.runnerId}'s, and ${config.dataDir} belongs to computer ${owner.runnerId}. Set up a second computer instead: yard server up --token <token>` };
		return result;
	};
	const save = (patch: Parameters<typeof updatePersistedConfig>[1]) => updatePersistedConfig(config.dataDir, patch);

	if (key === "token" || key === "api") {
		const token = key === "token" ? (value ?? (hasTerminal() ? askSecret("New computer token: ") : null)) : config.token;
		if (!token) {
			fail(key === "token" ? `usage: yard server config set token <token>${d}` : `not enrolled yet: yard server up --token <token>${d}`);
			return 1;
		}
		const apiUrl = key === "api" ? (value ?? "").replace(/\/$/, "") : (config.apiUrl ?? DEFAULT_API_URL);
		const problem = apiUrlProblem(apiUrl);
		if (problem) {
			fail(key === "api" && !value ? `usage: yard server config set api <url>${d}` : problem);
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
			fail(`usage: yard server config set mode docker|direct${d}`);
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
			fail(`Stop them first (in Yard, or: yard server service stop${d}). Their data stays where it is.`);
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
			fail(`usage: yard server config set debug git|off${d}`);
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
			fail(`usage: yard server config set ${key === "gpu" ? 'gpu auto|off|"<GPU name>"' : "display auto|on|off"}${d}`);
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
			fail(`usage: yard server config set home-root <folder>${d}`);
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
			fail(`workspaces are running on this computer: ${busy.join(", ")}. Stop them first (in Yard, or: yard server service stop${d}).`);
			return 1;
		}
		save({ homeRoot: target });
		say(`new workspaces go to ${target}. Workspaces already in ${config.homeRoot} are not moved: move their folders there yourself while Yard is stopped.`);
		return apply();
	}

	// data-dir: points the service at another data directory. Nothing is moved.
	if (!value) {
		fail(`usage: yard server config set data-dir <path>${d}`);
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
		say(`Set one up there with: yard server up --data-dir ${target}`);
		if (installed) say(`and remove this one's service afterwards if it should stop: yard server service uninstall${d}`);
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
