import { QuotaError, type QuotaLedger } from "../quota.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type BoxLimits, effectiveLimits, isValidContainerSlug, wholeCores } from "@yard/shared";
import type { LoadPolicy, LoadState, StoppedBy, WorkspaceAccount } from "@yard/shared/protocol";
import { RpcError } from "../rpc.ts";
import { orgRoot, type RunnerConfig } from "../config.ts";
import { log } from "../log.ts";
import { stateFile, type StateFile } from "../state.ts";
import { containerDir, userHomeDir } from "../fs/layout.ts";
import { boxHome } from "./docker.ts";
import { type DockerSidecars, workspaceNetwork } from "./docker-sidecar.ts";
import { asMember, type BoxDriver, type BoxMember, type BoxSpec } from "./driver.ts";
import { type KillReason, recordKill } from "./kills.ts";
import { membersDirOf } from "../posix/accounts.ts";

const SEEN_RUNNING_MS = 10_000;
/** How long after the runner stopped or removed a box its container ending counts as expected (`expectsEnd`). */
const EXPECTED_END_MS = 2 * 60_000;
/** A box used this recently is not paused under load: the chat it serves is most likely about to send its next turn. */
const PAUSE_GRACE_MS = 60_000;

/** Who stopped a box that is down, and whether the runner starts it again by itself once load is back to normal. */
interface Stopped {
	by: StoppedBy;
	/** Paused under load: started again when load is `ok`. Never set for a box a person stopped. */
	paused: boolean;
}

/** What `box.status` says besides running: who stopped it, and why it started. */
/** What holds a box (`BoxManager.hold`): an agent turn, a terminal (`cli`), work left in the background, a screenshot, an export or import of files. */
export type HoldWork = { kind: "turn" | "cli" | "background" | "screenshot" | "export"; workspaceId?: string; container?: string | null; turnId?: string };

export interface BoxStatusInfo {
	stoppedBy?: StoppedBy | null;
	paused?: boolean;
	restarted?: boolean;
}

type StoredLimits = { cpus: number | null; memoryMb: number | null; shmMb?: number | null };

/** A box's ceilings as `docker run` takes them. Memory and swap are capped together, so a box over its limit slows down or loses a process; the machine does not start swapping for it. */
function limitsFor(limits: { cpus: number | null; memoryMb: number | null; shmMb: number }): BoxSpec["limits"] {
	return { ...(limits.cpus ? { cpus: String(limits.cpus) } : {}), ...(limits.memoryMb ? { memory: `${Math.floor(limits.memoryMb)}m` } : {}), shm: `${Math.floor(limits.shmMb)}m` };
}

/**
 * What the box tells its tools about its size: `nproc` and `free` report the machine, not the box. `YARD_*` say it
 * plainly; GNU `nproc`, OpenMP and libuv read the thread counts.
 */
export function limitsEnv(limits: { cpus: number | null; memoryMb: number | null; shmMb: number }): Record<string, string> {
	const env: Record<string, string> = { YARD_SHM_MB: String(Math.floor(limits.shmMb)) };
	if (limits.cpus) Object.assign(env, { YARD_CPUS: String(limits.cpus), OMP_NUM_THREADS: String(wholeCores(limits.cpus)), UV_THREADPOOL_SIZE: String(Math.max(4, wholeCores(limits.cpus))) });
	if (limits.memoryMb) env.YARD_MEMORY_MB = String(Math.floor(limits.memoryMb));
	return env;
}

/** Where LXCFS keeps its `/proc` files on this machine, when it runs here. */
export const LXCFS_DIR = "/var/lib/lxcfs";
export const lxcfsAvailable = (dir = LXCFS_DIR) => existsSync(join(dir, "proc"));

/**
 * Package managers keep their caches in the persistent `$HOME` (`.yard/userhome`, shared by every box of the
 * workspace and taken along when it moves), under `.cache`, where the box sees them. pnpm 10+ reads
 * `pnpm_config_store_dir`; older ones the npm-style name. Cargo's registry and `cargo install` go to `$HOME/.cargo`:
 * the image's own CARGO_HOME (`/opt/rust/cargo`) is read-only to the box's user, and its rustup proxies are on PATH
 * through `/usr/local/bin`, so they need nothing from CARGO_HOME.
 */
