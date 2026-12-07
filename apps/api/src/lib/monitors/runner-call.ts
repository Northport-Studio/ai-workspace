import { compareVersions, RequestError } from "@yard/shared";
import type { MethodParams, MethodResult, runnerMethods } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { runner, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { RunnerCallError } from "../link-registry.ts";

/** The first runner version with `monitor.run` and `insight.query` (`yard-check` in the box). */
export const MONITORS_RUNNER_VERSION = "0.22.0";

type Methods = typeof runnerMethods;
type MonitorMethod = "monitor.run" | "insight.query";

export const runnerOutdated = () =>
	new RequestError(409, "runner_outdated", `This workspace's computer is too old to run monitors: update the computer (${MONITORS_RUNNER_VERSION} or newer).`);

export interface MonitorRunner {
	runnerId: string;
	/** False on official runners: checks there may not reach private, loopback or metadata addresses. */
	allowPrivate: boolean;
}

/**
 * The runner a workspace's monitors run on, and its network policy. Org and personal runners reach private
 * addresses (testing your own network is the point); official runners do not. Throws `runner_offline` when
 * it is not connected and `runner_outdated` when it is older than `MONITORS_RUNNER_VERSION`.
 */
export async function monitorRunner(deps: Pick<AppDeps, "db" | "links">, workspaceId: string): Promise<MonitorRunner> {
	const [row] = await deps.db
		.select({ runnerId: workspace.runnerId, scope: runner.scope, version: runner.version })
		.from(workspace)
		.leftJoin(runner, eq(runner.id, workspace.runnerId))
		.where(eq(workspace.id, workspaceId));
	if (!row?.runnerId) throw new RequestError(409, "runner_offline", "This workspace has no computer, so monitors cannot run.");
	if (!deps.links.isOnline(row.runnerId)) throw new RequestError(409, "runner_offline", "This workspace's computer is offline, so monitors cannot run.");
	const version = deps.links.version(row.runnerId) ?? row.version;
	if (version && compareVersions(version, MONITORS_RUNNER_VERSION) < 0) throw runnerOutdated();
	return { runnerId: row.runnerId, allowPrivate: row.scope !== "official" };
}

/** Calls a monitor method; a runner that does not know it (older than the version it reported) is outdated too. */
export async function callMonitor<M extends MonitorMethod>(
	deps: Pick<AppDeps, "links">,
	runnerId: string,
	method: M,
	params: MethodParams<Methods, M>,
	timeoutMs: number,
): Promise<MethodResult<Methods, M>> {
	try {
		return (await deps.links.call(runnerId, method, params as never, { timeoutMs })) as MethodResult<Methods, M>;
	} catch (err) {
		if (err instanceof RequestError && err.code === "unknown_method") throw runnerOutdated();
		throw err;
	}
}

/** Whether an error says the runner (not the target) is at fault: its run is inconclusive, never a failure. */
export function runnerFault(err: unknown): string | null {
	if (!(err instanceof RequestError)) return "runner_error";
	if (err.code === "runner_offline" || err.code === "runner_elsewhere") return "runner_offline";
	if (err.code === "runner_outdated") return "runner_outdated";
	// The runner cannot open the environment's secrets (decision 22): an admin approves it; the target is not at fault.
	if (err.code === "vault_missing" || err.code === "vault_not_set_up" || err.code === "vault_open_failed") return err.code;
	if (err.code === "timeout" || err.code === "monitor_timeout") return "runner_timeout";
	if (err instanceof RunnerCallError) return err.code === "monitor_failed" ? "runner_error" : err.code;
	return null;
}
