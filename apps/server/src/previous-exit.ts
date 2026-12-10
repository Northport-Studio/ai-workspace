import { existsSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import type { LinkPreviousExit } from "@yard/shared/protocol";
import type { HostExec } from "./exec.ts";
import { runtimeStatusPath } from "./instance-lock.ts";
import { log } from "./log.ts";

/**
 * How the previous runner process on this data directory ended, read once at startup before this one writes its own
 * status. A process that stops cleanly removes `runner.status.json` (`clearRuntimeStatus` on exit); one that was
 * killed (the OOM killer, SIGKILL, a crash of the machine) leaves it behind, with the time it started.
 *
 * A runner in a container also asks Docker about its own container: whether the kernel killed it for memory since
 * the previous process started (an `oom` event, or `State.OOMKilled`), and how often Docker restarted it. Null where
 * nothing could be read.
 */
export async function readPreviousExit(dataDir: string, exec: HostExec, options: { inContainer?: boolean; container?: string } = {}): Promise<LinkPreviousExit | null> {
	let startedAt: string;
	try {
		const left = JSON.parse(readFileSync(runtimeStatusPath(dataDir), "utf8")) as { startedAt?: unknown };
		if (typeof left.startedAt !== "string" || Number.isNaN(Date.parse(left.startedAt))) return null;
		startedAt = new Date(Date.parse(left.startedAt)).toISOString();
	} catch {
		// Nothing left behind: the previous process stopped cleanly, or there was none.
		return null;
	}
	const exit: LinkPreviousExit = { startedAt, oomKilled: null, restartCount: null };
	if (options.inContainer ?? existsSync("/.dockerenv")) Object.assign(exit, await ownContainer(exec, options.container ?? hostname(), startedAt));
	log.warn("runner_previous_exit", { cleanly: false, ...exit });
	return exit;
}

/** What Docker says about the container this runner runs in; nulls where it cannot say (no socket, another name). */
async function ownContainer(exec: HostExec, container: string, since: string): Promise<Pick<LinkPreviousExit, "oomKilled" | "restartCount">> {
	const out: Pick<LinkPreviousExit, "oomKilled" | "restartCount"> = { oomKilled: null, restartCount: null };
	const inspect = await exec(["docker", "inspect", "-f", "{{.State.OOMKilled}}|{{.RestartCount}}", container], { timeoutMs: 5_000 }).catch(() => null);
	if (inspect?.code === 0) {
		const [oom, restarts] = inspect.stdout.trim().split("|");
		out.oomKilled = oom === "true";
		if (/^\d+$/.test(restarts ?? "")) out.restartCount = Number(restarts);
	}
	// Docker clears `State.OOMKilled` when it starts the container again, so a kill before a restart is in its events.
	if (!out.oomKilled) {
		const events = await exec(["docker", "events", "--since", since, "--until", new Date().toISOString(), "--filter", `container=${container}`, "--filter", "event=oom", "--format", "{{.Action}}"], { timeoutMs: 5_000 }).catch(() => null);
		if (events?.code === 0 && /\boom\b/.test(events.stdout)) out.oomKilled = true;
	}
	return out;
}
