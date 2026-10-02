#!/usr/bin/env bun
import { detectCapabilities } from "./capabilities.ts";
import { loadConfig } from "./config.ts";
import { log, redact } from "./log.ts";
import { configPath, savePersistedConfig } from "./persist.ts";
import { Runner } from "./runner.ts";
import { RUNNER_VERSION } from "./version.ts";

const USAGE = `horus-runner ${RUNNER_VERSION}

Usage:
  horus-runner enroll --api <url> --token <token>   Register this machine with an API
  horus-runner start                                 Connect and serve workspaces
  horus-runner doctor                                Check this machine can host workspaces
  horus-runner status                                Show the saved configuration
`;

function arg(name: string): string | undefined {
	const i = process.argv.indexOf(`--${name}`);
	return i > -1 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<number> {
	const command = process.argv[2];
	switch (command) {
		case "doctor": {
			const config = loadConfig();
			console.log(
				JSON.stringify(
					{
						version: RUNNER_VERSION,
						dataDir: config.dataDir,
						homeRoot: config.homeRoot,
						driver: config.driver,
						posixMode: config.posixMode,
						boxImage: config.boxImage,
						enrolled: !!(config.apiUrl && config.token),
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
			console.log(
				JSON.stringify({ configFile: configPath(config.dataDir), apiUrl: config.apiUrl, enrolled: !!config.token }, null, 2),
			);
			return 0;
		}
		case "enroll": {
			const apiUrl = arg("api")?.replace(/\/$/, "");
			const token = arg("token");
			if (!apiUrl || !token) {
				console.error("usage: horus-runner enroll --api <url> --token <token>");
				return 1;
			}
			let parsed: URL;
			try {
				parsed = new URL(apiUrl);
			} catch {
				console.error(`not a URL: ${apiUrl}`);
				return 1;
			}
			const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
			if (parsed.protocol !== "https:" && !local && !process.argv.includes("--insecure")) {
				console.error("refusing a non-HTTPS API URL (the runner token would travel in the clear). Pass --insecure to allow it.");
				return 1;
			}
			redact(token);
			const config = loadConfig();
			// Prove the token works before saving anything.
			const runner = new Runner(config);
			const link = runner.connect(apiUrl, token);
			try {
				const runnerId = await link.waitUntilConnected(15_000);
				savePersistedConfig(config.dataDir, { apiUrl, token, enrolledAt: new Date().toISOString() });
				console.log(`enrolled as ${runnerId}. Start it with: horus-runner start`);
				return 0;
			} catch (err) {
				console.error(`enrolment failed: ${err instanceof Error ? err.message : err}`);
				return 1;
			} finally {
				await runner.stop();
			}
		}
		case "start": {
			const config = loadConfig();
			if (!config.apiUrl || !config.token) {
				console.error("this runner is not enrolled. Run: horus-runner enroll --api <url> --token <token>");
				return 1;
			}
			redact(config.token);
			const runner = new Runner(config);
			log.info("runner_starting", { version: RUNNER_VERSION, api: config.apiUrl, driver: config.driver, posixMode: config.posixMode });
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
		default:
			console.log(USAGE);
			return command ? 1 : 0;
	}
}

process.exit(await main());
