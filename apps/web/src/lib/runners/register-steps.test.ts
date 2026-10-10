// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CreatedRunner, Runner } from "#lib/state/runners.svelte.ts";
import { registerSteps, STALE_AFTER_MS, stillNotOnline, waitPhase, waitText } from "./register-steps.ts";

const created = {
	token: "yrn_t",
	command: "yard runner up --api https://api.example.com --token yrn_t",
	installCommand: "curl -fsSL https://api.example.com/install.sh | sh -s -- --token yrn_t",
	installCommandWindows: '$env:YARD_TOKEN = "yrn_t"; irm https://api.example.com/install.ps1 | iex',
	compose: { url: "https://api.example.com/runner-compose.yml", file: "services: {}", env: "RUNNER_API_URL=https://api.example.com\nRUNNER_TOKEN=yrn_t" },
} as CreatedRunner;

const runner = (over: Partial<Runner>): Runner => ({ id: "rnr_a", online: false, lastSeenAt: null, version: null, device: null, capabilities: null, ...over }) as Runner;

describe("the register dialog's steps", () => {
	test("each platform lists what it takes, in order, each command with its own copy button", () => {
		expect(registerSteps("unix", created).map((s) => s.id)).toEqual(["needs", "docker", "install", "wait"]);
		expect(registerSteps("unix", created)[2]!.code).toMatchObject({ text: created.installCommand, copyLabel: "Copy command" });
		expect(registerSteps("windows", created).map((s) => s.id)).toEqual(["needs", "docker", "install", "wait"]);
		expect(registerSteps("compose", created).map((s) => [s.id, s.code?.copyLabel ?? null])).toEqual([
			["needs", null],
			["compose-file", "Copy compose file"],
			["compose-env", "Copy variables"],
			["second-runner", null],
			["wait", null],
		]);
		expect(registerSteps("installed", created).map((s) => s.id)).toEqual(["needs", "command", "wait"]);
	});

	test("every platform starts with what the machine needs: the minimum and recommended size from sizing.ts", () => {
		const needs = registerSteps("installed", created)[0]!;
		expect(needs.title).toBe("What this machine needs");
		expect(needs.items).toEqual(["Minimum, one agent at a time: 2 CPUs, 4 GB of memory and 20 GB of disk.", "Recommended, 2 agents with builds and tests: 4 CPUs, 8 GB of memory and 40 GB of disk."]);
		expect(needs.link!.href).toBe("/docs/install/runner#sizing");
	});

	test("compose: the variables step says to leave RUNNER_DATA_DIR unset; a further runner's needs are one step with the docs", () => {
		const steps = registerSteps("compose", created);
		expect(steps.find((s) => s.id === "compose-env")!.note).toContain("Leave RUNNER_DATA_DIR unset");
		const more = steps.find((s) => s.id === "second-runner")!;
		expect(more.title).toBe("More than one runner on this server");
		const text = more.items!.join("\n");
		expect(text).toContain("Its own token");
		expect(text).toContain("docker compose -p yard-runner-2");
		expect(text).toContain("/var/lib/yard/runner-2");
		expect(more.link!.href).toBe("/docs/install/runner#several-compose-runners");
	});

	test("waiting moves from nothing, to the installer's token check, to online", () => {
		expect(waitPhase(undefined)).toBe("waiting");
		expect(waitPhase(runner({}))).toBe("waiting");
		expect(waitText("waiting", undefined)).toBe("Waiting for the installer to check the token…");
		const checked = runner({ lastSeenAt: "2026-10-05T10:00:00.000Z", version: "0.12.2", device: { hostname: "debian-server-hel-1" } as Runner["device"] });
		expect(waitPhase(checked)).toBe("checked");
		expect(waitText("checked", checked)).toBe("Token checked on debian-server-hel-1. Finishing setup on the machine (Docker, box image, service)…");
		expect(waitPhase(runner({ online: true, lastSeenAt: "2026-10-05T10:00:00.000Z" }))).toBe("online");
	});

	test("a runner that comes online with a data directory Docker cannot see says so instead of 'Connected'", () => {
		const problem = "RUNNER_DATA_DIR is /var/lib/yard-130p, but this container only shares /var/lib/yard with the host, so Docker cannot see this runner's files and no workspace can start. Remove RUNNER_DATA_DIR to use /var/lib/yard, or set it to a folder inside it such as /var/lib/yard/runner-2.";
		const online = runner({ online: true, lastSeenAt: "2026-10-05T10:00:00.000Z", capabilities: { dataDirProblem: problem } as Runner["capabilities"] });
		expect(waitPhase(online)).toBe("problem");
		expect(waitText("problem", online)).toContain(problem);
		expect(waitText("problem", online)).not.toContain("can host workspaces now");
	});

	test("after ten minutes checked but not online, it says how to carry on", () => {
		const seen = Date.parse("2026-10-05T10:00:00.000Z");
		const checked = runner({ lastSeenAt: "2026-10-05T10:00:00.000Z" });
		expect(stillNotOnline(checked, seen + STALE_AFTER_MS - 1000)).toBe(false);
		expect(stillNotOnline(checked, seen + STALE_AFTER_MS + 1000)).toBe(true);
		expect(stillNotOnline(runner({ online: true, lastSeenAt: "2026-10-05T10:00:00.000Z" }), seen + 3_600_000)).toBe(false);
	});
});
