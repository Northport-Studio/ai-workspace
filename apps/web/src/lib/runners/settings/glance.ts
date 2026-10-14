import type { RunnerQueue } from "../load.svelte.ts";

/** `1.8 TB`, `512 GB`: a disk's size, in the units `df -h` would pick. */
export function diskSize(bytes: number): string {
	if (bytes >= 1024 ** 4) return `${(bytes / 1024 ** 4).toFixed(1)} TB`;
	return `${Math.round(bytes / 1024 ** 3)} GB`;
}

/** The disk the workspaces' homes are on, as a share and a line: "74% of 1.8 TB". Null while the runner does not say. */
export function diskUse(host: RunnerQueue["host"]): { value: number; text: string } | null {
	if (!host || host.diskUsedBytes == null || !host.diskTotalBytes) return null;
	const value = host.diskUsedBytes / host.diskTotalBytes;
	return { value, text: `${Math.round(value * 100)}% of ${diskSize(host.diskTotalBytes)}` };
}

/** CPU or memory against the load gate's threshold: "42% · waits above 85%". */
export function loadUse(percent: number | null | undefined, threshold: number): { value: number | null; text: string } {
	if (percent == null) return { value: null, text: `Not reported · waits above ${threshold}%` };
	return { value: percent / 100, text: `${Math.round(percent)}% · waits above ${threshold}%` };
}

/** Everything on the runner, for the Queue tab's count in the rail; none while it loads or when nothing is there. */
export function queueTotal(queue: RunnerQueue | null): number | undefined {
	if (!queue) return undefined;
	const c = queue.counts;
	return c.running + c.queued + c.held + c.failed || undefined;
}
