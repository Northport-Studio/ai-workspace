import type { HostStats } from "@yard/shared/protocol";
import { readFileSync, statfsSync } from "node:fs";
import { cpus, freemem, loadavg, totalmem } from "node:os";

/** `MemAvailable` of `/proc/meminfo` in bytes: what can be used without swapping, page cache included. Null when the line is missing. */
export function parseMemAvailable(meminfo: string): number | null {
	const m = meminfo.match(/^MemAvailable:\s+(\d+)\s*kB/m);
	return m ? Number(m[1]) * 1024 : null;
}

interface CpuTimes {
	busy: number;
	total: number;
}

function cpuTimes(): CpuTimes {
	let busy = 0;
	let total = 0;
	for (const cpu of cpus()) {
		const t = cpu.times;
		busy += t.user + t.nice + t.sys + t.irq;
		total += t.user + t.nice + t.sys + t.irq + t.idle;
	}
	return { busy, total };
}

/**
 * How busy the runner's machine is: CPU since the previous reading, memory
 * in use, and the disk the workspaces' homes are on. Read from the kernel's
 * own counters, never by running a command, so it costs nothing to send
 * with every pong.
 */
export class HostSampler {
	private last: CpuTimes = cpuTimes();
	/** The load monitor reads more often than the pong: it keeps its own baseline, so neither shortens the other's window. */
	private lastLoad: CpuTimes = cpuTimes();

	constructor(private readonly homeRoot: string) {}

	/** CPU busy since `last`, 0–100; null when the counters have not moved since. */
	private cpuSince(which: "last" | "lastLoad"): number | null {
		const now = cpuTimes();
		const before = this[which];
		const span = now.total - before.total;
		// Two readings too close together share one tick of the counters: say unknown rather than 0%.
		if (span <= 0) return null;
		this[which] = now;
		return Math.min(100, Math.max(0, ((now.busy - before.busy) / span) * 100));
	}

	private memory(): { memUsedBytes: number | null; memTotalBytes: number | null } {
		const memTotalBytes = totalmem() || null;
		let available: number | null = null;
		if (process.platform === "linux") {
			try {
				// `freemem()` leaves out the page cache, which Linux gives back on demand: a machine would always look full.
				available = parseMemAvailable(readFileSync("/proc/meminfo", "utf8"));
			} catch {
				// Fall through to what the OS module says.
			}
		}
		const memUsedBytes = memTotalBytes === null ? null : Math.max(0, memTotalBytes - (available ?? freemem()));
		return { memUsedBytes, memTotalBytes };
	}

	/** What the machine can still give without swapping (`MemAvailable`), in bytes. */
	availableBytes(): number | null {
		const { memUsedBytes, memTotalBytes } = this.memory();
		return memUsedBytes === null || memTotalBytes === null ? null : memTotalBytes - memUsedBytes;
	}

	/** CPU and memory in use, 0–100, for the load monitor. */
	load(): { cpuPercent: number | null; memPercent: number | null } {
		const { memUsedBytes, memTotalBytes } = this.memory();
		return { cpuPercent: this.cpuSince("lastLoad"), memPercent: memUsedBytes !== null && memTotalBytes ? (memUsedBytes / memTotalBytes) * 100 : null };
	}

	sample(): HostStats {
		const cpuPercent = this.cpuSince("last");
		const { memUsedBytes, memTotalBytes } = this.memory();

		let diskUsedBytes: number | null = null;
		let diskTotalBytes: number | null = null;
		try {
			const fs = statfsSync(this.homeRoot);
			// As `df` counts: what is used, of what this user could ever use (root's reserve left out).
			const used = (fs.blocks - fs.bfree) * fs.bsize;
			const total = used + fs.bavail * fs.bsize;
			if (total > 0) [diskUsedBytes, diskTotalBytes] = [used, total];
		} catch {
			// No such directory yet, or a filesystem that does not say.
		}

		const load = process.platform === "win32" ? null : (loadavg()[0] ?? null);
		return { cpuPercent: cpuPercent === null ? null : Math.round(cpuPercent * 10) / 10, load1: load === null ? null : Math.round(load * 100) / 100, memUsedBytes, memTotalBytes, diskUsedBytes, diskTotalBytes };
	}
}
