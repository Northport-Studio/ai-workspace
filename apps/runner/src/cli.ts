#!/usr/bin/env bun
import { join } from "node:path";
import { ensureBoxImage } from "./box/image.ts";
import { detectCapabilities } from "./capabilities.ts";
import { isRoot, loadConfig, type RunnerConfig } from "./config.ts";
import { hostExec } from "./exec.ts";
import { log, redact } from "./log.ts";
import { configPath, loadPersistedConfig, savePersistedConfig } from "./persist.ts";
import { Runner } from "./runner.ts";
import { installService, logFile, serviceFile, uninstallService } from "./service.ts";
import { RUNNER_VERSION } from "./version.ts";

const USAGE = `yard-runner ${RUNNER_VERSION}

Usage:
  yard-runner up --api <url> --token <token> [--service]   Check Docker, prepare the box image, enrol and run
  yard-runner setup [--rebuild]                             Check Docker and build or pull the box image
  yard-runner enroll --api <url> --token <token>            Register this machine with an API
  yard-runner start                                         Connect and serve workspaces
  yard-runner service install | uninstall                   Keep the runner running (launchd on macOS, systemd on Linux)
  yard-runner doctor                                        Check this machine can host workspaces
  yard-runner status                                        Show the saved configuration
  yard-runner version

Settings come from the environment (RUNNER_DATA_DIR, RUNNER_BOX_IMAGE, …; see docs/runner.md).
`;

function arg(name: string): string | undefined {
	const i = process.argv.indexOf(`--${name}`);
	return i > -1 ? process.argv[i + 1] : undefined;
}
const has = (name: string) => process.argv.includes(`--${name}`);

/** True inside a `bun build --compile` binary: the sources live in the embedded filesystem. */
const compiled = import.meta.url.includes("/$bunfs/");
/** What a service should run to get this same program. */
const selfArgv = () => (compiled ? [process.execPath] : [process.execPath, import.meta.path]);

const say = (line: string) => console.log(line);
const fail = (line: string) => console.error(line);

/** Proves the token works, then saves it. */
async function enroll(config: RunnerConfig, apiUrl: string, token: string): Promise<boolean> {
	let parsed: URL;
	try {
		parsed = new URL(apiUrl);
	} catch {
		fail(`not a URL: ${apiUrl}`);
		return false;
	}
	const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
	if (parsed.protocol !== "https:" && !local && !has("insecure")) {
		fail("refusing a non-HTTPS API URL (the runner token would travel in the clear). Pass --insecure to allow it.");
		return false;
	}
	redact(token);
	const runner = new Runner(config);
	const link = runner.connect(apiUrl, token);
	try {
		const runnerId = await link.waitUntilConnected(15_000);
		savePersistedConfig(config.dataDir, { ...loadPersistedConfig(config.dataDir), apiUrl, token, enrolledAt: new Date().toISOString() });
		say(`enrolled as ${runnerId}`);
		return true;
	} catch (err) {
		fail(`enrolment failed: ${err instanceof Error ? err.message : err}`);
		return false;
	} finally {
		await runner.stop();
	}
}

async function checkDocker(): Promise<boolean> {
	const res = await hostExec(["docker", "version", "--format", "{{.Server.Version}}"], { timeoutMs: 15_000 });
	if (res.code === 0 && res.stdout.trim()) {
		say(`docker ${res.stdout.trim()} ✓`);
		return true;
	}
	fail("Docker is not available. Install Docker Desktop (macOS, Windows) or Docker Engine (Linux) and make sure it is running:");
	fail("  https://docs.docker.com/get-docker/");
	if (res.stderr.trim()) fail(`  (${res.stderr.trim().split("\n")[0]})`);
	return false;
}

/** Builds or pulls the box image; with a usable NVIDIA GPU also the GPU variant, which is then the image boxes use. */
async function setup(config: RunnerConfig, force: boolean): Promise<boolean> {
	if (config.driver !== "docker") return true;
	if (!(await checkDocker())) return false;
	const caps = await detectCapabilities(config);
	const gpu = caps.gpu.length > 0 && !has("no-gpu");
	try {
		const result = await ensureBoxImage({ image: config.boxImage, contextDir: join(config.dataDir, "box"), gpu, force, exec: hostExec, onLine: (l) => say(`  ${l}`) });
		say(`box image ${config.boxImage} ${result} ✓`);
		if (gpu && result === "built") {
			const gpuImage = `${config.boxImage.replace(/:[^/]*$/, "")}:gpu`;
			const persisted = loadPersistedConfig(config.dataDir);
			if (persisted) savePersistedConfig(config.dataDir, { ...persisted, boxImage: gpuImage });
			config.boxImage = gpuImage;
			say(`GPU found (${caps.gpu.join(", ")}): boxes use ${gpuImage}`);
		}
		return true;
	} catch (err) {
		fail(err instanceof Error ? err.message : String(err));
		return false;
	}
}