export function cacheEnv(home: string): Record<string, string> {
	return { BUN_INSTALL_CACHE_DIR: `${home}/.cache/bun`, npm_config_cache: `${home}/.cache/npm`, pnpm_config_store_dir: `${home}/.cache/pnpm`, npm_config_store_dir: `${home}/.cache/pnpm`, PNPM_STORE_DIR: `${home}/.cache/pnpm`, CARGO_HOME: `${home}/.cargo` };
}

export const workspaceBoxId = (workspaceId: string) => `ws-${workspaceId}`;
export const containerBoxId = (workspaceId: string, slug: string) => `ctr-${workspaceId}-${slug}`;

/**
 * Starts boxes on demand and stops them after a period with no activity.
 * `spec()` is pure, so callers can build a spec to exec into without
 * touching Docker; `ensure()` makes sure it is running.
 */
/** `2048m` / `2g` as MB; 0 when unset. */
function parseMemoryMb(memory: string | undefined): number {
	const m = /^(\d+(?:\.\d+)?)([kmg]?)b?$/i.exec(memory ?? "");
	if (!m) return 0;
	const n = Number(m[1]);
	const unit = m[2]!.toLowerCase();
	return unit === "g" ? n * 1024 : unit === "k" ? n / 1024 : n;
}

export class BoxManager {
	private readonly lastUsed = new Map<string, number>();
	private readonly busy = new Map<string, number>();
	/** Each hold with what it is, by a number of its own: `busyWork`. */
	private readonly holds = new Map<number, { work: HoldWork; since: number }>();
	private holdSeq = 0;
	/** When each box was last confirmed running. Forgotten when the runner stops or removes it. */
	private readonly seenRunning = new Map<string, number>();
	private readonly starting = new Map<string, Promise<void>>();
	private readonly specs = new Map<string, BoxSpec>();
	private sweeper: ReturnType<typeof setInterval> | null = null;
	/** Boxes the runner stopped or removed, and when: their containers ending is expected. */
	private readonly expectedEnds = new Map<string, number>();
	/**
	 * Whether work still runs in a box although nothing holds it: a check (`yard run`) or a process a turn left, in the
	 * moment between a turn letting go and its leftovers being watched. Such a box is not stopped for idleness or load.
	 */
	hasWork: (spec: BoxSpec) => Promise<boolean> = async () => false;
	onStatus?: (spec: BoxSpec, running: boolean, info?: BoxStatusInfo) => void;
	/** Called (on a later tick) when the last hold is released and nothing holds a box any more: a waiting update installs then. */
	onIdle?: () => void;
	/**
	 * Which workspaces asked for the GPU. Kept on disk so a box restarted after an idle stop comes back the same.
	 * `stopped`: who stopped each box that is down, so a box a person stopped is never started again by the runner.
	 */
	private readonly prefs: StateFile<{ gpu: Record<string, boolean>; docker?: Record<string, boolean>; kvm?: Record<string, boolean>; limits?: Record<string, StoredLimits>; projectLimits?: Record<string, Record<string, BoxLimits>>; hostnames?: Record<string, string>; stopped?: Record<string, Stopped> }>;
	/** While many turns wait: how soon (minutes) a box whose turn ended is stopped, instead of `boxIdleMinutes`. Null: the usual. */
	busyIdle: () => number | null = () => null;
	private balancing = false;
	/** A box used this recently is not paused (tests shorten it). */
	pauseGraceMs = PAUSE_GRACE_MS;
	/** Set once the machine's capabilities are known; without a usable GPU the preference is ignored. */
	gpuAvailable = false;
	/** The host's LXCFS directory when it has one (Docker driver only): boxes then see their own CPUs and memory in `/proc`. */
	lxcfsDir: string | undefined;
	/** Set once the machine's capabilities are known: Docker has the Sysbox runtime, so workspaces may have a Docker sidecar. */
	dockerAvailable = false;
	/** Set once the machine's capabilities are known: the group of `/dev/kvm` when Docker can hand it to boxes, else null. */
	kvmGid: number | null = null;
	/** The org's quota ledger, when it has limits: a start that would pass one is refused before Docker is asked. */
	quota?: QuotaLedger;
	/** The workspace's member uids known here (`PosixAccounts.membersOf`): every box spec names them as its peers. */
	members?: (workspaceId: string) => BoxMember[];
	/** Runs once a box is up: the shared-files migration of a workspace made before member uids (`Runner.migrateShared`). */
	afterStart?: (spec: BoxSpec) => Promise<void>;
	/** The workspaces' Docker sidecars (Docker driver only). */
	sidecars: DockerSidecars | undefined;

