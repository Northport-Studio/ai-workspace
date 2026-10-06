import type { BoxStats, HostStats } from "./protocol/link.ts";

/**
 * Whether a workspace is close to a limit: the machine its runner is on, or
 * the CPU and memory its own boxes may use (Settings → Resources). A
 * warning, never a failure: the workspace stays usable.
 */
export type LoadLevel = "normal" | "high" | "critical";
export type LoadReason = "cpu" | "memory" | "disk" | "cpu-limit" | "memory-limit";
export interface RunnerLoad {
	level: LoadLevel;
	reasons: LoadReason[];
	/** For a limit reason: the project's container that hit it, null for the workspace's own box. */
	box?: string | null;
}

/** The share of a resource that is high, and near the limit. The same as `Meter`'s "near limit", so the meters and the badge agree. */
export const LOAD_HIGH = 0.9;
export const LOAD_CRITICAL = 0.97;
/** A one-minute load average per core at or above this is high too: work is queueing for the CPU. */
export const LOAD_PER_CORE_HIGH = 1.5;
/** How far below its threshold every resource must fall before a flagged workspace counts as normal again. */
export const LOAD_HYSTERESIS = 0.05;

export const NORMAL_LOAD: RunnerLoad = { level: "normal", reasons: [] };

const RANK: Record<LoadLevel, number> = { normal: 0, high: 1, critical: 2 };

export const worseLevel = (a: LoadLevel, b: LoadLevel): LoadLevel => (RANK[a] >= RANK[b] ? a : b);

/** Lowers every threshold by `slack`, for a workspace that is already flagged (hysteresis). */
function levelOf(share: number | null, slack: number): LoadLevel {
	if (share === null || !Number.isFinite(share)) return "normal";
	if (share >= LOAD_CRITICAL - slack) return "critical";
	if (share >= LOAD_HIGH - slack) return "high";
	return "normal";
}

const ratio = (used: number | null | undefined, total: number | null | undefined): number | null => (used == null || !total ? null : used / total);

function collect(parts: [LoadReason, LoadLevel][], box?: string | null): RunnerLoad {
	let level: LoadLevel = "normal";
	const reasons: LoadReason[] = [];
	for (const [reason, l] of parts) {
		if (l === "normal") continue;
		level = worseLevel(level, l);
		reasons.push(reason);
	}
	return box !== undefined && reasons.length ? { level, reasons, box } : { level, reasons };
}

/** The machine: CPU of all cores, the load average per core (when the core count is known), memory and disk. */
export function hostLoad(host: HostStats | null | undefined, cpus: number | null | undefined, slack = 0): RunnerLoad {
	if (!host) return NORMAL_LOAD;
	let cpu = levelOf(host.cpuPercent === null ? null : host.cpuPercent / 100, slack);
	if (cpus && host.load1 !== null && host.load1 / cpus >= LOAD_PER_CORE_HIGH - slack) cpu = worseLevel(cpu, "high");
	return collect([
		["cpu", cpu],
		["memory", levelOf(ratio(host.memUsedBytes, host.memTotalBytes), slack)],
		["disk", levelOf(ratio(host.diskUsedBytes, host.diskTotalBytes), slack)],
	]);
}

/** One box against its workspace's limits; a resource without a limit is not checked. */
function oneBox(box: BoxStats, slack: number): RunnerLoad & { worst: number } {
	const cpu = box.cpuLimit ? ratio(box.cpuPercent, box.cpuLimit * 100) : null;
	const mem = ratio(box.memBytes, box.memLimitBytes);
	const load = collect(
		[
			["cpu-limit", levelOf(cpu, slack)],
			["memory-limit", levelOf(mem, slack)],
		],
		box.container,
	);
	return { ...load, worst: Math.max(cpu ?? 0, mem ?? 0) };
}

/** The workspace's own limits, by its worst box. */
export function boxLoad(boxes: BoxStats[] | null | undefined, slack = 0): RunnerLoad {
	let worst: (RunnerLoad & { worst: number }) | null = null;
	for (const box of boxes ?? []) {
		const load = oneBox(box, slack);
		if (load.level !== "normal" && (!worst || RANK[load.level] > RANK[worst.level] || (load.level === worst.level && load.worst > worst.worst))) worst = load;
	}
	if (!worst) return NORMAL_LOAD;
	const { worst: _worst, ...load } = worst;
	return load;
}

/** The worse of the machine and the workspace's limits, with the reasons of both. */
export function workspaceLoad(host: HostStats | null | undefined, cpus: number | null | undefined, boxes: BoxStats[] | null | undefined, slack = 0): RunnerLoad {
	return combineLoad(hostLoad(host, cpus, slack), boxLoad(boxes, slack));
}

/** A machine's load and a workspace's limits' load, as one. */
export function combineLoad(machine: RunnerLoad, limits: RunnerLoad): RunnerLoad {
	if (limits.level === "normal") return machine;
	return { level: worseLevel(machine.level, limits.level), reasons: [...machine.reasons, ...limits.reasons], box: limits.box ?? null };
}

/**
 * The next level of a workspace that was at `previous`: it stays flagged
 * until every resource is `LOAD_HYSTERESIS` below its threshold.
 */
export function settleLoad(previous: LoadLevel, measure: (slack: number) => RunnerLoad): RunnerLoad {
	const now = measure(0);
	if (now.level !== "normal" || previous === "normal") return now;
	const held = measure(LOAD_HYSTERESIS);
	return held.level === "normal" ? now : { ...held, level: "high" };
}

/** Whether a load comes from the machine, the workspace's limits, or both. Null when normal. */
export function loadSource(load: RunnerLoad | null | undefined): "machine" | "limits" | "both" | null {
	if (!load || load.level === "normal") return null;
	const limits = load.reasons.some((r) => r === "cpu-limit" || r === "memory-limit");
	const machine = load.reasons.some((r) => r === "cpu" || r === "memory" || r === "disk");
	return limits && machine ? "both" : limits ? "limits" : "machine";
}

const join = (words: string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** A short label for the cause: "High CPU", "Memory nearly full", "At its CPU limit", "High CPU and memory"… Empty when normal. */
export function loadText(load: RunnerLoad | null | undefined): string {
	if (!load || load.level === "normal") return "";
	const parts: string[] = [];
	const machine = load.reasons.filter((r) => r === "cpu" || r === "memory" || r === "disk");
	if (machine.length === 1) parts.push(machine[0] === "cpu" ? "High CPU" : machine[0] === "memory" ? "Memory nearly full" : "Disk nearly full");
	else if (machine.length > 1) parts.push(`High ${join(machine.map((r) => (r === "cpu" ? "CPU" : r)))}`);
	const cpuLimit = load.reasons.includes("cpu-limit");
	const memLimit = load.reasons.includes("memory-limit");
	if (cpuLimit || memLimit) {
		const at = cpuLimit && memLimit ? "At its CPU and memory limits" : cpuLimit ? "At its CPU limit" : "Near its memory limit";
		parts.push(load.box ? `${at} (${load.box})` : at);
	}
	return parts.join(" · ");
}
