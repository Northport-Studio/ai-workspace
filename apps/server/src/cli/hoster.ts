/**
 * `yard hoster …`: kept for one release after hosting became part of the
 * runner (docs/hosting.md, Migration), so old service units and habits keep
 * working. It says where each command went; `start` (what a hoster's service
 * runs) starts the runner, whose config the hoster's settings and token moved
 * into. Remove this file one release after it shipped.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config.ts";
import { hostingDir, OLD_FILE } from "../hosting/migrate.ts";
import { fail, say } from "./util.ts";

const MOVED: Record<string, string> = {
	up: "yard runner up --token <token> [--server <url>], then turn on Hosting in the computer's settings in Yard",
	start: "yard runner start",
	status: "yard runner hosting status",
	doctor: "yard runner hosting doctor",
};

/**
 * What `yard hoster <action>` becomes: the argv to run instead (only `start`, `status` and `doctor` run something),
 * or an exit code when it only says where the command went.
 */
export function hosterAlias(): { argv: string[] } | { code: number } {
	const action = process.argv[3] ?? "help";
	say(`yard hoster is now part of yard runner: hosting is a feature you turn on in a computer's settings.${MOVED[action] ? ` Use: ${MOVED[action]}` : ""}`);
	if (action === "up" || !MOVED[action]) {
		for (const [old, now] of Object.entries(MOVED)) say(`  yard hoster ${old.padEnd(7)} → ${now}`);
		if (action !== "up" && !["help", "--help"].includes(action)) fail(`unknown: yard hoster ${action}`);
		return { code: action === "up" || ["help", "--help"].includes(action) ? 0 : 1 };
	}
	if (action === "start") {
		// Reading the config moves an old hoster.json into the runner's config (and its token, if the runner had none).
		const config = loadConfig();
		const migrated = join(hostingDir(config.dataDir), `${OLD_FILE}.migrated`);
		let hosterToken: string | null = null;
		try {
			hosterToken = existsSync(migrated) ? ((JSON.parse(readFileSync(migrated, "utf8")) as { token?: string }).token ?? null) : null;
		} catch {
			hosterToken = null;
		}
		if (hosterToken && config.token && hosterToken !== config.token) {
			// This machine also has a runner of its own: that one does the hosting now, and two runners cannot share the data directory.
			say("This computer serves its apps now: turn on Hosting in its settings in Yard. The former hoster shows as a separate, hosting-only computer; remove it there once its apps have moved.");
			return { code: 0 };
		}
		if (!config.token) {
			fail("this computer is not set up yet. Run: yard runner up --token <token> [--server <url>]");
			return { code: 1 };
		}
	}
	return { argv: action === "start" ? ["start"] : ["hosting", action] };
}