	constructor(
		private readonly config: Pick<RunnerConfig, "dataDir" | "orgDir" | "boxIdleMinutes"> & Partial<Pick<RunnerConfig, "shareHostDisplay">>,
		readonly driver: BoxDriver,
	) {
		this.prefs = stateFile(join(orgRoot(config), "state"), "boxes", { gpu: {} });
		this.lxcfsDir = driver.name === "docker" && lxcfsAvailable() ? LXCFS_DIR : undefined;
	}

	/** Records whether a workspace's boxes get Docker (through its sidecar). Returns true when that changed. */
	setDocker(workspaceId: string, on: boolean): boolean {
		if (!!this.prefs.get().docker?.[workspaceId] === on) return false;
		this.prefs.update((v) => {
			v.docker ??= {};
			if (on) v.docker[workspaceId] = true;
			else delete v.docker[workspaceId];
		});
		return true;
	}

	/** Whether a workspace's boxes get Docker: asked for, and possible on this machine. */
	dockerFor(workspaceId: string): boolean {
		return !!this.sidecars && this.dockerAvailable && !!this.prefs.get().docker?.[workspaceId];
	}

	/** Records whether a workspace's boxes get `/dev/kvm`. Returns true when that changed. */
	setKvm(workspaceId: string, on: boolean): boolean {
		if (!!this.prefs.get().kvm?.[workspaceId] === on) return false;
		this.prefs.update((v) => {
			v.kvm ??= {};
			if (on) v.kvm[workspaceId] = true;
			else delete v.kvm[workspaceId];
		});
		return true;
	}

	/** Records whether a workspace's boxes get the GPU. Returns true when that changed. */
	setGpu(workspaceId: string, on: boolean): boolean {
		if (!!this.prefs.get().gpu[workspaceId] === on) return false;
		this.prefs.update((v) => {
			if (on) v.gpu[workspaceId] = true;
			else delete v.gpu[workspaceId];
		});
		return true;
	}

	/**
	 * Records what each of a workspace's boxes may use at most (the workspace's, and projects' own), and what they
	 * call themselves. Returns what a running box was started with that has changed: everything (`all`), or only the
	 * boxes of some projects.
	 */
	setShape(workspaceId: string, shape: { limits?: { cpus: number | null; memoryMb: number | null; shmMb?: number | null }; projects?: Record<string, BoxLimits>; hostname?: string }): { all: boolean; projects: string[] } {
		const current = this.prefs.get();
		const was = current.limits?.[workspaceId] ?? { cpus: null, memoryMb: null, shmMb: null };
		// A runner that does not send `/dev/shm` leaves it as it was.
		const next = shape.limits ? { cpus: shape.limits.cpus, memoryMb: shape.limits.memoryMb, shmMb: shape.limits.shmMb === undefined ? (was.shmMb ?? null) : shape.limits.shmMb } : null;
		const limitsChanged = !!next && (next.cpus !== was.cpus || next.memoryMb !== was.memoryMb || next.shmMb !== (was.shmMb ?? null));
		const hostChanged = !!shape.hostname && current.hostnames?.[workspaceId] !== shape.hostname;
		const wasProjects = current.projectLimits?.[workspaceId] ?? {};
		const same = (a: BoxLimits | undefined, b: BoxLimits | undefined) => (a?.cpus ?? null) === (b?.cpus ?? null) && (a?.memoryMb ?? null) === (b?.memoryMb ?? null) && (a?.shmMb ?? null) === (b?.shmMb ?? null);
		const projects = shape.projects ? [...new Set([...Object.keys(wasProjects), ...Object.keys(shape.projects)])].filter((slug) => !same(wasProjects[slug], shape.projects![slug])) : [];
		if (!limitsChanged && !hostChanged && !projects.length) return { all: false, projects: [] };
		// A resize that would take the org past its CPU or memory total is refused before it is saved.
		if (limitsChanged && next && this.quota) {
			try {
				this.quota.checkResize(workspaceId, next.cpus, next.memoryMb);
			} catch (err) {
				if (err instanceof QuotaError) throw new RpcError("quota_exceeded", err.message);
				throw err;
			}
		}
		this.prefs.update((v) => {
			if (limitsChanged) {
				v.limits ??= {};
				if (next!.cpus === null && next!.memoryMb === null && next!.shmMb === null) delete v.limits[workspaceId];
				else v.limits[workspaceId] = next!;
			}
			if (hostChanged) {
				v.hostnames ??= {};
				v.hostnames[workspaceId] = shape.hostname!;
			}
			if (projects.length) {
				v.projectLimits ??= {};
				const kept = Object.fromEntries(Object.entries(shape.projects!).filter(([slug, l]) => isValidContainerSlug(slug) && (l.cpus !== null || l.memoryMb !== null || l.shmMb !== null)));
				if (Object.keys(kept).length) v.projectLimits[workspaceId] = kept;
				else delete v.projectLimits[workspaceId];
			}
		});
		return { all: limitsChanged || hostChanged, projects };
	}

