/**
 * What `yard runner up` does when Docker is missing or cannot be used: the decisions only, so they can be tested. On
 * Linux it offers to install Docker Engine with Docker's own script (get.docker.com) when it runs as root; otherwise
 * it says what to run, and who runs it. Docker Desktop (macOS, Windows) is never installed for the person: it cannot be
 * done unattended in a sensible way.
 */
import { groupNotActiveLines, yesNoPrompt } from "./setup-steps.ts";

/** What `docker version` said. */
export type DockerProblem =
	/** The CLI talks to a running daemon. */
	| "ok"
	/** No `docker` on PATH. */
	| "cli-missing"
	/** The `docker` program was found but could not be started (spawn EACCES). */
	| "cannot-exec"
	/** The CLI is there; no daemon answers. */
	| "daemon-down"
	/** The daemon runs, but this account may not use its socket. */
	| "no-permission"
	/** The socket was refused; the account is listed in the docker group, but this process started before that. */
	| "group-not-active"
	/** Anything else: shown as docker said it, with no guessed fix. */
	| "unknown";

/** The `docker` group as /etc/group lists it and as this process has it. Null when there is no docker group. */
export interface DockerGroup {
	listed: boolean;
	active: boolean;
}

/** Reads the `docker` line of /etc/group for `user`, against the groups this process has (`process.getgroups()`). */
export function dockerGroup(groupFile: string, user: string, gids: number[]): DockerGroup | null {
	for (const line of groupFile.split("\n")) {
		const [name, , gid, members] = line.trim().split(":");
		if (name !== "docker") continue;
		const id = Number(gid);
		return { listed: (members ?? "").split(",").map((m) => m.trim()).includes(user), active: Number.isFinite(id) && gids.includes(id) };
	}
	return null;
}

export function dockerProblem(res: { code: number; stdout: string; stderr: string }, group: DockerGroup | null = null): DockerProblem {
	if (res.code === 0 && res.stdout.trim()) return "ok";
	const err = res.stderr;
	if (/permission denied/i.test(err) && /docker\.sock|daemon socket|docker API/i.test(err)) return group?.listed && !group.active ? "group-not-active" : "no-permission";
	if (/^ENOENT|Executable not found|command not found|not found in \$PATH/i.test(err)) return "cli-missing";
	// The program itself could not be run: a spawn error (hostExec keeps its code), never a daemon that is down.
	if (/EACCES|EPERM|ENOEXEC|posix_spawn|exec format error/i.test(err)) return "cannot-exec";
	// Docker 29 says "failed to connect to the docker API at unix:///var/run/docker.sock; check if … the daemon is running".
	if (/Cannot connect to the Docker daemon|Is the docker daemon running|docker daemon is not running|failed to connect to the docker API|the daemon is running/i.test(err)) return "daemon-down";
	// Docker Desktop on Windows that is not running: its CLI finds no named pipe (`//./pipe/dockerDesktopLinuxEngine`,
	// `//./pipe/docker_engine`): "The system cannot find the file specified."
	if (/[/\\]pipe[/\\](dockerDesktopLinuxEngine|docker_engine|dockerDesktopWindowsEngine)|%2F%2F\.%2Fpipe%2Fdocker/i.test(err)) return "daemon-down";
	return "unknown";
}

/** `--install-docker`: install without asking; `--no-install-docker`: never offer. */
export type DockerInstallFlag = "install" | "never" | undefined;

export interface DockerSituation {
	problem: Exclude<DockerProblem, "ok">;
	platform: NodeJS.Platform;
	root: boolean;
	/** A person can be asked (a terminal, also under `curl | sh`). */
	tty: boolean;
	flag: DockerInstallFlag;
	/** The account the runner runs as, by name. */
	user?: string;
	/** `sudo` works for this account (`sudo -n true`, or a member of sudo/wheel). */
	sudo?: boolean;
	/** Where `docker` was found, for `cannot-exec`. */
	dockerPath?: string | null;
	/** The working directory, and whether this account may enter it. */
	cwd?: string;
	cwdEnterable?: boolean;
	/** The first line of what docker (or the spawn) said. */
	error?: string;
	/** What runs the setup again (`yard runner up --data-dir …` for a runner outside the default data directory). */
	upCommand?: string;
}

export const DOCKER_INSTALL_SCRIPT = "curl -fsSL https://get.docker.com | sh";
export const ENABLE_DOCKER = ["systemctl", "enable", "--now", "docker"];

export type DockerPlan =
	/**
	 * Ask `question` (Enter is yes); on yes run `commands` in order, then check again: with `waitMs`, every few seconds
	 * until docker answers or that much time has passed (Docker Desktop takes a while to start its engine).
	 */
	| { action: "ask"; question: string; commands: string[][]; what: string; waitMs?: number }
	/** Run `commands` without asking (`--install-docker`). */
	| { action: "run"; commands: string[][]; what: string }
	/** Nothing is run here: fail with `headline` on the step line, `lines` under it, and `next` as the last line. */
	| { action: "fail"; headline: string; lines: string[]; next: string };

/** How long the setup waits for Docker Desktop to answer once it was started. */
export const DOCKER_DESKTOP_WAIT_MS = 120_000;

/** The command that starts Docker Desktop, where there is one. */
export function startDockerDesktop(platform: NodeJS.Platform): string[] | null {
	if (platform === "win32") return ["powershell.exe", "-NoProfile", "-Command", 'Start-Process -FilePath "$Env:ProgramFiles\\Docker\\Docker\\Docker Desktop.exe"'];
	if (platform === "darwin") return ["open", "-a", "Docker"];
	return null;
}

