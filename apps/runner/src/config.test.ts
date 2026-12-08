import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { composeFileVersion, hostingListen, loadConfig, validateDataDir } from "./config.ts";
import { scrub, redact } from "./log.ts";
import { dropPrivileges } from "./box/process.ts";
import { configPath, currentToken, loadPersistedConfig, savePersistedConfig, saveRotatedToken, updatePersistedConfig } from "./persist.ts";

const tmp = () => mkdtempSync(join(tmpdir(), "yard-runner-"));

describe("runner config", () => {
	test("the hosting listen address: the environment, then config.json, then Yard's, then 0.0.0.0:443", () => {
		const dataDir = tmp();
		const def = loadConfig({ RUNNER_DATA_DIR: dataDir }).hosting;
		expect(def).toMatchObject({ listen: "0.0.0.0:443", listenFrom: "default" });
		expect(hostingListen(def, null)).toEqual({ listen: "0.0.0.0:443", from: "default" });
		expect(hostingListen(def, "127.0.0.1:8443")).toEqual({ listen: "127.0.0.1:8443", from: "yard" });
		updatePersistedConfig(dataDir, { hosting: { listen: "127.0.0.1:9443" } });
		expect(hostingListen(loadConfig({ RUNNER_DATA_DIR: dataDir }).hosting, "127.0.0.1:8443")).toEqual({ listen: "127.0.0.1:9443", from: "machine" });
		expect(hostingListen(loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_HOSTING_LISTEN: "127.0.0.1:7443" }).hosting, "127.0.0.1:8443")).toEqual({ listen: "127.0.0.1:7443", from: "env" });
	});

	test("the folder for workspaces: RUNNER_HOME_ROOT, else the one saved by --home-root, else <data dir>/home", () => {
		const dataDir = tmp();
		expect(loadConfig({ RUNNER_DATA_DIR: dataDir }).homeRoot).toBe(join(dataDir, "home"));
		updatePersistedConfig(dataDir, { homeRoot: "/srv/workspaces", windowsTools: { bash: "b", sh: "s", coreutils: "c", python: "p", tar: "t" } });
		const saved = loadConfig({ RUNNER_DATA_DIR: dataDir });
		expect(saved.homeRoot).toBe("/srv/workspaces");
		expect(saved.windowsTools?.python).toBe("p");
		expect(loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_HOME_ROOT: "/elsewhere" }).homeRoot).toBe("/elsewhere");
	});

	test("the process driver refuses to start without the explicit unsafe flag", () => {
		const dataDir = tmp();
		expect(() => loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_DRIVER: "process" })).toThrow(/no isolation/);
		const ok = loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_DRIVER: "process", RUNNER_UNSAFE_NO_ISOLATION: "1" });
		expect(ok.driver).toBe("process");
		expect(ok.posixMode).toBe("off");
	});

	test("a value that can never work stops the runner at start-up, naming the variable", () => {
		const start = () => loadConfig({ RUNNER_DATA_DIR: tmp(), RUNNER_BOX_IDLE_MINUTES: "soon", RUNNER_POSIX_MODE: "root" });
		expect(start).toThrow('RUNNER_BOX_IDLE_MINUTES="soon": must be a number');
		expect(start).toThrow('RUNNER_POSIX_MODE="root"');
	});

	test("enrolment is persisted with mode 0600 and read back", () => {
		const dataDir = tmp();
		savePersistedConfig(dataDir, { apiUrl: "http://localhost:8787", token: "secret-token-value", enrolledAt: "2026-01-01T00:00:00Z" });
		expect(statSync(configPath(dataDir)).mode & 0o777).toBe(0o600);
		expect(loadPersistedConfig(dataDir)?.token).toBe("secret-token-value");
		expect(loadConfig({ RUNNER_DATA_DIR: dataDir }).apiUrl).toBe("http://localhost:8787");
		expect(readFileSync(configPath(dataDir), "utf8")).toContain("enrolledAt");
	});

	test("the setup token given again stands for the runner token it was swapped for", () => {
		const dataDir = tmp();
		updatePersistedConfig(dataDir, { apiUrl: "https://api.example.com", token: "yrs_setup" });
		saveRotatedToken(dataDir, "yrs_setup", "yrn_runner");
		// Running the install command again updates this runner instead of failing on a token that stopped working.
		expect(currentToken(dataDir, "yrs_setup")).toBe("yrn_runner");
		expect(currentToken(dataDir, "yrs_other")).toBe("yrs_other");
		expect(loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_TOKEN: "yrs_setup" }).token).toBe("yrn_runner");
	});

	test("docker is the mode unless direct was chosen at install, and choosing it survives enrolment", () => {
		const dataDir = tmp();
		expect(loadConfig({ RUNNER_DATA_DIR: dataDir })).toMatchObject({ mode: "docker", driver: "docker", unsafeNoIsolation: false });

		updatePersistedConfig(dataDir, { mode: "direct" });
		updatePersistedConfig(dataDir, { apiUrl: "https://api.example.com", token: "yrn_token", enrolledAt: "2026-01-01T00:00:00Z" });
		expect(loadPersistedConfig(dataDir)).toMatchObject({ mode: "direct", token: "yrn_token" });
		// Direct mode is the process driver, allowed because a person confirmed it. Not root here, so no per-workspace users.
		expect(loadConfig({ RUNNER_DATA_DIR: dataDir })).toMatchObject({ mode: "direct", driver: "process", unsafeNoIsolation: true, posixMode: "off" });
		// The environment wins over the saved choice (a container is configured only by its environment).
		expect(loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_MODE: "docker" })).toMatchObject({ mode: "docker", driver: "docker" });
		expect(() => loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_MODE: "sideways" })).toThrow();
	});

	test("a runner can be configured by its environment alone", () => {
		const config = loadConfig({ RUNNER_DATA_DIR: tmp(), RUNNER_API_URL: "https://api.example.com/", RUNNER_TOKEN: "yrn_env", RUNNER_AUTO_UPDATE: "1" });
		expect(config).toMatchObject({ apiUrl: "https://api.example.com", token: "yrn_env", autoUpdate: true, keepAwake: true });
		expect(loadConfig({ RUNNER_DATA_DIR: tmp(), RUNNER_KEEP_AWAKE: "0" }).keepAwake).toBe(false);
	});

	test("the housekeeping ping URL is off unless it is set", () => {
		expect(loadConfig({ RUNNER_DATA_DIR: tmp() }).housekeepingPingUrl).toBeNull();
		expect(loadConfig({ RUNNER_DATA_DIR: tmp(), RUNNER_HOUSEKEEPING_PING_URL: "  " }).housekeepingPingUrl).toBeNull();
		expect(loadConfig({ RUNNER_DATA_DIR: tmp(), RUNNER_HOUSEKEEPING_PING_URL: " https://api.example.com/v1/ping/tok_1 " }).housekeepingPingUrl).toBe("https://api.example.com/v1/ping/tok_1");
	});

	test("in direct mode with POSIX users, commands are dropped to the workspace user before they run", () => {
		expect(dropPrivileges(62001, 61001)).toEqual(["setpriv", "--reuid=62001", "--regid=61001", "--clear-groups", "--no-new-privs", "--"]);
	});

	test("registered secrets are scrubbed from log lines", () => {
		redact("ghs_supersecrettoken");
		expect(scrub("pushing with ghs_supersecrettoken now")).toBe("pushing with [redacted] now");
	});
});