	/** The CPU and memory a workspace's boxes may use, as stored; null when it has no limits. */
	limitsOf(workspaceId: string): { cpus: number | null; memoryMb: number | null } | null {
		const limits = this.prefs.get().limits?.[workspaceId];
		return limits ? { cpus: limits.cpus, memoryMb: limits.memoryMb } : null;
	}

	/** What one box gets: its project's own limits over the workspace's, and `/dev/shm`. */
	effectiveLimitsOf(workspaceId: string, container: string | null): { cpus: number | null; memoryMb: number | null; shmMb: number } {
		const prefs = this.prefs.get();
		return effectiveLimits(prefs.limits?.[workspaceId] ?? null, container ? (prefs.projectLimits?.[workspaceId]?.[container] ?? null) : null);
	}

	/** The boxes this runner started or found running, and has not stopped since. */
	runningSpecs(): BoxSpec[] {
		return [...this.seenRunning.keys()].map((id) => this.specs.get(id)).filter((s): s is BoxSpec => !!s);
	}

	/** Every spec this manager has handed out for a workspace: its own box and its projects'. */
	specsOf(workspaceId: string): BoxSpec[] {
		return [...this.specs.values()].filter((s) => s.workspaceId === workspaceId);
	}

	/** Stops the boxes of some of a workspace's projects (their limits changed); each starts again when next needed. Boxes in use are left alone. */
	async stopProjects(workspaceId: string, slugs: string[]): Promise<void> {
		for (const slug of slugs) {
			if (!isValidContainerSlug(slug)) continue;
			const id = containerBoxId(workspaceId, slug);
			if ((this.busy.get(id) ?? 0) > 0 || !(await this.driver.running(id).catch(() => false))) continue;
			await this.stop(id, { by: "system", reason: "box_replaced" }).catch((err) => log.warn("box_stop_failed", { boxId: id, error: String(err) }));
		}
	}

	/** Stops every running box of a workspace; each starts again, with current settings, when next needed. Boxes in use are left alone unless `force`. */
	async stopWorkspace(workspaceId: string, force = false, by: StoppedBy = "system"): Promise<{ stopped: number; skipped: number }> {
		let stopped = 0;
		let skipped = 0;
		for (const spec of [...this.specs.values()].filter((s) => s.workspaceId === workspaceId)) {
			if (!force && (this.busy.get(spec.id) ?? 0) > 0) {
				skipped++;
				continue;
			}
			if (!(await this.driver.running(spec.id).catch(() => false))) {
				// Already down (idle, or paused under load): a person stopping it still means it stays down.
				if (by === "user") this.recordStop(spec.id, { by, paused: false });
				continue;
			}
			await this.stop(spec.id, { by }).then(
				() => stopped++,
				(err) => log.warn("box_stop_failed", { boxId: spec.id, error: String(err) }),
			);
		}
		return { stopped, skipped };
	}

