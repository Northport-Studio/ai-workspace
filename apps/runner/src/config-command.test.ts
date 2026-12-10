import { describe, expect, test } from "bun:test";
import { type ConfigInput, configView, envOverride, envWinsNotice, formatConfigView, maskToken, setToken } from "./config-command.ts";
import type { PersistedConfig } from "./persist.ts";

const input = (over: Partial<ConfigInput> = {}): ConfigInput => ({
	dataDir: "/var/lib/yard",
	dataDirSource: "default",
	env: {},
	persisted: { apiUrl: "https://api.useyard.app", token: "yrn_0123456789abcdef9f2c", enrolledAt: "2026-10-05T09:00:00.000Z", mode: "docker" },
	defaultApiUrl: "https://api.useyard.app",
	runnerId: "rnr_a",
	service: { name: "yard-runner", state: "running", enabled: true },
	...over,
});

describe("yard runner config show", () => {
	test("the token is only ever shown masked, and each value says where it comes from", () => {
		expect(maskToken("yrn_0123456789abcdef9f2c")).toBe("yrn_…9f2c");
		expect(maskToken("yrn_short")).toBe("yrn_…");
		const lines = formatConfigView(configView(input()));
		expect(lines.join("\n")).not.toContain("0123456789abcdef");
		expect(lines[0]).toMatch(/^data directory {2}\/var\/lib\/yard +\(default\)$/);
		expect(lines[1]).toMatch(/^api +https:\/\/api\.useyard\.app +\(saved\)$/);
		expect(lines[2]).toMatch(/^token +yrn_…9f2c, confirmed 2026-10-05 +\(saved\)$/);
		expect(lines[3]).toBe("computer        rnr_a");
		expect(lines[4]).toMatch(/^mode +docker +\(saved\)$/);
		expect(lines[5]).toMatch(/^workspaces +\/var\/lib\/yard\/home +\(default\)$/);
		expect(lines[6]).toMatch(/^debug +off +\(default\)$/);
		expect(lines[7]).toMatch(/^gpu +auto \(detected\) +\(default\)$/);
		expect(lines[8]).toMatch(/^display +auto \(detected\) +\(default\)$/);
		expect(lines[9]).toBe("service         yard-runner (running, enabled at boot)");
	});

	test("gpu and display: the environment, else what the owner saved, else detected", () => {
		expect(configView(input({ persisted: { gpu: "NVIDIA GeForce RTX 3080", display: "on" } })).gpu).toEqual({ value: "NVIDIA GeForce RTX 3080", source: "saved" });
		expect(configView(input({ persisted: { display: "on" } })).display).toEqual({ value: "on", source: "saved" });
		expect(configView(input({ env: { RUNNER_GPU: "OFF", RUNNER_DISPLAY: "1" }, persisted: { gpu: "x" } }))).toMatchObject({ gpu: { value: "off", source: "environment" }, display: { value: "on", source: "environment" } });
		expect(envWinsNotice("gpu", { RUNNER_GPU: "off" }, null)).toContain("RUNNER_GPU is set");
	});

	test("the folder for workspaces: the environment, else the saved choice, else the data directory's home", () => {
		expect(configView(input({ persisted: { homeRoot: "D:\\yard" } })).homeRoot).toEqual({ value: "D:\\yard", source: "saved" });
		expect(configView(input({ env: { RUNNER_HOME_ROOT: "/srv/homes" }, persisted: { homeRoot: "/x" } })).homeRoot).toEqual({ value: "/srv/homes", source: "environment" });
		expect(envOverride("home-root", { RUNNER_HOME_ROOT: "/srv/homes" })).toBe("RUNNER_HOME_ROOT");
	});

	test("a token saved while the API could not be reached reads as not confirmed; nothing saved reads as not enrolled", () => {
		expect(formatConfigView(configView(input({ persisted: { token: "yrn_0123456789abcdef9f2c", apiUrl: "https://api.useyard.app" } })))[2]).toContain("not confirmed yet");
		const empty = configView(input({ persisted: null, runnerId: null, service: null }));
		expect(empty.api).toEqual({ value: "https://api.useyard.app", source: "default" });
		expect(empty.mode).toEqual({ value: "docker", source: "default" });
		expect(formatConfigView(empty)[2]).toContain("not enrolled");
	});

	test("the environment wins over what is saved, and is reported as such", () => {
		const env = { RUNNER_TOKEN: "yrn_fromcomposefile00001111", RUNNER_MODE: "direct", RUNNER_API_URL: "https://yard.example.com/" };
		const view = configView(input({ env }));
		expect(view.token).toEqual({ value: "yrn_…1111", confirmedAt: null, source: "environment" });
		expect(view.mode).toEqual({ value: "direct", source: "environment" });
		expect(view.api).toEqual({ value: "https://yard.example.com", source: "environment" });
		expect(envOverride("token", env)).toBe("RUNNER_TOKEN");
		expect(envOverride("mode", {})).toBeNull();
		// YARD_SERVER (runner-compose.yml from version 5) wins over RUNNER_API_URL, its older name.
		expect(configView(input({ env: { ...env, YARD_SERVER: "https://new.example.com" } })).api).toEqual({ value: "https://new.example.com", source: "environment" });
		expect(envWinsNotice("token", env, "the compose file")).toContain("RUNNER_TOKEN is set in this computer's environment (the compose file), and the environment wins");
		expect(envWinsNotice("api", {}, null)).toBeNull();
	});
});

describe("yard runner config set token", () => {
	test("a refused token is not saved: the old one stays", async () => {
		let saved: PersistedConfig = { apiUrl: "https://api.useyard.app", token: "yrn_old" };
		const save = (patch: Partial<PersistedConfig>) => {
			saved = { ...saved, ...patch };
		};
		const refused = await setToken({ token: "yrn_new", apiUrl: "https://api.useyard.app", check: async () => ({ ok: false, refused: true, reason: "the API rejected this runner's token" }), save });
		expect(refused.ok).toBe(false);
		expect(saved.token).toBe("yrn_old");
		// An API that cannot be reached cannot confirm it either.
		await setToken({ token: "yrn_new", apiUrl: "https://api.useyard.app", check: async () => ({ ok: false, refused: false, reason: "could not reach it" }), save });
		expect(saved.token).toBe("yrn_old");

		const accepted = await setToken({ token: "yrn_new", apiUrl: "https://api.useyard.app", check: async () => ({ ok: true, runnerId: "rnr_a" }), save, now: () => new Date("2026-10-05T10:00:00.000Z") });
		expect(accepted).toEqual({ ok: true, runnerId: "rnr_a" });
		expect(saved).toEqual({ apiUrl: "https://api.useyard.app", token: "yrn_new", enrolledAt: "2026-10-05T10:00:00.000Z" });
	});
});
