/**
 * The runner's error catalog: every failure the setup (`yard runner up`, `check`, `install`) and a running runner
 * report has a stable code, a title and plain explanation for people who are not technical, an optional fix the
 * desktop app can run with one press, and a guide page under `docs/public/troubleshooting/<slug>.md`
 * (`bun run check:docs` fails when a code has no page).
 *
 * Codes never change meaning and are never reused; a retired one stays here with `retired: true`.
 */

/** What the desktop app's "Fix it" button does (`yard runner install <dep>` or a service action). */
export type RunnerFix = "install-docker" | "start-docker" | "install-git" | "install-python" | "wsl-update" | "restart-runner" | "sign-in" | "rebuild-image" | "update" | "update-runner";

export interface RunnerErrorDef {
	title: string;
	/** One or two sentences, no jargon beyond the program's name. */
	explain: string;
	fix?: RunnerFix;
	/** The guide's path under `/docs/` (and under `docs/public/`, with `.md`). */
	slug: string;
	retired?: true;
}

export const RUNNER_ERRORS = {
	"YRD-DOCKER-001": { title: "No container engine is installed", explain: "Yard runs each workspace in a container. This computer has no container engine (such as Docker Desktop) yet.", fix: "install-docker", slug: "troubleshooting/docker-not-installed" },
	"YRD-DOCKER-002": { title: "The container engine is not running", explain: "Docker is installed but stopped, so Yard cannot start your workspaces. Your files are safe and can still be read in the browser.", fix: "start-docker", slug: "troubleshooting/docker-not-running" },
	"YRD-DOCKER-003": { title: "This account may not use Docker", explain: "Docker runs, but the account Yard runs as is not allowed to use it.", slug: "troubleshooting/docker-permission" },
	"YRD-DOCKER-004": { title: "The docker program cannot be started", explain: "A docker program was found, but this account cannot run it.", slug: "troubleshooting/docker-cannot-start" },
	"YRD-DOCKER-005": { title: "Docker answered with an error", explain: "Docker reported a problem Yard does not recognise. Its own words are shown with this error.", fix: "start-docker", slug: "troubleshooting/docker-error" },
	"YRD-WSL-001": { title: "Windows Subsystem for Linux needs installing or updating", explain: "Docker Desktop on Windows needs WSL 2, which is missing or out of date.", fix: "wsl-update", slug: "troubleshooting/wsl" },
	"YRD-VIRT-001": { title: "Virtualization is turned off", explain: "Containers need the processor's virtualization feature, which is turned off in this computer's firmware settings.", slug: "troubleshooting/virtualization" },
	"YRD-GIT-001": { title: "Git is not installed", explain: "Yard needs Git to work with your repositories on this computer.", fix: "install-git", slug: "troubleshooting/git-missing" },
	"YRD-PY-001": { title: "Python 3 is not installed", explain: "Running without containers on Windows needs Python 3 for terminals.", fix: "install-python", slug: "troubleshooting/python-missing" },
	"YRD-DISK-001": { title: "Not enough free disk space", explain: "Yard needs room for the workspace image and your repositories.", slug: "troubleshooting/disk-space" },
	"YRD-MEM-001": { title: "Not enough memory for an agent", explain: "This computer has less memory than one agent needs to work comfortably. It can still run, but slowly.", slug: "troubleshooting/memory" },
	"YRD-IMAGE-001": { title: "The workspace image could not be prepared", explain: "Downloading or building the image every workspace starts from failed, often because the download was cut off.", fix: "rebuild-image", slug: "troubleshooting/workspace-image" },
	"YRD-TOKEN-001": { title: "Yard did not accept this computer", explain: "The sign-in this computer was set up with was refused: the runner was removed in Yard, or its token was replaced.", fix: "sign-in", slug: "troubleshooting/token-refused" },
	"YRD-SERVICE-001": { title: "Yard could not start in the background", explain: "The background service that keeps this computer online did not start.", fix: "restart-runner", slug: "troubleshooting/service" },
	"YRD-ONLINE-001": { title: "This computer cannot reach Yard", explain: "The runner runs but has no connection to Yard. The network, a firewall or a proxy may be blocking it.", fix: "restart-runner", slug: "troubleshooting/offline" },
	"YRD-DATADIR-001": { title: "The workspace folder cannot be used", explain: "The folder chosen for workspaces cannot be written, or the container engine cannot see it.", slug: "troubleshooting/data-folder" },
	"YRD-UPDATE-001": { title: "An update did not start, so the previous version was put back", explain: "The new version did not come online in time. Yard went back to the version that worked and will try again later.", fix: "update", slug: "troubleshooting/update-rolled-back" },
	"YRD-UPDATE-002": { title: "Yard on this computer is out of date", explain: "The Yard that runs workspaces here is older than this app, and the server may no longer accept it, so it stops right after it starts. Updating it keeps your workspaces and settings.", fix: "update-runner", slug: "troubleshooting/runner-outdated" },
} as const satisfies Record<string, RunnerErrorDef>;