	spec(account: WorkspaceAccount, container: string | null, options: { gpu?: boolean; kvm?: boolean } = {}): BoxSpec {
		// The slug becomes a directory under the home and part of a container name: checked here, whoever asks.
		if (container !== null && !isValidContainerSlug(container)) throw new RpcError("invalid_container", "invalid container");
		const id = container ? containerBoxId(account.workspaceId, container) : workspaceBoxId(account.workspaceId);
		const limits = this.effectiveLimitsOf(account.workspaceId, container);
		const kvm = this.kvmGid !== null && (options.kvm ?? !!this.prefs.get().kvm?.[account.workspaceId]) ? { gid: this.kvmGid } : undefined;
		const docker = this.dockerFor(account.workspaceId) ? { socketDir: this.sidecars!.paths(account.workspaceId).socketDir, network: workspaceNetwork(account.workspaceId) } : undefined;
		return {
			id,
			kind: container ? "container" : "workspace",
			workspaceId: account.workspaceId,
			container,
			user: account.user,
			group: account.group,
			uid: account.uid,
			gid: account.gid,
			home: account.home,
			// A project's own directory: `<slug>/` on v1, its item bundle on layout v2 (its worktrees are under `.yard/worktrees/`).
			workdir: container ? containerDir(account, container) : account.home,
			runDir: join(orgRoot(this.config), "run", id),
			membersDir: membersDirOf(account.home),
			peers: this.members?.(account.workspaceId) ?? [],
			gpu: this.gpuAvailable && (options.gpu ?? !!this.prefs.get().gpu[account.workspaceId]),
			hostDisplay: this.config.shareHostDisplay && process.env.DISPLAY ? process.env.DISPLAY : undefined,
			env: { YARD_WORKSPACE: account.workspaceId, ...(container ? { YARD_CONTAINER: container } : {}), ...cacheEnv(this.driver.name === "docker" ? boxHome(account) : join(account.home, userHomeDir(account.home))), ...limitsEnv(limits) },
			hostname: this.prefs.get().hostnames?.[account.workspaceId],
			limits: limitsFor(limits),
			...(this.lxcfsDir ? { lxcfs: this.lxcfsDir } : {}),
			...(docker ? { docker } : {}),
			...(kvm ? { kvm } : {}),
		};
	}

	/** Makes sure the box is running. Concurrent callers share one start. `restart`: the runner starting a box it paused. */
	async ensure(spec: BoxSpec, restart = false): Promise<BoxSpec> {
		// Remembered as the box itself: whatever runs on it later (watchers, idle stops) runs as the workspace user.
		this.specs.set(spec.id, asMember(spec, null));
		this.lastUsed.set(spec.id, Date.now());
		// Seen running a moment ago: asking Docker again before every command makes each one noticeably slower.
		if (Date.now() - (this.seenRunning.get(spec.id) ?? 0) < SEEN_RUNNING_MS) return spec;
		let starting = this.starting.get(spec.id);
		if (!starting) {
			starting = (async () => {
				const wasRunning = await this.driver.running(spec.id);
				if (this.quota) {
					try {
						this.quota.admit(`box:${spec.id}`, { kind: "box", cpu: Number(spec.limits.cpus) || 0, memoryMb: parseMemoryMb(spec.limits.memory), tag: spec.workspaceId });
					} catch (err) {
						if (err instanceof QuotaError) throw new RpcError("quota_exceeded", err.message);
						throw err;
					}
				}
				// The sidecar (and the network the box joins) first; it holds the workspace's own ceilings, not a project's.
				if (spec.docker && this.sidecars) await this.sidecars.ensure({ workspaceId: spec.workspaceId, gid: spec.gid, limits: limitsFor(this.effectiveLimitsOf(spec.workspaceId, null)) });
				await this.driver.ensure(spec);
				await this.afterStart?.(spec);
				// Something needed it (a turn, a terminal): whoever stopped it, it runs now.
				const was = this.prefs.get().stopped?.[spec.id];
				if (was) this.prefs.update((v) => void delete v.stopped?.[spec.id]);
				if (!wasRunning) this.onStatus?.(spec, true, { restarted: !!restart && !!was?.paused });
				this.seenRunning.set(spec.id, Date.now());
			})().finally(() => this.starting.delete(spec.id));
			this.starting.set(spec.id, starting);
		}
		await starting;
		return spec;
	}

	/** Every spec handed out since the runner started, running or not. */
	knownSpecs(): BoxSpec[] {
		return [...this.specs.values()];
	}

	/** Whether a terminal or an agent turn holds this box now. */
	isBusy(boxId: string): boolean {
		return (this.busy.get(boxId) ?? 0) > 0;
	}

	/** True while any box is held by a terminal or an agent turn. */
	anyBusy(): boolean {
		for (const count of this.busy.values()) if (count > 0) return true;
		return false;
	}

	touch(boxId: string): void {
		this.lastUsed.set(boxId, Date.now());
	}

