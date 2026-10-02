#!/usr/bin/env bun
import { loadConfig } from "./config.ts";
import { log } from "./log.ts";
import { configPath } from "./persist.ts";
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
		case "enroll":
		case "start": {
			// The link client lands with the runner core; until then this is explicit.
			log.error("not_implemented", { command, api: arg("api") ?? null });
			return 2;
		}
		default:
			console.log(USAGE);
			return command ? 1 : 0;
	}
}

process.exit(await main());
