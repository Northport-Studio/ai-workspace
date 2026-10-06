import { existsSync, readFileSync } from "node:fs";

/** Mount points of this process, from `/proc/self/mountinfo` (field 5, with `\040`-style escapes undone). */
export function mountPoints(mountinfo: string): string[] {
	return mountinfo
		.split("\n")
		.map((line) => line.split(" ")[4])
		.filter((point): point is string => !!point)
		.map((point) => point.replace(/\\([0-7]{3})/g, (_, oct: string) => String.fromCharCode(parseInt(oct, 8))));
}

/** The mount `path` lives on: the longest mount point that contains it. */
export function mountOf(path: string, points: string[]): string {
	let best = "/";
	for (const point of points) {
		if ((path === point || path.startsWith(point === "/" ? "/" : `${point}/`)) && point.length > best.length) best = point;
	}
	return best;
}

/**
 * Why boxes cannot see `dataDir`, or null when they can (or this is not a container). A runner in a container starts
 * boxes through the host's Docker, which resolves their mounts on the host: a data directory on the container's own
 * filesystem (no volume over it) does not exist there, and every box fails to start with "not a directory".
 */
export function dataDirNotShared(dataDir: string, mountinfo: string): string | null {
	if (mountOf(dataDir, mountPoints(mountinfo)) !== "/") return null;
	return `${dataDir} is inside this runner's container, not on a volume: Docker on the host cannot see it, so no workspace or sign-in box can start. Mount it at the same path inside and outside the container, or set RUNNER_DATA_DIR to a folder under a volume that is (with the compose file: /var/lib/yard/<name>).`;
}

/** `dataDirNotShared` for this process, when it runs in a Docker container. */
export function checkDataDirShared(dataDir: string): string | null {
	if (!existsSync("/.dockerenv")) return null;
	try {
		return dataDirNotShared(dataDir, readFileSync("/proc/self/mountinfo", "utf8"));
	} catch {
		return null;
	}
}