export type RunnerErrorCode = keyof typeof RUNNER_ERRORS;

export const RUNNER_ERROR_CODES = Object.keys(RUNNER_ERRORS) as RunnerErrorCode[];

export const isRunnerErrorCode = (code: string): code is RunnerErrorCode => Object.hasOwn(RUNNER_ERRORS, code);

/** Where people read the docs when nothing else is known: the hosted Yard. A self-hosted web app serves the same pages. */
export const DOCS_ORIGIN = "https://useyard.app";

/** The guide for a code, as an absolute URL (CLI, desktop app) or a path in the web app (`origin` ""). */
export function runnerErrorGuide(code: RunnerErrorCode, origin: string = DOCS_ORIGIN): string {
	return `${origin.replace(/\/$/, "")}/docs/${RUNNER_ERRORS[code].slug}`;
}

/** An error as the setup's JSON lines and the desktop app carry it: the code, its text, and what the tool itself said. */
export interface RunnerErrorReport {
	code: RunnerErrorCode;
	title: string;
	explain: string;
	fix: RunnerFix | null;
	guide: string;
	/** What the failing program said, as it said it (redacted of tokens by whoever reports it). */
	detail: string | null;
}

export function runnerError(code: RunnerErrorCode, detail: string | null = null, origin?: string): RunnerErrorReport {
	const def: RunnerErrorDef = RUNNER_ERRORS[code];
	return { code, title: def.title, explain: def.explain, fix: def.fix ?? null, guide: runnerErrorGuide(code, origin), detail };
}

/** `Error YRD-DOCKER-002 · guide: https://…`: the second half of the CLI's `Next:` line. */
export const runnerErrorLine = (code: RunnerErrorCode, origin?: string) => `Error ${code} · guide: ${runnerErrorGuide(code, origin)}`;

/** The code for a Docker problem as `dockerProblem` (apps/runner/src/docker-install.ts) names it; null when Docker is fine. */
export function dockerErrorCode(problem: "ok" | "cli-missing" | "cannot-exec" | "daemon-down" | "no-permission" | "group-not-active" | "unknown"): RunnerErrorCode | null {
	switch (problem) {
		case "ok":
			return null;
		case "cli-missing":
			return "YRD-DOCKER-001";
		case "daemon-down":
			return "YRD-DOCKER-002";
		case "no-permission":
		case "group-not-active":
			return "YRD-DOCKER-003";
		case "cannot-exec":
			return "YRD-DOCKER-004";
		case "unknown":
			return "YRD-DOCKER-005";
	}
}

/** The code for a tool Windows direct mode is missing (`findWindowsTools`, apps/runner/src/windows/tools.ts). */
export function windowsToolErrorCode(tool: string): RunnerErrorCode {
	return /python/i.test(tool) ? "YRD-PY-001" : "YRD-GIT-001";
}
