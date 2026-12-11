import { BASE, MINIMUM, PER_AGENT, RECOMMENDED, SIZING_DOCS, SIZING_NOTE, sizeText } from "@yard/shared";
import type { components } from "@yard/shared/client";
import type { CreatedRunner, Runner } from "#lib/state/runners.svelte.ts";

/**
 * What a runner's settings show until a runner registered with a setup token (an official runner, a rotated token)
 * is online: the steps on each platform, in order, and how far it got. Yard only sees two things before then: the
 * installer's first handshake (it checks the token before anything else) and the connection itself.
 */
export type Platform = "unix" | "windows" | "compose" | "installed";

/**
 * Which machine the runner goes on: one with no Yard runner yet (`single`: install one), or one that already runs a
 * runner for another organization (`multi`: that runner serves this organization too, `yard runner add-org`). Yard
 * cannot tell which, so the person picks; every setup surface shows the same two tabs with these words.
 */
export type MachineMode = "single" | "multi";

export const MACHINE_MODES: { value: MachineMode; label: string; note: string }[] = [
	{ value: "single", label: "New computer", note: "This machine is not a Yard computer yet: install Yard on it for this organization." },
	{ value: "multi", label: "Shared computer", note: "This machine is already a Yard computer for another organization: it serves this one too, with no new service and no restart." },
];

/** A multi runner machine has the CLI already: the command, or the compose variant of it. */
export const MULTI_PLATFORMS: Platform[] = ["installed", "compose"];
export const multiPlatform = (platform: Platform): Platform => (platform === "compose" ? "compose" : "installed");

/** Where the chosen tab is remembered, per browser. */
export const MACHINE_MODE_KEY = "yard.runner-setup-mode";

/** The tab chosen last in this browser; `single` when none was, or storage cannot be read. */
export function loadMachineMode(): MachineMode {
	try {
		return globalThis.localStorage?.getItem(MACHINE_MODE_KEY) === "multi" ? "multi" : "single";
	} catch {
		return "single";
	}
}

export function saveMachineMode(mode: MachineMode): void {
	try {
		globalThis.localStorage?.setItem(MACHINE_MODE_KEY, mode);
	} catch {
		// Only a convenience.
	}
}

export interface RegisterStep {
	/** `data-runner-step`. */
	id: "needs" | "docker" | "install" | "compose-file" | "compose-env" | "add-org" | "add-org-again" | "check" | "second-runner" | "command" | "wait";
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
	body: `Yard runs on your hardware. Yard itself takes about ${BASE.cpus} CPU and ${BASE.memoryGb} GB of memory; each agent working at the same time needs about ${PER_AGENT.cpus} CPU and ${PER_AGENT.memoryGb} GB more.`,
	items: [`Minimum, one agent at a time: ${sizeText(MINIMUM)}.`, `Recommended, ${RECOMMENDED.agentsAtOnce} agents with builds and tests: ${sizeText(RECOMMENDED)}.`],
	note: SIZING_NOTE,
	link: { href: SIZING_DOCS, label: "Sizes and example servers" },
};

/** Shown where the org id is not known to the caller. */
export const ORG_ID_PLACEHOLDER = "<org-id>";

/** The command that adds this org to the runner already on the machine (the compose variant runs in its folder). */
export function addOrgCommand(token: string, orgId: string | undefined, compose = false): string {
	const args = `${orgId || ORG_ID_PLACEHOLDER} ${token}`;
	return compose ? `docker compose -f runner-compose.yml run --rm yard-runner add-org ${args}` : `yard runner add-org ${args}`;
}

