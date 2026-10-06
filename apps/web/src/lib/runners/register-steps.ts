import type { CreatedRunner, Runner } from "#lib/state/runners.svelte.ts";

/**
 * What the "Register runner" dialog shows after "Create runner": the steps that get the runner online on each
 * platform, in order, and how far the runner got. Yard only sees two things before the runner is online: the
 * installer's first handshake (it checks the token before anything else) and the connection itself.
 */
export type Platform = "unix" | "windows" | "compose" | "installed";

export interface RegisterStep {
	/** `data-runner-step`. */
	id: "docker" | "install" | "compose-file" | "compose-env" | "second-runner" | "command" | "wait";
	title: string;
	body?: string;
	/** A short second line, quieter than the body. */
	note?: string;
	/** Something to paste, with its own copy button. `file` is the compose file (scrolls, never wraps). */
	code?: { text: string; kind: "command" | "file"; copyLabel: string; copied: string };
	link?: { href: string; label: string };
}

export const DOCKER_DOCS = "https://docs.docker.com/get-docker/";

export function registerSteps(platform: Platform, result: CreatedRunner): RegisterStep[] {
	const wait: RegisterStep = { id: "wait", title: "Waiting for the runner" };
	if (platform === "unix")
		return [
			{
				id: "docker",
				title: "Docker",
				body: "Needs Docker. On Linux the installer offers to install it when it runs as root; on macOS install and start Docker Desktop first. Run the installer as the account that will run the runner, in a real login (SSH or su - <user>). That account must be able to run docker version.",
				note: "A runner in direct mode (no containers) does not need it.",
				link: { href: DOCKER_DOCS, label: "Get Docker" },
			},
			{
				id: "install",
				title: "Run the installer",
				code: { text: result.installCommand, kind: "command", copyLabel: "Copy command", copied: "Command copied" },
				body: "Paste it into a terminal on the machine. It asks how to run workspaces (Docker or directly on the machine), installs the service and waits until the runner is online. Every question says what Enter does.",
				note: "A machine that already has a runner gets this one next to it, in its own data directory.",
			},
			wait,
		];
	if (platform === "windows")
		return [
			{ id: "docker", title: "Install and start Docker Desktop", link: { href: DOCKER_DOCS, label: "Get Docker Desktop" } },
			{
				id: "install",
				title: "Run in PowerShell",
				code: { text: result.installCommandWindows, kind: "command", copyLabel: "Copy command", copied: "Command copied" },
				note: "Windows support is experimental.",
			},
			wait,
		];
	if (platform === "compose")
		return [
			{
				id: "compose-file",
				title: "Deploy the compose file",
				body: "In Coolify, Portainer or plain docker compose, on a Linux host with Docker Engine. Workspaces still get one container each.",
				code: { text: result.compose.file, kind: "file", copyLabel: "Copy compose file", copied: "Compose file copied" },
				link: { href: result.compose.url, label: result.compose.url },
			},
			{ id: "compose-env", title: "Set these two variables", code: { text: result.compose.env, kind: "command", copyLabel: "Copy variables", copied: "Variables copied" } },
			{ id: "second-runner", title: "A second runner on the same server", body: "Give it its own RUNNER_DATA_DIR, a folder under /var/lib/yard such as /var/lib/yard/runner-2." },
			wait,
		];
	return [
		{
			id: "command",
			title: "Run on the machine",
			code: { text: result.command, kind: "command", copyLabel: "Copy command", copied: "Command copied" },
			note: "On a machine that already has the yard CLI. It sets the runner up step by step and keeps it running as a service.",
		},
		wait,
	];
}

/** How far the new runner got, as far as Yard can see. */
export type WaitPhase = "waiting" | "checked" | "online";

export function waitPhase(runner: Runner | undefined): WaitPhase {
	if (!runner) return "waiting";
	if (runner.online) return "online";
	// The installer's token check is a first handshake: it sets these long before the runner is online.
	return runner.lastSeenAt || runner.version ? "checked" : "waiting";
}

export function waitText(phase: WaitPhase, runner: Runner | undefined): string {
	if (phase === "online") return "Connected. This runner can host workspaces now.";
	if (phase === "checked") return `Token checked on ${runner?.device?.hostname || runner?.capabilities?.hostname || "the machine"}. Finishing setup on the machine (Docker, box image, service)…`;
	return "Waiting for the installer to check the token…";
}

/** After this long checked but not online, the dialog says how to carry on. */
export const STALE_AFTER_MS = 10 * 60_000;

export function stillNotOnline(runner: Runner | undefined, now: number): boolean {
	if (waitPhase(runner) !== "checked" || !runner?.lastSeenAt) return false;
	return now - Date.parse(runner.lastSeenAt) > STALE_AFTER_MS;
}

/** What to run on the machine when it is stuck. */
export const STUCK_COMMANDS = ["yard runner up", "yard runner service logs"];
