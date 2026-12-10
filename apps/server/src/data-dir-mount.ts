import { existsSync, readFileSync, statSync } from "node:fs";
import type { HostExec } from "./exec.ts";

/** One mount of `/proc/self/mountinfo`: `root` is the folder of the source filesystem, `point` where it is mounted here. */
export interface MountLine {
	root: string;
	point: string;
}

const unescape = (field: string) => field.replace(/\\([0-7]{3})/g, (_, oct: string) => String.fromCharCode(parseInt(oct, 8)));

/** The mounts of this process, from `/proc/self/mountinfo` (fields 4 and 5, with `\040`-style escapes undone). */
export function mountLines(mountinfo: string): MountLine[] {
	return mountinfo
		.split("\n")
		.map((line) => line.split(" "))
		.filter((fields) => !!fields[4])
		.map((fields) => ({ root: unescape(fields[3] ?? ""), point: unescape(fields[4]!) }));
}

/** Mount points of this process, from `/proc/self/mountinfo`. */
export function mountPoints(mountinfo: string): string[] {
	return mountLines(mountinfo).map((m) => m.point);
}

const inside = (path: string, point: string) => path === point || path.startsWith(point === "/" ? "/" : `${point}/`);

/** The mount `path` lives on: the longest mount point that contains it. */
export function mountOf(path: string, points: string[]): string {
	let best = "/";
	for (const point of points) {
		if (inside(path, point) && point.length > best.length) best = point;
	}
	return best;
}

/** A mount of this container as `docker inspect` reports it: `Source` is the path on the host. */
export interface ContainerMount {
	Type?: string;
	Source: string;
	Destination: string;
}

/** Folders the system mounts by itself; never where a data directory goes. */
const SYSTEM = ["/proc", "/sys", "/dev", "/etc", "/run", "/var/run", "/tmp"];
const isSystem = (path: string) => path === "/" || SYSTEM.some((dir) => inside(path, dir));

/** The folder to name in the fix: `/var/lib/yard` when the container shares it, else the first folder it shares at the same path. */
function pickShared(shared: string[]): string | null {
	return shared.find((dir) => dir === "/var/lib/yard") ?? shared[0] ?? null;
}

/**
 * The one message for a data directory boxes cannot see: what RUNNER_DATA_DIR is, what the container does share with
 * the host at the same path (`shared`), and what to set instead. `hostPath` is where the host has the data directory
 * when it is mounted from another path.
 */
export function dataDirProblemMessage(dataDir: string, shared: string | null, hostPath?: string): string {
	const why = hostPath
		? `RUNNER_DATA_DIR is ${dataDir}, but the host has that folder at ${hostPath}, and Docker on the host needs the same path inside and outside this container`
		: shared
			? `RUNNER_DATA_DIR is ${dataDir}, but this container only shares ${shared} with the host`
			: `RUNNER_DATA_DIR is ${dataDir}, but this container shares no folder with the host at the same path`;
	const fix = shared
		? `Remove RUNNER_DATA_DIR to use ${shared}, or set it to a folder inside it such as ${shared === "/" ? "" : shared}/runner-2.`
		: "Mount a folder at the same path on both sides (with the compose file: /var/lib/yard:/var/lib/yard) and set RUNNER_DATA_DIR to it or a folder inside it.";
	return `${why}, so Docker cannot see this computer's files and no workspace can start. ${fix}`;
}

/**
 * Why boxes cannot see `dataDir`, from this container's mounts as the host's Docker reports them, or null when they
 * can. Fine only when the mount holding the data directory has the same path on the host (`Source` = `Destination`).
 */
export function dataDirNotSharedOnHost(dataDir: string, mounts: ContainerMount[], isDir: (path: string) => boolean = () => true): string | null {
	let holder: ContainerMount | null = null;
	for (const m of mounts) {
		if (inside(dataDir, m.Destination) && m.Destination.length > (holder?.Destination.length ?? 0)) holder = m;
	}
	if (holder && holder.Source === holder.Destination) return null;
	const shared = pickShared(mounts.filter((m) => m.Source === m.Destination && !isSystem(m.Destination) && isDir(m.Destination)).map((m) => m.Destination));
	return dataDirProblemMessage(dataDir, shared, holder?.Source);
}

/**
 * The same question from `/proc/self/mountinfo`, when the host's Docker cannot be asked. A data directory on the
 * container's own filesystem (no mount over it) does not exist on the host, and every box fails to start with "not a
 * directory". A bind mount from another host path is not seen here: mountinfo does not say where the host has it.
 */
export function dataDirNotShared(dataDir: string, mountinfo: string, isDir: (path: string) => boolean = () => true): string | null {
	const lines = mountLines(mountinfo);
	if (mountOf(dataDir, lines.map((m) => m.point)) !== "/") return null;
	const shared = pickShared(lines.filter((m) => m.root === m.point && !isSystem(m.point) && isDir(m.point)).map((m) => m.point));
	return dataDirProblemMessage(dataDir, shared);
}

/** This container's id: from the `hostname` file Docker mounts (`/var/lib/docker/containers/<id>/hostname`), else `HOSTNAME`. */
export function ownContainerId(mountinfo: string, hostname = process.env.HOSTNAME): string | null {
	for (const { root } of mountLines(mountinfo)) {
		const found = /\/containers\/([0-9a-f]{64})\/hostname$/.exec(root);
		if (found) return found[1]!;
	}
	return hostname?.trim() || null;
}

/** This process runs in a Docker container (runner-compose.yml, or the runner image from compose.yml's `runner` profile). */
export const inContainer = (): boolean => existsSync("/.dockerenv");

/** This container's id as Docker knows it, or null when `/proc/self/mountinfo` cannot be read and there is no `HOSTNAME`. */
export function readOwnContainerId(): string | null {
	try {
		return ownContainerId(readFileSync("/proc/self/mountinfo", "utf8"));
	} catch {
		return process.env.HOSTNAME?.trim() || null;
	}
}

const isDirectory = (path: string) => {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
};

/** The problem found at start-up, reported to Yard (`capabilities.dataDirProblem`) and refused boxes with. */
let problem: string | null = null;
export const dataDirProblem = (): string | null => problem;
export const setDataDirProblem = (value: string | null): void => {
	problem = value;
};

/**
 * Why boxes cannot see `dataDir` when this process runs in a Docker container, or null. Asks the host's Docker how
 * this container's mounts map; falls back to mountinfo when that is not possible.
 */
export async function checkDataDirShared(dataDir: string, exec: HostExec): Promise<string | null> {
	if (!inContainer()) return null;
	let mountinfo: string;
	try {
		mountinfo = readFileSync("/proc/self/mountinfo", "utf8");
	} catch {
		return null;
	}
	const id = ownContainerId(mountinfo);
	if (id) {
		try {
			const res = await exec(["docker", "inspect", "-f", "{{json .Mounts}}", id], { timeoutMs: 10_000 });
			if (res.code === 0) {
				const mounts = JSON.parse(res.stdout) as ContainerMount[];
				if (Array.isArray(mounts)) return dataDirNotSharedOnHost(dataDir, mounts, isDirectory);
			}
		} catch {
			// Not our container, or no answer: mountinfo below.
		}
	}
	return dataDirNotShared(dataDir, mountinfo, isDirectory);
}