/** A multi runner machine: the runner that is there serves this org too. Nothing to install. */
function multiSteps(platform: Platform, result: CreatedRunner, orgId: string | undefined): RegisterStep[] {
	const compose = platform === "compose";
	return [
		{
			id: "add-org",
			title: "Add this organization to the computer",
			body: "Run it on the machine that is already a Yard computer for another organization. It then serves this organization too, with no new service and no restart; it connects within a few seconds.",
			code: { text: addOrgCommand(result.token, orgId, compose), kind: "command", copyLabel: "Copy command", copied: "Command copied" },
			note: compose ? "Run it in the folder of the existing computer's compose file; it saves the organization in the computer's data directory." : "The same command works in a terminal and in PowerShell.",
		},
		{
			id: "add-org-again",
			title: "Added it before?",
			body: "Run the same command again with this token. It checks the token saved on the machine and replaces it when its computer was removed or its token rotated; a computer that still works is only replaced with --replace.",
		},
		{
			id: "check",
			title: "Check it",
			body: "The computer's status lists every organization it serves, and why one is not connected.",
			code: { text: compose ? "docker compose -f runner-compose.yml run --rm yard-runner status" : "yard runner status", kind: "command", copyLabel: "Copy command", copied: "Command copied" },
		},
		{ id: "wait", title: "Waiting for the computer" },
	];
}

/** The advanced option: a runner of its own next to the existing one, never the default. */
const SECOND_RUNNER_NOTE: RegisterStep = {
	id: "second-runner",
	title: "Advanced: a second computer on this machine",
	body: "Only when this organization needs a computer of its own, with its own data directory and service. Run the installer above with --data-dir <path>.",
	link: { href: SECOND_RUNNER_DOCS, label: "Several computers on one machine" },
};

export function registerSteps(mode: MachineMode, platform: Platform, result: CreatedRunner, orgId?: string): RegisterStep[] {
	if (mode === "multi") return multiSteps(multiPlatform(platform), result, orgId);
	return [NEEDS_STEP, ...platformSteps(platform, result)];
}

