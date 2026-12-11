// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CreatedRunner, Runner } from "#lib/state/runners.svelte.ts";
import { desktopDownloads, desktopReleaseLine, MACHINE_MODES, registerSteps, setupAgain, STALE_AFTER_MS, stillNotOnline, waitPhase, waitText } from "./register-steps.ts";

const created = {
	token: "yrn_t",
	command: "yard runner up --server https://api.example.com --token yrn_t",
	installCommand: "curl -fsSL https://api.example.com/install.sh | sh -s -- --token yrn_t",
	installCommandWindows: '$env:YARD_TOKEN = "yrn_t"; irm https://api.example.com/install.ps1 | iex',
	compose: { url: "https://api.example.com/runner-compose.yml", file: "services: {}", env: "YARD_SERVER=https://api.example.com\nRUNNER_TOKEN=yrn_t" },
} as CreatedRunner;

const runner = (over: Partial<Runner>): Runner => ({ id: "rnr_a", online: false, lastSeenAt: null, version: null, device: null, capabilities: null, ...over }) as Runner;

describe("the register dialog's steps", () => {
	test("each platform lists what it takes, in order, each command with its own copy button", () => {
		expect(registerSteps("single", "unix", created).map((s) => s.id)).toEqual(["needs", "docker", "install", "second-runner", "wait"]);
		expect(registerSteps("single", "unix", created)[2]!.code).toMatchObject({ text: created.installCommand, copyLabel: "Copy command" });
		expect(registerSteps("single", "windows", created).map((s) => s.id)).toEqual(["needs", "docker", "install", "wait"]);
		expect(registerSteps("single", "compose", created).map((s) => [s.id, s.code?.copyLabel ?? null])).toEqual([
			["needs", null],
			["compose-file", "Copy compose file"],
			["compose-env", "Copy variables"],
			["second-runner", null],
			["wait", null],
		]);
		expect(registerSteps("single", "installed", created).map((s) => s.id)).toEqual(["needs", "command", "second-runner", "wait"]);
	});

	test("every platform starts with what the machine needs: the minimum and recommended size from sizing.ts", () => {
		const needs = registerSteps("single", "installed", created)[0]!;
		expect(needs.title).toBe("What this machine needs");
		expect(needs.items).toEqual(["Minimum, one agent at a time: 2 CPUs, 4 GB of memory and 20 GB of disk.", "Recommended, 2 agents with builds and tests: 4 CPUs, 8 GB of memory and 40 GB of disk."]);
		expect(needs.link!.href).toBe("/docs/install/runner#sizing");
	});

	test("compose: the variables step says to leave RUNNER_DATA_DIR unset; a further runner's needs are one step with the docs", () => {
		const steps = registerSteps("single", "compose", created);
		expect(steps.find((s) => s.id === "compose-env")!.note).toContain("Leave RUNNER_DATA_DIR unset");
		const more = steps.find((s) => s.id === "second-runner")!;
		expect(more.title).toBe("Advanced: a second computer on this server");
		const text = more.items!.join("\n");
		expect(text).toContain("Its own token");
		expect(text).toContain("docker compose -p yard-runner-2");
		expect(text).toContain("/var/lib/yard/runner-2");
		expect(more.link!.href).toBe("/docs/install/runner#several-compose-runners");
	});

	test("multi runner machine: add-org with the real org id and the token, run again to replace, check, wait; no installer", () => {
		for (const platform of ["unix", "windows", "installed"] as const) {
			const steps = registerSteps("multi", platform, created, "org_42");
			expect(steps.map((s) => s.id)).toEqual(["add-org", "add-org-again", "check", "wait"]);
			expect(steps[0]!.code).toMatchObject({ text: "yard runner add-org org_42 yrn_t", kind: "command", copyLabel: "Copy command" });
			expect(steps[2]!.code!.text).toBe("yard runner status");
			expect(JSON.stringify(steps)).not.toContain(created.installCommand);
		}
		const compose = registerSteps("multi", "compose", created, "org_42");
		expect(compose[0]!.code!.text).toBe("docker compose -f runner-compose.yml run --rm yard-runner add-org org_42 yrn_t");
		expect(compose[2]!.code!.text).toBe("docker compose -f runner-compose.yml run --rm yard-runner status");
		expect(registerSteps("multi", "unix", created)[0]!.code!.text).toBe("yard runner add-org <org-id> yrn_t");
		expect(registerSteps("multi", "unix", created, "org_42")[1]!.body).toContain("replaces it");
	});

	test("single runner machine never shows add-org; both tabs have their fixed names", () => {
		for (const platform of ["unix", "windows", "installed", "compose"] as const) expect(JSON.stringify(registerSteps("single", platform, created, "org_42"))).not.toContain("add-org");
		expect(MACHINE_MODES.map((m) => m.label)).toEqual(["New computer", "Shared computer"]);
	});

	test("a second runner on the same machine is an advanced option, and the old 'next to it' note is gone", () => {
		const steps = registerSteps("single", "unix", created, "org_42");
		const text = JSON.stringify(steps);
		expect(text).not.toContain("gets this one next to it");
		const advanced = steps.find((s) => s.id === "second-runner")!;
		expect(advanced.title).toStartWith("Advanced:");
		expect(advanced.link!.href).toBe("/docs/install/runner#several-runners");
	});

	test("an offline runner that never got going says how to set it up again", () => {
		expect(setupAgain(runner({ online: true, setupPending: true }), "waiting")).toBeNull();
		expect(setupAgain(runner({ lastSeenAt: "2026-10-05T10:00:00.000Z", setupPending: false }), "holder")).toBeNull();
		expect(setupAgain(runner({ setupPending: true }))).toMatchObject({ tab: undefined, notice: expect.stringContaining("yard connect") });
		expect(setupAgain(runner({ lastSeenAt: "2026-10-05T10:00:00.000Z", setupPending: false }), "waiting")).toEqual({
			notice: expect.stringContaining("Not connected"),
			vaultLabel: "Vault · waiting for a key (computer offline)",
			tab: "security",
		});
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

describe("Yard for desktop's live version", () => {
	test("the version and the day it was released, in UTC", () => {
		expect(desktopReleaseLine({ version: "0.67.2", publishedAt: "2026-12-11T23:30:00.000Z" }, "en-GB")).toBe("Version 0.67.2 · released 11 Dec 2026");
	});
	test("the version alone without a date, or with one that does not parse", () => {
		expect(desktopReleaseLine({ version: "0.67.2", publishedAt: null })).toBe("Version 0.67.2");
		expect(desktopReleaseLine({ version: "0.67.2", publishedAt: "soon" })).toBe("Version 0.67.2");
	});
});

describe("Yard for desktop's downloads", () => {
	const desktop = { macArm: "m-arm", macIntel: "m-x64", windows: "win", linux: "lin" };
	test("the visitor's system first, a Mac with both processors, and nothing when none is published", () => {
		expect(desktopDownloads(desktop, "Mozilla/5.0 (Windows NT 10.0; Win64; x64)")?.primary.map((d) => d.href)).toEqual(["win"]);
		expect(desktopDownloads(desktop, "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)")?.primary.map((d) => d.href)).toEqual(["m-arm", "m-x64"]);
		expect(desktopDownloads(desktop, "Mozilla/5.0 (X11; Linux x86_64)")?.primary.map((d) => d.href)).toEqual(["lin"]);
		expect(desktopDownloads(desktop, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")?.primary).toEqual([]);
		expect(desktopDownloads(null, "Windows")).toBeNull();
	});
});
