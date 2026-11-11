/**
 * What the control socket's `status` answers: the desktop app's *This computer* page. Gathered from the running
 * runner and its org sessions; nothing here goes to the API.
 */
import { cpus } from "node:os";
import type { RuntimeStatus } from "../instance-lock.ts";
import type { Runner } from "../runner.ts";

export interface MachineStatus {
	version: string;
	connected: boolean;
	runnerId: string | null;
	/** When `connected` last changed. */
	since: string;
	updatePending: boolean;
	agents: { working: number; queued: number; limit: number };
	machine: { cpus: number; cpuPercent: number | null; memUsedBytes: number | null; memTotalBytes: number | null; diskUsedBytes: number | null; diskTotalBytes: number | null };
	workspaces: { id: string; org: string; busy: string[] }[];
}

export function machineStatus(input: { runtime: RuntimeStatus; runners: { org: string; runner: Runner }[] }): MachineStatus {
	const { runtime, runners } = input;
	const workspaces: MachineStatus["workspaces"] = [];
	let working = 0;
	let queued = 0;
	let limit = 0;
	for (const { org, runner } of runners) {
		const busy = runner.boxes.busyWork();
		working += runner.turns.runningCount;
		queued += runner.turns.queueLength;
		limit += runner.turns.concurrency;
		for (const id of runner.accounts.workspaceIds()) {
			if (id === "ws_agentlogin") continue;
			workspaces.push({ id, org, busy: [...new Set(busy.filter((w) => w.workspaceId === id).map((w) => w.kind))] });
		}
	}
	const stats = runners[0]?.runner.machineStats();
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
	};
}
