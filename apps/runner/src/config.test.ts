import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { loadConfig } from "./config.ts";
import { scrub, redact } from "./log.ts";
import { configPath, loadPersistedConfig, savePersistedConfig } from "./persist.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "horus-runner-"));

describe("runner config", () => {
	test("the process driver refuses to start without the explicit unsafe flag", () => {
		const dataDir = tmp();
		expect(() => loadConfig({ HORUS_DATA_DIR: dataDir, HORUS_RUNNER_DRIVER: "process" })).toThrow(/no isolation/);
		const ok = loadConfig({ HORUS_DATA_DIR: dataDir, HORUS_RUNNER_DRIVER: "process", HORUS_UNSAFE_NO_ISOLATION: "1" });
		expect(ok.driver).toBe("process");
		expect(ok.posixMode).toBe("off");
	});

	test("enrolment is persisted with mode 0600 and read back", () => {
		const dataDir = tmp();
		savePersistedConfig(dataDir, { apiUrl: "http://localhost:8787", token: "secret-token-value", enrolledAt: "2026-01-01T00:00:00Z" });
		expect(statSync(configPath(dataDir)).mode & 0o777).toBe(0o600);
		expect(loadPersistedConfig(dataDir)?.token).toBe("secret-token-value");
		expect(loadConfig({ HORUS_DATA_DIR: dataDir }).apiUrl).toBe("http://localhost:8787");
		expect(readFileSync(configPath(dataDir), "utf8")).toContain("enrolledAt");
	});

	test("registered secrets are scrubbed from log lines", () => {
		redact("ghs_supersecrettoken");
		expect(scrub("pushing with ghs_supersecrettoken now")).toBe("pushing with [redacted] now");
	});
});