/** Runs the daemon until SIGINT/SIGTERM or a fatal link error. */
async function start(config: RunnerConfig): Promise<number> {
	if (!config.apiUrl || !config.token) {
		fail("this runner is not enrolled. Run: yard-runner up --api <url> --token <token>");
		return 1;
	}
	redact(config.token);
	const runner = new Runner(config);
	log.info("runner_starting", { version: RUNNER_VERSION, api: config.apiUrl, driver: config.driver, posixMode: config.posixMode, dataDir: config.dataDir });
	let fatal = false;
	const stopped = new Promise<void>((resolve) => {
		const stop = () => resolve();
		process.on("SIGINT", stop);
		process.on("SIGTERM", stop);
		runner.connect(config.apiUrl!, config.token!, {
			onFatal: () => {
				fatal = true;
				resolve();
			},
		});
	});
	await stopped;
	await runner.stop();
	return fatal ? 1 : 0;
}

async function service(config: RunnerConfig): Promise<number> {
	const extra: Record<string, string> = {};
	for (const key of ["RUNNER_SHARE_HOST_DISPLAY", "RUNNER_BOX_IDLE_MINUTES", "RUNNER_AGENT_CONCURRENCY", "RUNNER_TRASH_HOURS", "RUNNER_ARCHIVE_DAYS"]) {
		if (process.env[key]) extra[key] = process.env[key]!;
	}
	try {
		const out = await installService({ dataDir: config.dataDir, driver: config.driver, posixMode: config.posixMode, boxImage: config.boxImage, argv: selfArgv(), extra }, hostExec);
		say(`service installed: ${out.file}`);
		say(`it starts now and after every reboot. Follow its output with: ${out.logs}`);
		return 0;
	} catch (err) {
		fail(err instanceof Error ? err.message : String(err));
		return 1;
	}
}

async function main(): Promise<number> {
	const command = process.argv[2];
	switch (command) {
		case "version":
		case "--version":
		case "-v":
			say(RUNNER_VERSION);
			return 0;
		case "doctor": {
			const config = loadConfig();
			const image = config.driver === "docker" ? await hostExec(["docker", "image", "inspect", "--format", "{{.Id}}", config.boxImage]) : null;
			say(
				JSON.stringify(
					{
						version: RUNNER_VERSION,
						compiled,
						root: isRoot(),
						dataDir: config.dataDir,
						homeRoot: config.homeRoot,
						driver: config.driver,
						posixMode: config.posixMode,
						boxImage: config.boxImage,
						boxImagePresent: image ? image.code === 0 : null,
						enrolled: !!(config.apiUrl && config.token),
						service: serviceFile(),
						capabilities: await detectCapabilities(config),
					},
					null,
					2,
				),
			);
			return 0;
		}
		case "status": {
			const config = loadConfig();
			say(JSON.stringify({ configFile: configPath(config.dataDir), apiUrl: config.apiUrl, enrolled: !!config.token, boxImage: config.boxImage, logFile: logFile(config.dataDir) }, null, 2));
			return 0;
		}
		case "setup":
			return (await setup(loadConfig(), has("rebuild"))) ? 0 : 1;
		case "enroll": {
			const apiUrl = arg("api")?.replace(/\/$/, "");
			const token = arg("token");
			if (!apiUrl || !token) {
				fail("usage: yard-runner enroll --api <url> --token <token>");
				return 1;
			}
			if (!(await enroll(loadConfig(), apiUrl, token))) return 1;
			say("start it with: yard-runner start");
			return 0;
		}
		case "up": {
			const config = loadConfig();
			const apiUrl = arg("api")?.replace(/\/$/, "");
			const token = arg("token");
			if ((apiUrl && !token) || (!apiUrl && token)) {
				fail("usage: yard-runner up --api <url> --token <token> [--service]");
				return 1;
			}
			say(`yard-runner ${RUNNER_VERSION} · data in ${config.dataDir} · ${config.posixMode === "host" ? "one POSIX user per workspace" : "files owned by this account"}`);
			if (process.platform === "win32") say("Windows support is experimental: Linux boxes run through Docker Desktop.");
			if (!(await setup(config, has("rebuild")))) return 1;
			if (apiUrl && token) {
				if (!(await enroll(config, apiUrl, token))) return 1;
			} else if (!config.apiUrl || !config.token) {
				fail("not enrolled yet. Run: yard-runner up --api <url> --token <token>");
				return 1;
			}
			if (has("service")) return service(loadConfig());
			say("connecting… (Ctrl-C stops the runner; add --service to keep it running in the background)");
			return start(loadConfig());
		}
		case "service": {
			const sub = process.argv[3];
			if (sub === "install") return service(loadConfig());
			if (sub === "uninstall") {
				const file = await uninstallService(hostExec);
				say(file ? `removed ${file}` : "no service was installed");
				return 0;
			}
			fail("usage: yard-runner service install | uninstall");
			return 1;
		}
		case "start":
			return start(loadConfig());
		default:
			say(USAGE);
			return command ? 1 : 0;
	}
}

process.exit(await main());
