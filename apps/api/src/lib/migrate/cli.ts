/**
 * The rollout from a shell on the API host (DM44), against `DATABASE_URL`, for when the admin pages are not at hand:
 *
 *   bun apps/api/src/lib/migrate/cli.ts soak                          days since the last rollback, the gate, the steps
 *   bun apps/api/src/lib/migrate/cli.ts dry-run [<org id or slug>]    what the rollout would do (computers read as unknown)
 *   bun apps/api/src/lib/migrate/cli.ts check [<org id or slug>]      every old table's rows and where they go, what the
 *                                                                     upgrade cannot place (kept aside), and the dry run
 *   bun apps/api/src/lib/migrate/cli.ts cleanup <step> --confirm <step>   the gated job: refused unless the gate is open
 *
 * Prints JSON. Exit code 1 when a cleanup step is refused or the gate is closed (`soak`), so a script can wait on it.
 * Flags and org rollbacks need the runners, so they are only in the API (`/v1/admin/migrations/…`).
 */
import { RequestError } from "@yard/shared";
import { createDb, resolveDatabaseUrl } from "../../db/client.ts";
import { loadEnv } from "../../env.ts";
import { migrationCheck } from "./check.ts";
import { migrationSoak, runCleanupStep } from "./cleanup.ts";
import { dryRun, resolveOrg } from "./rollout.ts";

const USAGE = "usage: cli.ts soak | dry-run [<org>] | check [<org>] | cleanup <step> --confirm <step>";

async function main(argv: string[]): Promise<number> {
	const [cmd, arg] = argv;
	if (cmd !== "soak" && cmd !== "dry-run" && cmd !== "check" && cmd !== "cleanup") {
		console.error(USAGE);
		return 2;
	}
	const env = loadEnv();
	const handle = await createDb(resolveDatabaseUrl(env));
	const deps = { db: handle.db, env };
	try {
		if (cmd === "soak") {
			const soak = await migrationSoak(deps);
			console.log(JSON.stringify(soak, null, 2));
			return soak.cleanupAllowed ? 0 : 1;
		}
		if (cmd === "dry-run") {
			console.log(JSON.stringify(await dryRun(deps, arg ? (await resolveOrg(deps, arg)).id : undefined), null, 2));
			return 0;
		}
		if (cmd === "check") {
			console.log(JSON.stringify(await migrationCheck(deps, arg ? (await resolveOrg(deps, arg)).id : undefined), null, 2));
			return 0;
		}
		const confirm = argv[argv.indexOf("--confirm") + 1];
		if (!arg || !argv.includes("--confirm") || !confirm) {
			console.error(USAGE);
			return 2;
		}
		console.log(JSON.stringify(await runCleanupStep(deps, arg, { confirm, actor: null }), null, 2));
		return 0;
	} catch (err) {
		if (err instanceof RequestError) {
			console.error(`${err.code}: ${err.message}`);
			return 1;
		}
		throw err;
	} finally {
		await handle.close();
	}
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
