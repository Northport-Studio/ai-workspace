import type { BoxStats } from "@yard/shared/protocol";
import type { BoxDriver, BoxSpec } from "./box/driver.ts";
import { runInBox } from "./box/driver.ts";
import { containerName } from "./box/docker.ts";
import { type DockerEngine, type DockerStatsRow, dockerEngine } from "./box/engine.ts";
import type { HostExec } from "./exec.ts";
import { ARCHIVED_DIR } from "./fs/layout.ts";
import { log } from "./log.ts";

/**
 * What a workspace's boxes use, as Docker measures it, and how much disk
 * its directories take. Without containers (the process driver) only the
 * disk numbers exist: there is no boundary to measure a workspace's CPU or
 * memory at.
 */
export interface BoxUsage {
	container: string | null;
	running: boolean;
	cpuPercent: number | null;
	memBytes: number | null;
	memLimitBytes: number | null;
	netRxBytes: number | null;
	netTxBytes: number | null;
	pids: number | null;
	/** Cgroup `memory.peak`: the most it used since it started. */
	memPeakBytes: number | null;
}

const UNITS: Record<string, number> = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 };

/** `12.5MiB`, `1.2kB`, `3GB` → bytes. Null for anything else. */
export function parseSize(text: string): number | null {
	const m = text.trim().match(/^([\d.]+)\s*([a-zA-Z]+)$/);
	const unit = m ? UNITS[m[2]!.toLowerCase()] : undefined;
	return m && unit ? Math.round(Number(m[1]) * unit) : null;
}

/** One line of `docker stats --no-stream --format '{{json .}}'`. */
export function parseDockerStats(line: string): DockerStatsRow | null {
	let row: Record<string, string>;
	try {
		row = JSON.parse(line) as Record<string, string>;
	} catch {
		return null;
	}
	if (typeof row.Name !== "string") return null;
	const pair = (value: string | undefined) => (value ?? "").split("/").map((part) => parseSize(part));
	const [mem, limit] = pair(row.MemUsage);
	const [rx, tx] = pair(row.NetIO);
	const cpu = Number.parseFloat(String(row.CPUPerc ?? ""));
	const pids = Number.parseInt(String(row.PIDs ?? ""), 10);
	return { name: row.Name, cpuPercent: Number.isFinite(cpu) ? cpu : null, memBytes: mem ?? null, memLimitBytes: limit ?? null, netRxBytes: rx ?? null, netTxBytes: tx ?? null, pids: Number.isFinite(pids) ? pids : null };
}

/**
 * Docker's numbers for the running containers among `names`: over the Engine API's socket when it answers, else one
 * `docker stats` (a remote Docker host, Podman without its socket). Throws when Docker cannot be asked.
 */
async function readStats(exec: HostExec, engine: DockerEngine | null, names: string[]): Promise<DockerStatsRow[]> {
	if (engine && (await engine.reachable())) return engine.stats(names);
	const res = await exec(["docker", "stats", "--no-stream", "--format", "{{json .}}"], { timeoutMs: 20_000 });
	if (res.code !== 0) throw new Error(res.stderr.trim() || `exit ${res.code}`);
	const wanted = new Set(names);
	return res.stdout.split("\n").flatMap((line) => {
		const row = parseDockerStats(line);
		return row && wanted.has(row.name) ? [row] : [];
	});
}

