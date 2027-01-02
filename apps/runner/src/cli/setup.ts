/** `yard runner setup` and the setup steps of `yard runner up`: mode, Docker, the box image, direct mode's tools. */
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { dockerErrorCode, windowsToolErrorCode } from "@yard/shared";
import { materializeBoxContext } from "../box/context.ts";
import { DOCKER_SIDECAR_IMAGE } from "../box/docker-sidecar.ts";
import { ensureBoxImage, ensureDockerSidecarImage, looksRemote } from "../box/image.ts";
import { detectCapabilities, detectTools } from "../capabilities.ts";
import { compiled } from "../compiled.ts";
import { directToolsDir, isRoot, loadConfig, type RunnerConfig } from "../config.ts";
import { type DockerGroup, dockerGroup, dockerPlan, dockerProblem, yes } from "../docker-install.ts";
import { hostCwd, hostExec, resolveProgram, unrunnableOnPath } from "../exec.ts";
import { log } from "../log.ts";
import { loadPersistedConfig, RunnerMode, updatePersistedConfig } from "../persist.ts";
import { detailLine, emitSetup, imageProgress, prompt, stepLine, yesNoPrompt } from "../setup-steps.ts";
import { missingToolsAction, toolChecks, toolLines } from "../setup-tools.ts";
import { addToProcessPath, hostToolProbe, resolveToolPath } from "../tool-path.ts";
import { writeToolLaunchers } from "../windows/launchers.ts";
import { ensureWindowsTools } from "../windows/resolve.ts";
import { actionBlock, defaultWindowsHomeRoot, homeRootProblem, missingToolsBlock, windowsDirectWarning } from "../windows/setup.ts";
import { accountName, ask, cliState, enterable, fail, failStep, hasTerminal, say, streamCommand, verbose } from "./runner-shared.ts";
import { arg, has } from "./util.ts";

