/**
 * What `yard runner up` does when Docker is missing: the decisions only, so they can be tested. On Linux it offers to
 * install Docker Engine with Docker's own script (get.docker.com) when it runs as root; otherwise it says what to run.
 * Docker Desktop (macOS, Windows) is never installed for the person: it cannot be done unattended in a sensible way.
 */

/** What `docker version` said. */
export type DockerProblem =
	/** The CLI talks to a running daemon. */
	| "ok"
	/** No `docker` on PATH. */
	| "cli-missing"
	/** The CLI is there; no daemon answers. */
	| "daemon-down"
	/** The daemon runs, but this account may not use its socket. */
	| "no-permission";

export function dockerProblem(res: { code: number; stdout: string; stderr: string }): DockerProblem {
	if (res.code === 0 && res.stdout.trim()) return "ok";
	const err = res.stderr;
	if (/Executable not found|ENOENT|command not found|not found in \$PATH/i.test(err)) return "cli-missing";
	if (/permission denied/i.test(err) && /docker\.sock|docker daemon socket/i.test(err)) return "no-permission";
	return "daemon-down";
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
}

export const DOCKER_INSTALL_SCRIPT = "curl -fsSL https://get.docker.com | sh";
export const ENABLE_DOCKER = ["systemctl", "enable", "--now", "docker"];

export type DockerPlan =
	/** Ask `question` ([Y/n]); on yes run `commands` in order, then check again. */
	| { action: "ask"; question: string; commands: string[][]; what: string }
	/** Run `commands` without asking (`--install-docker`). */
	| { action: "run"; commands: string[][]; what: string }
	/** Nothing is run here: fail with these lines. */
	| { action: "fail"; lines: string[] };

const DIRECT_HINT = "  (A machine that cannot run Docker can host workspaces without containers: yard runner up --mode direct. Read what that gives up first.)";
const GENERIC = ["Docker is not available. Install Docker Desktop (macOS, Windows) or Docker Engine (Linux) and make sure it is running:", "  https://docs.docker.com/get-docker/"];

/** What to do about a Docker that is missing or not running. */
export function dockerPlan(s: DockerSituation): DockerPlan {
	if (s.platform !== "linux") {
		const lines = s.problem === "daemon-down" ? ["Docker is installed but not running. Start Docker Desktop and wait until it says it is running, then run this again.", "  https://docs.docker.com/get-docker/"] : [...GENERIC];
		return { action: "fail", lines: [...lines, DIRECT_HINT] };
	}
	if (s.problem === "no-permission")
		return {
			action: "fail",
			lines: ["Docker is running, but this account may not use it. Add it to the docker group, then log out and in again:", "  sudo usermod -aG docker $USER", DIRECT_HINT],
		};
	if (!s.root) {
		const lines =
			s.problem === "cli-missing"
				? ["Docker is not installed. Install Docker Engine, let this account use it, then log out and in again:", "  curl -fsSL https://get.docker.com | sudo sh", "  sudo usermod -aG docker $USER"]
				: ["Docker is installed but its daemon is not running. Start it with:", "  sudo systemctl enable --now docker"];
		return { action: "fail", lines: [...lines, DIRECT_HINT] };
	}
	const install = s.problem === "cli-missing";
	const commands = install ? [["sh", "-c", DOCKER_INSTALL_SCRIPT], ENABLE_DOCKER] : [ENABLE_DOCKER];
	const what = install ? "install Docker Engine" : "start Docker";
	const manual = install ? [`  ${DOCKER_INSTALL_SCRIPT}`, `  ${ENABLE_DOCKER.join(" ")}`] : [`  ${ENABLE_DOCKER.join(" ")}`];
	const headline = install ? "Docker is not installed." : "Docker is installed but its daemon is not running.";
	if (s.flag === "never") return { action: "fail", lines: [`${headline} Run:`, ...manual, DIRECT_HINT] };
	if (s.flag === "install") return { action: "run", commands, what };
	if (!s.tty)
		return {
			action: "fail",
			lines: [
				...(install ? GENERIC : [`${headline} Start it with:`, ...manual]),
				`  (No terminal to ask on. Pass --install-docker to ${install ? "install Docker Engine" : "start it"} without asking.)`,
				DIRECT_HINT,
			],
		};
	const question = install ? "Docker is not installed. Install Docker Engine now with Docker's install script (get.docker.com)? [Y/n] " : "Docker is installed but not running. Start it now (systemctl enable --now docker)? [Y/n] ";
	return { action: "ask", question, commands, what };
}

/** `[Y/n]`: Enter is yes. */
export const yes = (answer: string | null) => answer !== null && (answer === "" || /^y(es)?$/i.test(answer));