export async function boxUsage(driver: BoxDriver, exec: HostExec, specs: BoxSpec[], engine: DockerEngine | null = dockerEngine()): Promise<{ supported: boolean; boxes: BoxUsage[] }> {
	const idle = (spec: BoxSpec, running: boolean): BoxUsage => ({ container: spec.container, running, cpuPercent: null, memBytes: null, memLimitBytes: null, netRxBytes: null, netTxBytes: null, pids: null, memPeakBytes: null });
	if (driver.name !== "docker") return { supported: false, boxes: await Promise.all(specs.map(async (spec) => idle(spec, await driver.running(spec.id)))) };
	const names = new Map(specs.map((spec) => [containerName(spec.id), spec]));
	// Only running containers are listed; a name that is not running is simply absent.
	const rows = await readStats(exec, engine, [...names.keys()]).catch(() => null);
	const measured = new Map((rows ?? []).map((row) => [row.name, row]));
	// The peak is the cgroup's own; read in the running boxes only, all at once.
	const peaks = new Map(await Promise.all(specs.filter((spec) => measured.has(containerName(spec.id))).map(async (spec) => [spec.id, (await driver.memory(spec).catch(() => null))?.peakBytes ?? null] as const)));
	return {
		supported: rows !== null,
		boxes: specs.map((spec) => {
			const row = measured.get(containerName(spec.id));
			if (!row) return idle(spec, false);
			const { name: _name, ...numbers } = row;
			return { container: spec.container, running: true, ...numbers, memPeakBytes: peaks.get(spec.id) ?? null };
		}),
	};
}

/** How often the running boxes are measured against their workspaces' limits. */
export const BOX_LOAD_EVERY_MS = 30_000;

/**
 * Measures every running box against its workspace's limits, in the
 * background: one reading of Docker's stats for all of them every 30 s (`readStats`), and none while
 * no box runs or without Docker. The pong only reads `latest`, so it never
 * waits for Docker.
 */
export class BoxLoadSampler {
	/** By workspace id. Empty until the first reading, and whenever nothing could be measured. */
	latest: Record<string, BoxStats[]> = {};
	private timer: ReturnType<typeof setInterval> | null = null;
	private sampling = false;
	private failing = false;

	constructor(
		private readonly options: {
			driver: Pick<BoxDriver, "name">;
			exec: HostExec;
			running: () => BoxSpec[];
			limitsOf: (workspaceId: string) => { cpus: number | null; memoryMb: number | null } | null;
			everyMs?: number;
			/** Unset: the Engine API at the CLI's socket. Null: always `docker stats`. */
			engine?: DockerEngine | null;
		},
	) {}

	start(): void {
		if (this.timer || this.options.driver.name !== "docker") return;
		this.timer = setInterval(() => void this.sample(), this.options.everyMs ?? BOX_LOAD_EVERY_MS);
		this.timer.unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}

	/** One reading. Public for tests; the timer calls it. */
	async sample(): Promise<void> {
		if (this.sampling || this.options.driver.name !== "docker") return;
		const running = this.options.running();
		if (running.length === 0) {
			this.latest = {};
			return;
		}
		this.sampling = true;
		try {
			const known = new Map(running.map((spec) => [containerName(spec.id), spec]));
			// Only this runner's own boxes: another runner on the same machine has `yard-ws-…` containers too.
			const rows = await readStats(this.options.exec, this.options.engine === undefined ? dockerEngine() : this.options.engine, [...known.keys()]);
			const next: Record<string, BoxStats[]> = {};
			for (const row of rows) {
				const box = known.get(row.name)!;
				const limits = this.options.limitsOf(box.workspaceId);
				// Without a memory limit Docker reports the machine's RAM, which the machine's own check already covers.
				(next[box.workspaceId] ??= []).push({
					container: box.container,
					cpuPercent: row.cpuPercent,
					cpuLimit: limits?.cpus ?? null,
					memBytes: row.memBytes,
					memLimitBytes: limits?.memoryMb ? row.memLimitBytes : null,
				});
			}
			this.latest = next;
			if (this.failing) log.info("box_stats_recovered", {});
			this.failing = false;
		} catch (err) {
			this.latest = {};
			if (!this.failing) log.warn("box_stats_failed", { error: err instanceof Error ? err.message : String(err), note: "workspaces are only checked against the machine until docker stats answers" });
			this.failing = true;
		} finally {
			this.sampling = false;
		}
	}
}

/** `name, util %, used MiB, total MiB` per GPU. */
export function parseGpu(csv: string): { name: string; utilPercent: number; memUsedBytes: number; memTotalBytes: number }[] {
	return csv
		.split("\n")
		.map((line) => line.split(",").map((cell) => cell.trim()))
		.filter((cells) => cells.length === 4 && cells[0])
		.map(([name, util, used, total]) => ({ name: name!, utilPercent: Number(util) || 0, memUsedBytes: (Number(used) || 0) * 1024 ** 2, memTotalBytes: (Number(total) || 0) * 1024 ** 2 }));
}

