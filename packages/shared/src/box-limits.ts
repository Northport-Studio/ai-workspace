/**
 * What a box may use: the workspace's limits, a project's own where it overrides them, and the `/dev/shm` default.
 * One place for the runner (`docker run`), the API (the prompt, the small-box line) and the web app (Settings →
 * Resources), so all three agree.
 */
import { memorySize } from "./memory.ts";

/** CPU cores, memory and `/dev/shm` in MB. Null: no limit (CPU, memory) or the default (`/dev/shm`). */
export interface BoxLimits {
	cpus: number | null;
	memoryMb: number | null;
	shmMb: number | null;
}

/** `/dev/shm` of a box nobody set it for: Docker's 64 MB is too small for Chromium and test runners. */
export const DEFAULT_SHM_MB = 1024;

/** Below any of these a box is said to be small (`smallBox`): type checks and browser tests of large repositories struggle. */
export const SMALL_BOX = { memoryMb: 8192, cpus: 4, shmMb: 512 } as const;

/** What a box gets: per field the project's own value, else the workspace's. `/dev/shm` defaults to 1 GB, at most half the memory. */
export function effectiveLimits(workspace: Partial<BoxLimits> | null | undefined, project?: Partial<BoxLimits> | null): { cpus: number | null; memoryMb: number | null; shmMb: number } {
	const cpus = project?.cpus ?? workspace?.cpus ?? null;
	const memoryMb = project?.memoryMb ?? workspace?.memoryMb ?? null;
	const set = project?.shmMb ?? workspace?.shmMb ?? null;
	const shmMb = set ?? (memoryMb ? Math.min(DEFAULT_SHM_MB, Math.max(64, Math.floor(memoryMb / 2))) : DEFAULT_SHM_MB);
	return { cpus, memoryMb, shmMb };
}

/** Whole cores a box can use, for thread pools (`OMP_NUM_THREADS`, `nproc`): at least 1. */
export const wholeCores = (cpus: number) => Math.max(1, Math.floor(cpus));

/**
 * The small parts of a box's limits, in words, or null when it is big enough. `host` stands in for a limit that is not
 * set (the box then has the machine): unknown, it is not called small.
 */
export function smallBox(limits: { cpus: number | null; memoryMb: number | null; shmMb: number }, host?: { cpus: number; memBytes: number } | null): string | null {
	const memoryMb = limits.memoryMb ?? (host ? Math.floor(host.memBytes / 1024 ** 2) : null);
	const cpus = limits.cpus ?? host?.cpus ?? null;
	const small = (memoryMb !== null && memoryMb < SMALL_BOX.memoryMb) || (cpus !== null && cpus < SMALL_BOX.cpus) || limits.shmMb < SMALL_BOX.shmMb;
	if (!small) return null;
	return boxSizeText({ cpus, memoryMb, shmMb: limits.shmMb });
}

/** "4 GB memory, 2 CPUs and 64 MB /dev/shm"; a part that is not known is left out. */
export function boxSizeText(limits: { cpus: number | null; memoryMb: number | null; shmMb: number }): string {
	const parts = [
		limits.memoryMb !== null ? `${memorySize(limits.memoryMb * 1024 ** 2, true)} memory` : null,
		limits.cpus !== null ? `${Number(limits.cpus.toFixed(2))} ${limits.cpus === 1 ? "CPU" : "CPUs"}` : null,
		`${memorySize(limits.shmMb * 1024 ** 2, true)} /dev/shm`,
	].filter((p): p is string => !!p);
	return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]!;
}
