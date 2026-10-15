import { BASE, MINIMUM, PER_AGENT, RECOMMENDED, SIZING_DOCS, SIZING_NOTE, sizeText } from "@yard/shared";
import type { CreatedRunner, Runner } from "#lib/state/runners.svelte.ts";

/**
 * What the "Register runner" dialog shows after "Create runner": the steps that get the runner online on each
 * platform, in order, and how far the runner got. Yard only sees two things before the runner is online: the
 * installer's first handshake (it checks the token before anything else) and the connection itself.
 */
export type Platform = "unix" | "windows" | "compose" | "installed";

export interface RegisterStep {
	/** `data-runner-step`. */
	id: "needs" | "docker" | "install" | "compose-file" | "compose-env" | "add-org" | "second-runner" | "command" | "wait";
	title: string;
	body?: string;
	/** A list under the body, one point each. */
	items?: string[];
	/** A short second line, quieter than the body. */
	note?: string;
	/** Something to paste, with its own copy button. `file` is the compose file (scrolls, never wraps). */
	code?: { text: string; kind: "command" | "file"; copyLabel: string; copied: string };
	link?: { href: string; label: string };
}

export const DOCKER_DOCS = "https://docs.docker.com/get-docker/";
/** "Several runners on one machine" in the runner docs: the advanced option. */
export const SECOND_RUNNER_DOCS = "/docs/install/runner#several-runners";
/** "Several runners on one server" in the runner docs. */
export const SEVERAL_RUNNERS_DOCS = "/docs/install/runner#several-compose-runners";

/** The first step on every platform: what the machine needs (packages/shared/src/sizing.ts). */
export const NEEDS_STEP: RegisterStep = {
	id: "needs",
	title: "What this machine needs",
	body: `Yard runs on your hardware. The runner itself takes about ${BASE.cpus} CPU and ${BASE.memoryGb} GB of memory; each agent working at the same time needs about ${PER_AGENT.cpus} CPU and ${PER_AGENT.memoryGb} GB more.`,
	items: [`Minimum, one agent at a time: ${sizeText(MINIMUM)}.`, `Recommended, ${RECOMMENDED.agentsAtOnce} agents with builds and tests: ${sizeText(RECOMMENDED)}.`],
	note: SIZING_NOTE,
	link: { href: SIZING_DOCS, label: "Sizes and example servers" },
};

/** Shown where the org id is not known to the caller. */
export const ORG_ID_PLACEHOLDER = "<org-id>";

/** For a machine that already runs a runner: this org joins that runner, no new service and no restart. */
function addOrgStep(result: CreatedRunner, orgId: string | undefined, compose = false): RegisterStep {
	const args = `${orgId || ORG_ID_PLACEHOLDER} ${result.token}`;
	return {
		id: "add-org",
		title: "This machine already runs a runner?",
		body: "Add this organization to that runner instead. The runner then serves this organization too, with no new service and no restart; it connects within a few seconds. Skip the installer.",
		code: {
			text: compose ? `docker compose -f runner-compose.yml run --rm runner add-org ${args}` : `yard runner add-org ${args}`,
			kind: "command",
			copyLabel: "Copy command",
			copied: "Command copied",
		},
		note: compose ? "Run it in the folder of the existing runner's compose file; it saves the org in the runner's data directory." : undefined,
	};
}

/** The advanced option: a runner of its own next to the existing one, never the default. */
const SECOND_RUNNER_NOTE: RegisterStep = {
	id: "second-runner",
	title: "Advanced: a second runner on this machine",
	body: "Only when this organization needs a runner of its own, with its own data directory and service. Run the installer above with --data-dir <path>.",
	link: { href: SECOND_RUNNER_DOCS, label: "Several runners on one machine" },
};

export function registerSteps(platform: Platform, result: CreatedRunner, orgId?: string): RegisterStep[] {
	return [NEEDS_STEP, ...platformSteps(platform, result, orgId)];
}

function platformSteps(platform: Platform, result: CreatedRunner, orgId?: string): RegisterStep[] {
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
			},
			addOrgStep(result, orgId),
			SECOND_RUNNER_NOTE,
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
			addOrgStep(result, orgId),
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
			{
				id: "compose-env",
				title: "Set these two variables",
				code: { text: result.compose.env, kind: "command", copyLabel: "Copy variables", copied: "Variables copied" },
				note: "Leave RUNNER_DATA_DIR unset: the runner then uses /var/lib/yard, the folder the compose file mounts.",
			},
			addOrgStep(result, orgId, true),
			{
				id: "second-runner",
				title: "Advanced: a second runner on this server",
				body: "Only when this organization needs a runner of its own. Each further one needs:",
				items: [
					"Its own token: register it in Yard like this one.",
					"Its own deployment: another Coolify or Portainer resource, or with plain compose its own project name, docker compose -p yard-runner-2 -f runner-compose.yml up -d. Without -p, up in the same folder replaces the first runner's container.",
					"Its own RUNNER_DATA_DIR inside /var/lib/yard, such as /var/lib/yard/runner-2. Never a sibling such as /var/lib/yard-2: only /var/lib/yard is mounted, and every workspace would fail.",
					"Nothing else changes in the compose file: every runner keeps the same volumes.",
				],
				link: { href: SEVERAL_RUNNERS_DOCS, label: "Several runners on one server" },
			},
			wait,
		];
	return [
		{
			id: "command",
			title: "Run on the machine",
			code: { text: result.command, kind: "command", copyLabel: "Copy command", copied: "Command copied" },
			note: "On a machine that already has the yard CLI. It sets the runner up step by step and keeps it running as a service.",
		},
		addOrgStep(result, orgId),
		SECOND_RUNNER_NOTE,
		wait,
	];
}

/** How far the new runner got, as far as Yard can see. `problem`: online, but it cannot start workspaces (its data directory). */
export type WaitPhase = "waiting" | "checked" | "online" | "problem";

export function waitPhase(runner: Runner | undefined): WaitPhase {
	if (!runner) return "waiting";
	if (runner.online) return runner.capabilities?.dataDirProblem ? "problem" : "online";
	// The installer's token check is a first handshake: it sets these long before the runner is online.
	return runner.lastSeenAt || runner.version ? "checked" : "waiting";
}

export function waitText(phase: WaitPhase, runner: Runner | undefined): string {
	if (phase === "problem") return `Connected, but it cannot host workspaces yet. ${runner?.capabilities?.dataDirProblem ?? ""} Then redeploy it.`.trim();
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