	/**
	 * Marks the box as in use (a terminal, an agent turn) so the idle sweeper leaves it alone. `work` says what holds it,
	 * for `busyWork`: what an update would stop.
	 */
	hold(boxId: string, work: HoldWork = { kind: "export" }): () => void {
		this.busy.set(boxId, (this.busy.get(boxId) ?? 0) + 1);
		const id = ++this.holdSeq;
		this.holds.set(id, { work, since: Date.now() });
		let released = false;
		return () => {
			if (released) return;
			released = true;
			this.holds.delete(id);
			this.busy.set(boxId, Math.max(0, (this.busy.get(boxId) ?? 1) - 1));
			this.touch(boxId);
			// Not from inside the release: whoever released it may still be cleaning up.
			if (this.onIdle && !this.anyBusy()) setTimeout(() => this.onIdle?.(), 0);
		};
	}

	/** What holds a box now, oldest first: what a runner update stops. */
	busyWork(): (HoldWork & { since: string })[] {
		return [...this.holds.values()].sort((a, b) => a.since - b.since).map(({ work, since }) => ({ ...work, since: new Date(since).toISOString() }));
	}

	/** Who stopped this box, while it is down; null when it runs or nobody recorded it. */
	stoppedBy(boxId: string): StoppedBy | null {
		return this.prefs.get().stopped?.[boxId]?.by ?? null;
	}

	private recordStop(boxId: string, stopped: Stopped): void {
		this.prefs.update((v) => {
			v.stopped ??= {};
			// A person's stop is never turned into the runner's: the box stays down until someone needs it.
			if (v.stopped[boxId]?.by === "user" && stopped.by !== "user") return;
			v.stopped[boxId] = stopped;
		});
	}

	/** A person stopped this box's work: a box that is down stays down (never restarted by the runner); a running one is left alone. */
	async userStopped(boxId: string): Promise<void> {
		if (await this.driver.running(boxId).catch(() => false)) return;
		this.recordStop(boxId, { by: "user", paused: false });
	}

	async stop(boxId: string, options: { by?: StoppedBy; paused?: boolean; reason?: KillReason } = {}): Promise<void> {
		this.seenRunning.delete(boxId);
		this.ending(boxId, options.reason ?? (options.by === "user" ? "user_stopped" : options.paused ? "load_pause" : "workspace_stopped"), options.by === "user" ? "a person" : "Yard");
		await this.driver.stop(boxId);
		this.quota?.release(`box:${boxId}`);
		const by = options.by ?? "system";
		const paused = by === "system" && !!options.paused;
		this.recordStop(boxId, { by, paused });
		const spec = this.specs.get(boxId);
		if (spec) this.onStatus?.(spec, false, { stoppedBy: this.stoppedBy(boxId), paused });
		if (spec?.docker) await this.stopSidecarIfIdle(spec.workspaceId);
	}

	/** The sidecar stops with the last box of its workspace; its images and volumes stay. */
	private async stopSidecarIfIdle(workspaceId: string): Promise<void> {
		if (!this.sidecars) return;
		for (const other of this.specs.values()) {
			if (other.workspaceId === workspaceId && (await this.driver.running(other.id).catch(() => false))) return;
		}
		await this.sidecars.stop(workspaceId).catch((err) => log.warn("docker_sidecar_stop_failed", { workspaceId, error: String(err) }));
	}

	/** A workspace removed from this runner: its sidecar, network and Docker data go too. */
	async removeDocker(workspaceId: string): Promise<void> {
		if (this.prefs.get().docker?.[workspaceId]) this.prefs.update((v) => void delete v.docker?.[workspaceId]);
		await this.sidecars?.remove(workspaceId).catch((err) => log.warn("docker_sidecar_remove_failed", { workspaceId, error: String(err) }));
	}

	/**
	 * Called with every load reading. At `critical` (when allowed) it pauses one idle box per reading, the one idle
	 * longest; once load is `ok` and no turn waits, it starts one paused box again per reading. Boxes a person stopped
	 * are never started here.
	 */
	async balance(state: LoadState, policy: Pick<LoadPolicy, "autoPauseIdleBoxes">, waiting: number): Promise<void> {
		if (this.balancing) return;
		this.balancing = true;
		try {
			if (state === "critical" && policy.autoPauseIdleBoxes) {
				const now = Date.now();
				const idle = [...this.lastUsed].filter(([id, last]) => (this.busy.get(id) ?? 0) === 0 && now - last >= this.pauseGraceMs && this.specs.has(id)).sort((a, b) => a[1] - b[1]);
				for (const [boxId] of idle) {
					if (!(await this.driver.running(boxId).catch(() => false))) continue;
					if (await this.workIn(boxId)) continue;
					log.info("box_load_pause", { boxId });
					await this.stop(boxId, { by: "system", paused: true });
					this.lastUsed.delete(boxId);
					return;
				}
			} else if (state === "ok" && waiting === 0) {
				const paused = Object.entries(this.prefs.get().stopped ?? {}).find(([id, s]) => s.by === "system" && s.paused && this.specs.has(id));
				if (!paused) return;
				const spec = this.specs.get(paused[0])!;
				log.info("box_load_restart", { boxId: spec.id });
				await this.ensure(spec, true).catch((err) => {
					log.warn("box_restart_failed", { boxId: spec.id, error: String(err) });
					// Not again and again: it starts when it is next needed, as any stopped box does.
					this.prefs.update((v) => void (v.stopped && v.stopped[spec.id] && (v.stopped[spec.id]!.paused = false)));
				});
			}
		} finally {
			this.balancing = false;
		}
	}