describe("compose file version", () => {
	test("is RUNNER_COMPOSE_VERSION, and 1 for a compose deployment from before the file had one", () => {
		expect(composeFileVersion({ RUNNER_COMPOSE_VERSION: "2" }, true)).toBe(2);
		expect(composeFileVersion({ RUNNER_COMPOSE_VERSION: "two" }, true)).toBeNull();
		// The old file: a container with its token and auto-update in the environment.
		expect(composeFileVersion({ RUNNER_TOKEN: "yrn_x", RUNNER_AUTO_UPDATE: "1" }, true)).toBe(1);
		// Anything else was not deployed from the file: the install script, a service, the repository's own compose file.
		expect(composeFileVersion({ RUNNER_TOKEN: "yrn_x", RUNNER_AUTO_UPDATE: "1" }, false)).toBeNull();
		expect(composeFileVersion({ RUNNER_AUTO_UPDATE: "1" }, true)).toBeNull();
		expect(composeFileVersion({ RUNNER_TOKEN: "yrn_x" }, true)).toBeNull();
	});
});

describe("--data-dir", () => {
	test("a new or empty directory, or one a runner already used, is taken as an absolute path", () => {
		const root = tmp();
		expect(validateDataDir(join(root, "new"))).toEqual({ dir: join(root, "new") });
		expect(validateDataDir("yard-a", root)).toEqual({ dir: join(root, "yard-a") });
		mkdirSync(join(root, "empty", "lost+found"), { recursive: true });
		expect(validateDataDir(join(root, "empty"))).toEqual({ dir: join(root, "empty") });
		const used = join(root, "used");
		savePersistedConfig(used, { mode: "docker" });
		mkdirSync(join(used, "home"));
		expect(validateDataDir(used)).toEqual({ dir: used });
		const owned = join(root, "owned");
		mkdirSync(join(owned, "state"), { recursive: true });
		writeFileSync(join(owned, "state", "owner.json"), "{}");
		writeFileSync(join(owned, "runner.pid"), "");
		expect(validateDataDir(owned)).toEqual({ dir: owned });
	});

	test("the install script's bin folder in ~/.yard does not make it someone else's", () => {
		const home = join(tmp(), ".yard");
		mkdirSync(join(home, "bin"), { recursive: true });
		for (const f of ["yard", "yard-runner", "yard.old", ".yard-0.36.2.new", ".DS_Store"]) writeFileSync(join(home, "bin", f), "");
		expect(validateDataDir(home)).toEqual({ dir: home });
		writeFileSync(join(home, "bin", "node"), "");
		expect(validateDataDir(home)).toEqual({ error: expect.stringContaining("already has other files in it (bin)") });
	});

	test("a directory with other things in it is refused, with a clear message", () => {
		const root = tmp();
		writeFileSync(join(root, "notes.txt"), "mine");
		const res = validateDataDir(root);
		expect(res).toEqual({ error: expect.stringContaining(`${root} already has other files in it (notes.txt) and is not a Yard data directory`) });
		expect(validateDataDir(join(root, "notes.txt"))).toEqual({ error: expect.stringContaining("is a file") });
		expect(validateDataDir("  ")).toEqual({ error: "--data-dir needs a path" });
	});
});

describe("the network pool", () => {
	const dataDir = mkdtempSync(join(tmpdir(), "yard-netpool-"));
	test("default, docker, and a custom range from the environment", () => {
		expect(loadConfig({ RUNNER_DATA_DIR: dataDir }).networkPool).toEqual({ cidr: "10.213.0.0/16", prefix: 24 });
		expect(loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_NETWORK_POOL: "docker" }).networkPool).toBe("docker");
		expect(loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_NETWORK_POOL: "10.99.0.0/16", RUNNER_NETWORK_PREFIX: "26" }).networkPool).toEqual({ cidr: "10.99.0.0/16", prefix: 26 });
	});

	test("a wrong value stops the runner at start-up, naming the variable", () => {
		expect(() => loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_NETWORK_POOL: "lan" })).toThrow(/RUNNER_NETWORK_POOL/);
		expect(() => loadConfig({ RUNNER_DATA_DIR: dataDir, RUNNER_NETWORK_PREFIX: "16" })).toThrow(/RUNNER_NETWORK_PREFIX/);
	});
});