export const DIRECT_WARNING = (posixUsers: boolean) => (process.platform === "win32" ? windowsDirectWarning(accountName()) : POSIX_DIRECT_WARNING(posixUsers));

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
export async function chooseMode(config: RunnerConfig): Promise<boolean> {
	// Set from the environment (a container, a test): nothing to ask or save.
	if (process.env.RUNNER_MODE || process.env.RUNNER_DRIVER) return true;
	const saved = loadPersistedConfig(config.dataDir)?.mode;
	const flagged = arg("mode") ?? (has("direct") ? "direct" : undefined);
	let mode: RunnerMode | undefined;
	if (flagged) {
		const parsed = RunnerMode.safeParse(flagged);
		if (!parsed.success) {
			failStep("Mode", `unknown mode "${flagged}"`, [], `${cliState.upCommand} --mode docker   (or --mode direct)`);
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
				failStep("Mode", "direct mode needs confirmation", ["There is no terminal to ask on."], `${cliState.upCommand} --mode direct --yes`);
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
		failStep("Box image", `direct mode needs these on this machine: ${missing.join(", ")}`, [], `install ${missing.join(", ")}, then run "${cliState.upCommand}"`, windowsToolErrorCode(missing[0]!));
		return false;
	}
	const dir = await materializeBoxContext(directToolsDir(config.dataDir));
	// Workspace users run these helpers, so they must be able to reach them; git runs the credential helper directly.
	chmodSync(dir, 0o755);
	for (const script of ["askpass.sh", "yard-display.sh", "yard-pty.py"]) chmodSync(join(dir, script), 0o755);
	writeToolLaunchers(dir, { platform: process.platform, runner: compiled ? process.execPath : null });
	say(stepLine("Docker", "skipped", "not needed in direct mode"));
	say(stepLine("Box image", "done", "none in direct mode: git, python3, bash and tar found"));
	return toolsStep(cliState.upCommand);
}

/** How Windows tools are looked for on this PC: `where`, `py -3 -c …` and file checks. */
export function hostWindowsProbe() {
	const run = async (argv: string[]) => {
		const res = await hostExec(argv, { timeoutMs: 15_000 });
		return { code: res.code, stdout: res.stdout };
	};
	return { env: process.env, exists: existsSync, run };
}

/**
 * What a direct-mode runner on Windows needs on disk before it starts, with nothing asked of a person: the
 * tools found and saved in its `config.json`, pywinpty for terminals, the helpers and their launchers. The demo and the browser tests use it.
 * @public `apps/web/scripts/stack.ts` imports it by path.
 */
export async function prepareDirectWindows(config: RunnerConfig): Promise<void> {
	const found = await ensureWindowsTools(config, { probe: hostWindowsProbe(), save: updatePersistedConfig });
	if (!found.tools) throw new Error(`this PC needs: ${found.missing.map((m) => m.tool).join(", ")}`);
	await ensurePywinpty(config, found.tools.python);
	const dir = await materializeBoxContext(directToolsDir(config.dataDir));
	writeToolLaunchers(dir, { platform: "win32", runner: compiled ? process.execPath : null, sh: found.tools.sh });
}

/**
 * Windows: Git for Windows brings bash, sh and the Unix tools; Python 3 and tar are looked for where they are
 * installed, not on Path (Git only puts git.exe there, and `python3` is usually the Microsoft Store stub).
 */
async function setupDirectWindows(config: RunnerConfig): Promise<boolean> {
	const { run } = hostWindowsProbe();
	const where = async (tool: string) => (await run(["where", tool])).code === 0;
	// Found again on every `up`: tools saved by an earlier setup may have moved.
	const found = await ensureWindowsTools({ ...config, windowsTools: null }, { probe: hostWindowsProbe(), save: updatePersistedConfig });
	const git = await where("git");
	if (!found.tools || !git) {
		const missing = [...found.missing];
		if (!git && !missing.some((m) => m.tool === "Git for Windows")) missing.unshift({ tool: "Git for Windows", why: "git itself (git.exe is not on Path)", install: ["Install it again with the default options, so git.exe is on Path:", "  winget install --id Git.Git -e"] });
		failStep("Box image", `direct mode on Windows needs: ${missing.map((m) => m.tool).join(", ")}`, [], `install ${missing.map((m) => m.tool).join(" and ")} (see above), then run "${cliState.upCommand}" in a new PowerShell window`, windowsToolErrorCode(missing[0]!.tool));
		fail(missingToolsBlock(missing, cliState.upCommand));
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
	return toolsStep(cliState.upCommand);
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
export async function toolsStep(then: string, options: { offer?: boolean } = {}): Promise<boolean> {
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
export function chooseHomeRoot(config: RunnerConfig, tty: boolean): boolean {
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
		failStep("Mode", problem, [], `${cliState.upCommand} --home-root <folder>`, "YRD-DATADIR-001");
		return false;
	}
	const target = resolve(dir);
	if (target !== saved) updatePersistedConfig(config.dataDir, { homeRoot: target });
	if (process.env.RUNNER_HOME_ROOT && resolve(process.env.RUNNER_HOME_ROOT) !== target) fail(`! RUNNER_HOME_ROOT=${process.env.RUNNER_HOME_ROOT} is set in this shell and wins over --home-root.`);
	return true;
}

const dockerVersion = () => hostExec(["docker", "version", "--format", "{{.Server.Version}}"], { timeoutMs: 15_000 });

/** The `docker` group of /etc/group for this account, against the groups this process has. Null off Linux or without one. */
export function accountDockerGroup(): DockerGroup | null {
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

/** Out of a working directory this account cannot enter (`su <user>` from `/root`), into the home directory. */
export function leaveUnenterableCwd(): void {
	let cwd: string | null = null;
	try {
		cwd = process.cwd();
	} catch {
		// Removed under us.
	}
	if (cwd && enterable(cwd)) return;
	cliState.startCwd = cwd ?? "(removed)";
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
	const upCommand = cliState.upCommand;
	let res = await dockerVersion();
	let problem = dockerProblem(res, accountDockerGroup());
	let did: string | null = null;
	if (problem !== "ok") {
		const flag = has("install-docker") ? "install" : has("no-install-docker") ? "never" : undefined;
		const error = res.stderr.trim().split("\n")[0] || undefined;
		const cwd = cliState.startCwd ?? hostCwd();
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
export async function setup(config: RunnerConfig, force: boolean): Promise<boolean> {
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
		failStep("Box image", err instanceof Error ? err.message : String(err), [], `fix that, then run "${cliState.upCommand}" (yard runner setup --rebuild builds the image again)`);
		return false;
	}
}

/**
 * After an update the executable carries a newer box context than the image on this machine was built from (a tool
 * agents are told to use may be missing from it). Builds it again in the background; boxes started afterwards use it.
 * A registry image is left as published, and a GPU image is rebuilt only by `yard runner setup --rebuild`.
 */
export async function refreshBoxImage(config: RunnerConfig): Promise<void> {
	if (looksRemote(config.boxImage) || config.boxImage.endsWith(":gpu")) return;
	try {
		const result = await ensureBoxImage({ image: config.boxImage, contextDir: join(config.dataDir, "box"), exec: hostExec, onLine: (line) => log.info("box_image", { line }) });
		if (result === "built") log.info("box_image_rebuilt", { image: config.boxImage, note: "boxes started from now on use the new image" });
	} catch (err) {
		log.warn("box_image_rebuild_failed", { image: config.boxImage, error: err instanceof Error ? err.message : String(err) });
	}
}