	/**
	 * The runner is about to end a box's container: said in its kill ledger first (what still runs there reads it on
	 * the way down), and remembered, so its container ending is not reported as unexpected (`expectsEnd`).
	 */
	private ending(boxId: string, reason: KillReason, by: string): void {
		this.expectedEnds.set(boxId, Date.now());
		const spec = this.specs.get(boxId);
		if (spec) recordKill(spec, { reason, by, turnId: null, pids: [], box: true });
	}

	/** The box's container ended by itself (`BoxExitWatcher`): the next `ensure` starts it, without trusting a recent look. */
	lost(boxId: string): void {
		this.seenRunning.delete(boxId);
	}

	/** Whether the runner itself stopped or removed this box a moment ago: its container ending then is no news. */
	expectsEnd(boxId: string, now = Date.now()): boolean {
		const at = this.expectedEnds.get(boxId);
		if (at === undefined) return false;
		if (now - at <= EXPECTED_END_MS) return true;
		this.expectedEnds.delete(boxId);
		return false;
	}

	async remove(boxId: string): Promise<void> {
		this.seenRunning.delete(boxId);
		this.ending(boxId, "box_removed", "Yard");
		await this.driver.remove(boxId);
		this.quota?.release(`box:${boxId}`);
		const spec = this.specs.get(boxId);
		if (spec) this.onStatus?.(spec, false);
		this.specs.delete(boxId);
		this.lastUsed.delete(boxId);
		if (this.prefs.get().stopped?.[boxId]) this.prefs.update((v) => void delete v.stopped?.[boxId]);
		this.busy.delete(boxId);
	}

	/** `hasWork` for a box this manager knows; an error reads as work (the box is left running, which costs nothing). */
	private async workIn(boxId: string): Promise<boolean> {
		const spec = this.specs.get(boxId);
		if (!spec) return false;
		const found = await this.hasWork(spec).catch(() => true);
		if (found) log.info("box_stop_skipped_work", { boxId });
		return found;
	}

	startIdleSweeper(): void {
		if (this.config.boxIdleMinutes * 60_000 <= 0 || this.sweeper) return;
		this.sweeper = setInterval(() => void this.sweepIdle().catch((err) => log.warn("box_sweep_failed", { error: String(err) })), 60_000);
	}

	/** One look of the idle sweeper: boxes unused past the idle time are stopped, unless a check still runs in them. */
	async sweepIdle(now = Date.now()): Promise<void> {
		const idleMs = this.config.boxIdleMinutes * 60_000;
		if (idleMs <= 0) return;
		// Many turns waiting: finished projects give their memory to the next ones sooner.
		const busyIdle = this.busyIdle();
		const limit = busyIdle === null ? idleMs : Math.min(idleMs, busyIdle * 60_000);
		for (const [boxId, last] of [...this.lastUsed]) {
			if ((this.busy.get(boxId) ?? 0) > 0 || now - last < limit) continue;
			if (!(await this.driver.running(boxId))) continue;
			if (await this.workIn(boxId)) {
				// Looked at again a full idle period from now.
				this.touch(boxId);
				continue;
			}
			log.info("box_idle_stop", { boxId, busy: limit < idleMs || undefined });
			await this.stop(boxId, { by: "system", reason: "idle_stop" }).catch((err) => log.warn("box_stop_failed", { boxId, error: String(err) }));
			this.lastUsed.delete(boxId);
		}
	}

	stopSweeper(): void {
		if (this.sweeper) clearInterval(this.sweeper);
		this.sweeper = null;
	}
}
