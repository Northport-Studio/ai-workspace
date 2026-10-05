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
		expect(registerSteps("unix", created).map((s) => s.id)).toEqual(["docker", "install", "wait"]);
		expect(registerSteps("unix", created)[1]!.code).toMatchObject({ text: created.installCommand, copyLabel: "Copy command" });
		expect(registerSteps("windows", created).map((s) => s.id)).toEqual(["docker", "install", "wait"]);
		expect(registerSteps("compose", created).map((s) => [s.id, s.code?.copyLabel ?? null])).toEqual([
			["compose-file", "Copy compose file"],
			["compose-env", "Copy variables"],
			["second-runner", null],
			["wait", null],
		]);
		expect(registerSteps("installed", created).map((s) => s.id)).toEqual(["command", "wait"]);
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

	test("after ten minutes checked but not online, it says how to carry on", () => {
		const seen = Date.parse("2026-10-05T10:00:00.000Z");
		const checked = runner({ lastSeenAt: "2026-10-05T10:00:00.000Z" });
		expect(stillNotOnline(checked, seen + STALE_AFTER_MS - 1000)).toBe(false);
		expect(stillNotOnline(checked, seen + STALE_AFTER_MS + 1000)).toBe(true);
		expect(stillNotOnline(runner({ online: true, lastSeenAt: "2026-10-05T10:00:00.000Z" }), seen + 3_600_000)).toBe(false);
	});
});