/** Shown once, as the last line under a failed Docker step. */
export const DIRECT_HINT = "(A machine that cannot run Docker can host workspaces without containers: yard runner up --mode direct. Read what that gives up first.)";
const GET_DOCKER = "https://docs.docker.com/get-docker/";

/** What to do about a Docker that is missing, not running, or not usable by this account. */
export function dockerPlan(s: DockerSituation): DockerPlan {
	const user = s.user || "this account";
	const UP = `"${s.upCommand ?? "yard runner up"}"`;
	const fail = (headline: string, lines: string[], next: string): DockerPlan => ({ action: "fail", headline, lines: [...lines, DIRECT_HINT], next });

	if (s.problem === "cannot-exec") {
		const where = s.dockerPath ?? "docker";
		const lines = [`${user} may not run it: check its permissions with: ls -l ${where}`];
		if (s.cwdEnterable === false && s.cwd) lines.unshift(`you are in ${s.cwd}, which ${user} cannot enter: run "cd ~", or log in with "su - ${user}"`);
		if (s.error) lines.push(`(${s.error})`);
		return fail(`could not start docker at ${where}`, lines, s.cwdEnterable === false ? `cd ~ && ${s.upCommand ?? "yard runner up"}` : `fix the permissions of ${where}, then run ${UP}`);
	}
	if (s.problem === "unknown") return fail("docker version failed", [s.error ? `docker said: ${s.error}` : "docker said nothing", "Run docker version to see the whole message."], `fix what docker says (docker version), then run ${UP}`);
	if (s.problem === "group-not-active") return fail(`${user} is in the docker group, but this shell started before that`, groupNotActiveLines(user).slice(1).map((l) => l.trim()), `log in again (su - ${user}), then run ${UP}`);

	if (s.platform !== "linux") {
		if (s.problem === "daemon-down") {
			// Installed (its CLI answered) but not running: it can be started for the person, and waited for.
			const start = startDockerDesktop(s.platform);
			if (start && s.tty && s.flag !== "never") return { action: "ask", question: "Docker Desktop is installed but not running. Start it now and wait for it? (Enter for yes, n for no): ", commands: [start], what: "start Docker Desktop", waitMs: DOCKER_DESKTOP_WAIT_MS };
			return fail("Docker Desktop is installed but not running", ["Start Docker Desktop and wait until it says it is running.", GET_DOCKER], `start Docker Desktop, then run ${UP}`);
		}
		return fail("Docker is not available", ["Install Docker Desktop (macOS, Windows) and make sure it is running:", GET_DOCKER], `install Docker Desktop, then run ${UP}`);
	}

	// Who runs the fix: this account with sudo, or root.
	const asRoot = (cmd: string) => (s.root ? cmd : s.sudo ? `sudo ${cmd}` : cmd);
	const who = s.root ? "" : s.sudo ? "With sudo:" : "As root:";
	const block = (cmds: string[]) => (who ? [who, ...cmds.map((c) => `  ${asRoot(c)}`)] : cmds.map((c) => `  ${c}`));
	const nextRun = (cmd: string, then: string) => (s.root || s.sudo ? `run "${asRoot(cmd)}", ${then}` : `run "${cmd}" as root, ${then}`);
	const usermod = `usermod -aG docker ${user}`;

	if (s.problem === "no-permission")
		return fail(`Docker is running, but ${user} may not use it`, [...block([usermod]), `Then log in again (su - ${user}, or a new SSH session) so the new group applies.`], nextRun(usermod, `log in again, then run ${UP}`));
	if (!s.root) {
		if (s.problem === "cli-missing") {
			const install = s.sudo ? "curl -fsSL https://get.docker.com | sudo sh" : DOCKER_INSTALL_SCRIPT;
			const lines = s.sudo ? ["With sudo:", `  ${install}`, `  sudo ${usermod}`] : ["As root:", `  ${install}`, `  ${usermod}`];
			return fail("Docker is not installed", [...lines, `Then log in again (su - ${user}, or a new SSH session) so the new group applies.`], s.sudo ? `install Docker with the commands above, log in again, then run ${UP}` : `install Docker as root with the commands above, log in again, then run ${UP}`);
		}
		const enable = ENABLE_DOCKER.join(" ");
		return fail("Docker is installed but its daemon is not running", block([enable]), nextRun(enable, `then ${UP}`));
	}
	const install = s.problem === "cli-missing";
	const commands = install ? [["sh", "-c", DOCKER_INSTALL_SCRIPT], ENABLE_DOCKER] : [ENABLE_DOCKER];
	const what = install ? "install Docker Engine" : "start Docker";
	const manual = install ? [`  ${DOCKER_INSTALL_SCRIPT}`, `  ${ENABLE_DOCKER.join(" ")}`] : [`  ${ENABLE_DOCKER.join(" ")}`];
	const headline = install ? "Docker is not installed" : "Docker is installed but its daemon is not running";
	const next = install ? `install Docker with the commands above, then run ${UP}` : `run "${ENABLE_DOCKER.join(" ")}", then ${UP}`;
	if (s.flag === "never") return fail(headline, manual, next);
	if (s.flag === "install") return { action: "run", commands, what };
	if (!s.tty) return fail(headline, [...manual, `(No terminal to ask on. Pass --install-docker to ${install ? "install Docker Engine" : "start it"} without asking.)`], next);
	const question = install ? yesNoPrompt("Docker is not installed. Install Docker Engine now with Docker's install script (get.docker.com)?") : yesNoPrompt("Docker is installed but not running. Start it now (systemctl enable --now docker)?");
	return { action: "ask", question, commands, what };
}

/** Enter is yes. */
export const yes = (answer: string | null) => answer !== null && (answer === "" || /^y(es)?$/i.test(answer));
