/**
 * The runner of a self-hosted instance on one machine (`yard server instance --runner`, docs/self-hosting.md): an official
 * runner, so every organization on the instance can place workspaces on it, registered by the server itself instead
 * of an admin in Admin → Runners. Answers the setup token the runner on the same machine connects with once.
 */
import { sha256Hex } from "@yard/shared";
import { runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { issueSetupToken, newRunnerToken } from "./runner-setup.ts";

export async function registerLocalRunner(deps: Pick<AppDeps, "db" | "links" | "secrets">, name: string): Promise<{ runnerId: string; setupToken: string }> {
	const [row] = await deps.db
		.insert(runner)
		.values({ scope: "official", orgId: null, name, tier: "standard", tokenHash: await sha256Hex(newRunnerToken()) })
		.returning({ id: runner.id });
	return { runnerId: row!.id, setupToken: await issueSetupToken(deps, row!.id) };
}