/**
 * Sizes of the workspace's directories, measured inside its box (as the
 * workspace user, so nothing outside the home is reachable): the whole
 * home, the reference clones, the archive, and each project.
 */
export async function diskUsage(
	driver: BoxDriver,
	spec: BoxSpec,
	home: string,
	projects: string[],
): Promise<{ totalBytes: number; workspaceBytes: number; reposBytes: number; archivedBytes: number; projects: { slug: string; bytes: number }[]; archived: { slug: string; bytes: number }[] }> {
	const targets = [".", "repos", ARCHIVED_DIR, ...projects];
	// One `du` per target so a missing directory costs nothing; `-k` is the same on GNU and BusyBox.
	// Then each closed project, found by listing the archive.
	const script = `cd "$1" || exit 0; shift; for d in "$@" ${ARCHIVED_DIR}/*; do if [ -e "$d" ]; then printf "%s\\t%s\\n" "$(du -sk "$d" 2>/dev/null | cut -f1)" "$d"; fi; done`;
	const res = await runInBox(driver, spec, ["sh", "-c", script, "sh", home, ...targets], { timeoutMs: 60_000 });
	const sizes = new Map<string, number>();
	for (const line of res.stdout.split("\n")) {
		const tab = line.indexOf("\t");
		if (tab > 0) sizes.set(line.slice(tab + 1), (Number(line.slice(0, tab)) || 0) * 1024);
	}
	const total = sizes.get(".") ?? 0;
	const repos = sizes.get("repos") ?? 0;
	const archived = sizes.get(ARCHIVED_DIR) ?? 0;
	const perProject = projects.map((slug) => ({ slug, bytes: sizes.get(slug) ?? 0 }));
	const inProjects = perProject.reduce((sum, p) => sum + p.bytes, 0);
	const closed = [...sizes.entries()].filter(([path]) => path.startsWith(`${ARCHIVED_DIR}/`)).map(([path, bytes]) => ({ slug: path.slice(ARCHIVED_DIR.length + 1), bytes }));
	return { totalBytes: total, workspaceBytes: Math.max(0, total - repos - archived - inProjects), reposBytes: repos, archivedBytes: archived, projects: perProject, archived: closed };
}

export interface BoxProcess {
	pid: number;
	user: string;
	elapsed: string;
	rssBytes: number;
	command: string;
}

/** `ps -eo pid=,user=,etime=,rss=,args=` output. */
export function parseProcesses(text: string): BoxProcess[] {
	const out: BoxProcess[] = [];
	for (const line of text.split("\n")) {
		const m = line.trim().match(/^(\d+)\s+(\S+)\s+(\S+)\s+(\d+)\s+(.+)$/);
		if (!m) continue;
		out.push({ pid: Number(m[1]), user: m[2]!, elapsed: m[3]!, rssBytes: Number(m[4]) * 1024, command: m[5]!.slice(0, 300) });
	}
	return out;
}

/** What `ps` itself and the box's idle process look like: not worth listing, and not to be killed. */
const PLUMBING = /^(ps -eo|sleep infinity$|\/sbin\/docker-init|docker-init|tini)/;

export async function boxProcesses(driver: BoxDriver, spec: BoxSpec): Promise<{ supported: boolean; processes: BoxProcess[] }> {
	// Without a container there is no "inside": the list would be the machine's own processes.
	if (driver.name !== "docker") return { supported: false, processes: [] };
	const res = await runInBox(driver, spec, ["ps", "-eo", "pid=,user=,etime=,rss=,args="], { timeoutMs: 15_000 });
	if (res.code !== 0) return { supported: false, processes: [] };
	return { supported: true, processes: parseProcesses(res.stdout).filter((p) => p.pid !== 1 && !PLUMBING.test(p.command)) };
}