function platformSteps(platform: Platform, result: CreatedRunner): RegisterStep[] {
	const wait: RegisterStep = { id: "wait", title: "Waiting for the computer" };
	if (platform === "unix")
		return [
			{
				id: "docker",
				title: "Docker",
				body: "Needs Docker. On Linux the installer offers to install it when it runs as root; on macOS install and start Docker Desktop first. Run the installer as the account that will run Yard, in a real login (SSH or su - <user>). That account must be able to run docker version.",
				note: "A computer in direct mode (no containers) does not need it.",
				link: { href: DOCKER_DOCS, label: "Get Docker" },
			},
			{
				id: "install",
				title: "Run the installer",
				code: { text: result.installCommand, kind: "command", copyLabel: "Copy command", copied: "Command copied" },
				body: "Paste it into a terminal on the machine. It asks how to run workspaces (Docker or directly on the machine), installs the service and waits until the computer is online. Every question says what Enter does.",
			},
			SECOND_RUNNER_NOTE,
			wait,
		];
	if (platform === "windows")
		return [
			{
				id: "docker",
				title: "Install and start Docker Desktop",
				link: { href: DOCKER_DOCS, label: "Get Docker Desktop" },
				note: "Or run workspaces directly on this PC (direct mode, for a game or a desktop app): no Docker, but Git for Windows, Python 3 and an agent CLI such as Claude Code. Agents then run as your Windows account.",
			},
			{
				id: "install",
				title: "Run in PowerShell",
				code: { text: result.installCommandWindows, kind: "command", copyLabel: "Copy command", copied: "Command copied" },
				body: "It asks how to run workspaces: answer 2 for direct mode. Install Git or Python first, and open a new PowerShell window afterwards so it finds them.",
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
			{
				id: "compose-env",
				title: "Set these two variables",
				code: { text: result.compose.env, kind: "command", copyLabel: "Copy variables", copied: "Variables copied" },
				note: "Leave RUNNER_DATA_DIR unset: the computer then uses /var/lib/yard, the folder the compose file mounts.",
			},
			{
				id: "second-runner",
				title: "Advanced: a second computer on this server",
				body: "Only when this organization needs a computer of its own. Each further one needs:",
				items: [
					"Its own token: register it in Yard like this one.",
					"Its own deployment: another Coolify or Portainer resource, or with plain compose its own project name, docker compose -p yard-runner-2 -f runner-compose.yml up -d. Without -p, up in the same folder replaces the first computer's container.",
					"Its own RUNNER_DATA_DIR inside /var/lib/yard, such as /var/lib/yard/runner-2. Never a sibling such as /var/lib/yard-2: only /var/lib/yard is mounted, and every workspace would fail.",
					"Nothing else changes in the compose file: every computer keeps the same volumes.",
				],
				link: { href: SEVERAL_RUNNERS_DOCS, label: "Several computers on one server" },
			},
			wait,
		];
	return [
		{
			id: "command",
			title: "Run on the machine",
			code: { text: result.command, kind: "command", copyLabel: "Copy command", copied: "Command copied" },
			note: "On a machine that already has the yard CLI. It sets the computer up step by step and keeps it running as a service.",
		},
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
	if (phase === "online") return "Connected. This computer can host workspaces now.";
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

/**
 * An offline runner that never got going (its setup token unused, never seen, or approved for the vault but never
 * connected to receive a key): what its row says and where "Set up again" leads. Null for any other runner.
 */
export function setupAgain(runner: Pick<Runner, "online" | "setupPending" | "lastSeenAt">, vault?: "holder" | "unloaded" | "waiting" | "pending" | null): { notice: string; vaultLabel?: string; tab?: "security" } | null {
	if (runner.online) return null;
	if (!runner.setupPending && runner.lastSeenAt && vault !== "waiting") return null;
	return {
		notice: runner.setupPending || !runner.lastSeenAt ? "Never connected. Remove it and connect the machine with yard connect, or open its setup steps." : "Not connected since it was approved for the vault. Start it again, or rotate its token under Machine and token.",
		vaultLabel: vault === "waiting" ? "Vault · waiting for a key (computer offline)" : undefined,
		// The setup token is still there to show; otherwise a new one comes with a rotation, on Machine and token.
		tab: runner.setupPending ? undefined : "security",
	};
}

/** Yard for desktop's guide, which also lists every download. */
export const DESKTOP_DOCS = "/docs/install/desktop";

export interface DesktopDownload {
	label: string;
	href: string;
}

/**
 * Yard for desktop's download for the visitor's system first (from the browser's user agent), then the others.
 * Apple silicon cannot be told from Intel by the user agent, so a Mac gets both, Apple silicon first.
 */
export type DesktopRelease = components["schemas"]["DesktopRelease"];

/** "Version 0.67.2 · released 11 Dec 2026", or the version alone when the release has no date. */
export function desktopReleaseLine(release: Pick<DesktopRelease, "version" | "publishedAt">, locale?: string): string {
	const at = release.publishedAt ? new Date(release.publishedAt) : null;
	const date = at && !Number.isNaN(at.getTime()) ? at.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : null;
	return date ? `Version ${release.version} · released ${date}` : `Version ${release.version}`;
}

export function desktopDownloads(desktop: { macArm: string; macIntel: string; windows: string; linux: string } | null | undefined, userAgent: string): { primary: DesktopDownload[]; others: DesktopDownload[] } | null {
	if (!desktop) return null;
	const mac = [
		{ label: "Download for Mac (Apple silicon)", href: desktop.macArm },
		{ label: "Download for Mac (Intel)", href: desktop.macIntel },
	];
	const windows = [{ label: "Download for Windows", href: desktop.windows }];
	const linux = [{ label: "Download for Linux (AppImage)", href: desktop.linux }];
	if (/Windows/i.test(userAgent)) return { primary: windows, others: [...mac, ...linux] };
	if (/Mac OS X|Macintosh/i.test(userAgent) && !/iPhone|iPad/i.test(userAgent)) return { primary: mac, others: [...windows, ...linux] };
	if (/Linux/i.test(userAgent) && !/Android/i.test(userAgent)) return { primary: linux, others: [...mac, ...windows] };
	return { primary: [], others: [...mac, ...windows, ...linux] };
}
