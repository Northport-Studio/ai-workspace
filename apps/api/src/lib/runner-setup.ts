import { randomToken, sha256Hex } from "@yard/shared";
import { and, eq } from "drizzle-orm";
import { runner } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

/**
 * Setup tokens. What a person pastes on a machine (`install.sh --token`, `yard server up --token`, RUNNER_TOKEN) is a
 * setup token, `yrs_…`: it connects the runner once. That first connection is handed the runner token over the link
 * (`runner.rotateToken`, which saves it before it answers) and the setup token stops working. The runner token never
 * leaves the API and the machine.
 *
 * Until a machine has connected, the setup token is kept sealed (instance scope: Yard's own secret), so the runner's
 * settings can show the setup steps again.
 */

export const newRunnerToken = () => `yrn_${randomToken(32)}`;
export const newSetupToken = () => `yrs_${randomToken(32)}`;

const SETUP_SECRET = "runner-setup-token";

type Deps = Pick<AppDeps, "db" | "links" | "secrets">;

/**
 * A fresh setup token for `runnerId`, and a runner token nobody has: whatever connected before stops working, and the
 * next machine to connect does so with the setup token. Returns the setup token.
 */
export async function issueSetupToken(deps: Deps, runnerId: string): Promise<string> {
	const setup = newSetupToken();
	await deps.secrets.put("instance", runnerId, SETUP_SECRET, setup);
	await deps.db
		.update(runner)
		.set({ tokenHash: await sha256Hex(newRunnerToken()), setupTokenHash: await sha256Hex(setup) })
		.where(eq(runner.id, runnerId));
	return setup;
}

/** The setup token, while the runner still waits for its first connection; null once it has connected (or it cannot be read). */
export async function readSetupToken(deps: Deps, row: { id: string; setupTokenHash: string | null }): Promise<string | null> {
	if (!row.setupTokenHash) return null;
	const token = await deps.secrets.get("instance", row.id, SETUP_SECRET);
	return token && (await sha256Hex(token)) === row.setupTokenHash ? token : null;
}

/** The runner token replaced the setup token (or the runner is gone): nothing is left to show. */
export async function forgetSetupToken(deps: Deps, runnerId: string): Promise<void> {
	await deps.secrets.delete("instance", runnerId, SETUP_SECRET);
}

/**
 * Called once a connection made with the setup token whose hash is `setupHash` is greeted: hand the runner its runner
 * token, then retire the setup token. A connection that cannot take it (the installer's token check, a runner too old
 * to know the method) leaves everything as it was, so the next connection tries again; the setup token keeps working
 * until a runner has saved its replacement.
 */
export async function completeSetup(deps: Deps, runnerId: string, setupHash: string): Promise<boolean> {
	const token = newRunnerToken();
	try {
		await deps.links.call(runnerId, "runner.rotateToken", { token }, { timeoutMs: 15_000 });
	} catch {
		return false;
	}
	const done = await deps.db
		.update(runner)
		.set({ tokenHash: await sha256Hex(token), setupTokenHash: null, tokenRotatedAt: new Date(), tokenRotatedBy: null })
		.where(and(eq(runner.id, runnerId), eq(runner.setupTokenHash, setupHash)))
		.returning({ id: runner.id });
	if (!done.length) return false;
	await forgetSetupToken(deps, runnerId);
	console.log(JSON.stringify({ tag: "runner_setup_complete", runnerId }));
	return true;
}
