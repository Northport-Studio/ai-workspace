/**
 * What the control socket's `status` answers: the desktop app's *This computer* page. Gathered from the running
 * runner and its org sessions; nothing here goes to the API.
 */
import type { MachineStatus } from "@yard/shared/desktop";
import { cpus } from "node:os";
import type { RuntimeStatus } from "../instance-lock.ts";
import { isInternalWorkspace } from "../remote/run.ts";
import type { Runner } from "../runner.ts";

/** At most this many sessions are listed, the newest. */
const SESSIONS_SHOWN = 50;

export function machineStatus(input: { runtime: RuntimeStatus; runners: { org: string; runner: Runner }[] }): MachineStatus {
	const { runtime, runners } = input;
	const workspaces: MachineStatus["workspaces"] = [];
	const sessions: NonNullable<MachineStatus["sessions"]> = [];
	let working = 0;
	let queued = 0;
	let limit = 0;
	for (const { org, runner } of runners) {
		const busy = runner.boxes.busyWork();
		working += runner.turns.runningCount;
		queued += runner.turns.queueLength;
		limit += runner.turns.concurrency;
		for (const id of runner.accounts.workspaceIds()) {
			// The agent login, remote runs' and remote sessions' accounts are Yard's own, not a workspace of anyone's.
			if (isInternalWorkspace(id)) continue;
			workspaces.push({ id, org, busy: [...new Set(busy.filter((w) => w.workspaceId === id).map((w) => w.kind))] });
		}
		for (const s of runner.sessions.list()) sessions.push({ ...s, org });
	}
	const first = runners[0]?.runner;
	const stats = first?.hostSampler.sample();
	const c = first?.lastCapabilities ?? null;
	return {
		version: runtime.version,
		connected: runtime.connected,
		runnerId: runtime.runnerId,
		since: runtime.changedAt,
		updatePending: !!runtime.updatePending,
		agents: { working, queued, limit },
		machine: {
			cpus: cpus().length,
			cpuPercent: stats?.cpuPercent ?? null,
			memUsedBytes: stats?.memUsedBytes ?? null,
			memTotalBytes: stats?.memTotalBytes ?? null,
			diskUsedBytes: stats?.diskUsedBytes ?? null,
			diskTotalBytes: stats?.diskTotalBytes ?? null,
		},
		workspaces,
		capabilities: c
			? { os: c.os, arch: c.arch, hostname: c.hostname, docker: c.docker, gpu: c.gpu, display: c.display, kvm: !!c.kvm, sandboxedDocker: !!c.sandboxedDocker, git: c.tools?.git ?? null, agents: c.tools?.agents ?? [] }
			: null,
		sessions: sessions.sort((a, b) => b.usedAt.localeCompare(a.usedAt)).slice(0, SESSIONS_SHOWN),
		localDirectPort: first?.localDirect?.port ?? null,
	};
}
