import { join } from "node:path";
import { isValidContainerSlug } from "@yard/shared";
import type { LoadPolicy, LoadState, StoppedBy, WorkspaceAccount } from "@yard/shared/protocol";
import { RpcError } from "../rpc.ts";
import type { RunnerConfig } from "../config.ts";
import { log } from "../log.ts";
import { stateFile, type StateFile } from "../state.ts";
import type { BoxDriver, BoxSpec } from "./driver.ts";
import { BOX_SLICE, NO_BUDGET, type BoxBudget } from "./slice.ts";

const SEEN_RUNNING_MS = 10_000;
/** A box used this recently is not paused under load: the chat it serves is most likely about to send its next turn. */
const PAUSE_GRACE_MS = 60_000;

/** Who stopped a box that is down, and whether the runner starts it again by itself once load is back to normal. */
interface Stopped {
	by: StoppedBy;
	/** Paused under load: started again when load is `ok`. Never set for a box a person stopped. */
	paused: boolean;
}

/** What `box.status` says besides running: who stopped it, and why it started. */
export interface BoxStatusInfo {
	stoppedBy?: StoppedBy | null;
	paused?: boolean;
	restarted?: boolean;
}

/** The lower of a workspace's own ceiling and the runner's budget; either can be unset. */
const clamp = (own: number | null | undefined, cap: number | null): number | null => (!own ? cap : cap === null ? own : Math.min(own, cap));

/**
 * A workspace's ceilings as `docker run` takes them, held to what all boxes on the runner may use together: a
 * box without a ceiling of its own still never takes the cores and memory kept for the host. Memory and swap are
 * capped together, so a box over its limit slows down or loses a process; the machine does not start swapping for it.
 */
export function limitsFor(limits: { cpus: number | null; memoryMb: number | null } | undefined, budget: BoxBudget = NO_BUDGET): BoxSpec["limits"] {
	const cpus = clamp(limits?.cpus, budget.cpus);
	const memoryMb = clamp(limits?.memoryMb, budget.memoryMb);
	return { ...(cpus ? { cpus: String(cpus) } : {}), ...(memoryMb ? { memory: `${Math.floor(memoryMb)}m` } : {}) };
}

export const workspaceBoxId = (workspaceId: string) => `ws-${workspaceId}`;
export const containerBoxId = (workspaceId: string, slug: string) => `ctr-${workspaceId}-${slug}`;

/**
 * Starts boxes on demand and stops them after a period with no activity.
 * `spec()` is pure, so callers can build a spec to exec into without
 * touching Docker; `ensure()` makes sure it is running.
 */
export class BoxManager {
	private readonly lastUsed = new Map<string, number>();
	private readonly busy = new Map<string, number>();
	/** When each box was last confirmed running. Forgotten when the runner stops or removes it. */
	private readonly seenRunning = new Map<string, number>();
	private readonly starting = new Map<string, Promise<void>>();
	private readonly specs = new Map<string, BoxSpec>();
	private sweeper: ReturnType<typeof setInterval> | null = null;
	onStatus?: (spec: BoxSpec, running: boolean, info?: BoxStatusInfo) => void;
	/**
	 * Which workspaces asked for the GPU. Kept on disk so a box restarted after an idle stop comes back the same.
	 * `stopped`: who stopped each box that is down, so a box a person stopped is never started again by the runner.
	 */
	private readonly prefs: StateFile<{ gpu: Record<string, boolean>; limits?: Record<string, { cpus: number | null; memoryMb: number | null }>; hostnames?: Record<string, string>; stopped?: Record<string, Stopped> }>;
	/** While many turns wait: how soon (minutes) a box whose turn ended is stopped, instead of `boxIdleMinutes`. Null: the usual. */
	busyIdle: () => number | null = () => null;
	private balancing = false;
	/** A box used this recently is not paused (tests shorten it). */
	pauseGraceMs = PAUSE_GRACE_MS;
	/** Set once the machine's capabilities are known; without a usable GPU the preference is ignored. */
	gpuAvailable = false;
	/** Works out what all boxes may use together (and sets up `yard.slice`). Unset: nothing is capped (the process driver). */
	budgetSource: (() => Promise<{ budget: BoxBudget; retry: boolean }>) | null = null;
	/** The last budget worked out; boxes are not started before it is known. */
	current: BoxBudget = NO_BUDGET;
	#budget: Promise<BoxBudget> | null = null;

	constructor(
		private readonly config: Pick<RunnerConfig, "dataDir" | "boxIdleMinutes"> & Partial<Pick<RunnerConfig, "shareHostDisplay">>,
		readonly driver: BoxDriver,
	) {
		this.prefs = stateFile(join(config.dataDir, "state"), "boxes", { gpu: {} });
	}

	/** What all boxes may use together, worked out once. Asked again later when it could not be finished yet (the box image was missing). */
	budget(): Promise<BoxBudget> {
		if (!this.budgetSource) return Promise.resolve(this.current);
		if (!this.#budget) {
			const source = this.budgetSource;
			this.#budget = source().then(
				({ budget, retry }) => {
					if (retry) this.#budget = null;
					this.current = budget;
					return budget;
				},
				(err) => {
					log.warn("box_budget_failed", { error: String(err) });
					this.#budget = null;
					return this.current;
				},
			);
		}
		return this.#budget;
	}

	/** What a workspace's boxes are started with: their ceilings within the budget, and the slice they share. */
	private shapeOf(workspaceId: string, budget: BoxBudget): Pick<BoxSpec, "limits" | "cgroupParent"> {
		return { limits: limitsFor(this.prefs.get().limits?.[workspaceId], budget), cgroupParent: budget.slice ? BOX_SLICE : undefined };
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
	 * Records what each of a workspace's boxes may use at most, and what they
	 * call themselves. Returns true when something a running box was started
	 * with has changed.
	 */
	setShape(workspaceId: string, shape: { limits?: { cpus: number | null; memoryMb: number | null }; hostname?: string }): boolean {
		const current = this.prefs.get();
		const was = current.limits?.[workspaceId] ?? { cpus: null, memoryMb: null };
		const limitsChanged = !!shape.limits && (shape.limits.cpus !== was.cpus || shape.limits.memoryMb !== was.memoryMb);
		const hostChanged = !!shape.hostname && current.hostnames?.[workspaceId] !== shape.hostname;
		if (!limitsChanged && !hostChanged) return false;
		this.prefs.update((v) => {
			if (limitsChanged) {
				v.limits ??= {};
				if (shape.limits!.cpus === null && shape.limits!.memoryMb === null) delete v.limits[workspaceId];
				else v.limits[workspaceId] = shape.limits!;
			}
			if (hostChanged) {
				v.hostnames ??= {};
				v.hostnames[workspaceId] = shape.hostname!;
			}
		});
		return true;
	}

	/** Every spec this manager has handed out for a workspace: its own box and its projects'. */
	specsOf(workspaceId: string): BoxSpec[] {
		return [...this.specs.values()].filter((s) => s.workspaceId === workspaceId);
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

	spec(account: WorkspaceAccount, container: string | null, options: { gpu?: boolean } = {}): BoxSpec {
		// The slug becomes a directory under the home and part of a container name: checked here, whoever asks.
		if (container !== null && !isValidContainerSlug(container)) throw new RpcError("invalid_container", "invalid container");
		const id = container ? containerBoxId(account.workspaceId, container) : workspaceBoxId(account.workspaceId);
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
			workdir: container ? join(account.home, container) : account.home,
			runDir: join(this.config.dataDir, "run", id),
			gpu: this.gpuAvailable && (options.gpu ?? !!this.prefs.get().gpu[account.workspaceId]),
			hostDisplay: this.config.shareHostDisplay && process.env.DISPLAY ? process.env.DISPLAY : undefined,
			env: { YARD_WORKSPACE: account.workspaceId, ...(container ? { YARD_CONTAINER: container } : {}) },
			hostname: this.prefs.get().hostnames?.[account.workspaceId],
			...this.shapeOf(account.workspaceId, this.current),
		};
	}

	/** Makes sure the box is running. Concurrent callers share one start. `restart`: the runner starting a box it paused. */
	async ensure(given: BoxSpec, restart = false): Promise<BoxSpec> {
		// A spec made before the budget was known gets it now.
		const spec = this.budgetSource ? { ...given, ...this.shapeOf(given.workspaceId, await this.budget()) } : given;
		this.specs.set(spec.id, spec);
		this.lastUsed.set(spec.id, Date.now());
		// Seen running a moment ago: asking Docker again before every command makes each one noticeably slower.
		if (Date.now() - (this.seenRunning.get(spec.id) ?? 0) < SEEN_RUNNING_MS) return spec;
		let starting = this.starting.get(spec.id);
		if (!starting) {
			starting = (async () => {
				const wasRunning = await this.driver.running(spec.id);
				await this.driver.ensure(spec);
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

	/** True while any box is held by a terminal or an agent turn. */
	anyBusy(): boolean {
		for (const count of this.busy.values()) if (count > 0) return true;
		return false;
	}

	touch(boxId: string): void {
		this.lastUsed.set(boxId, Date.now());
	}

	/** Marks the box as in use (a terminal, an agent turn) so the idle sweeper leaves it alone. */
	hold(boxId: string): () => void {
		this.busy.set(boxId, (this.busy.get(boxId) ?? 0) + 1);
		let released = false;
		return () => {
			if (released) return;
			released = true;
			this.busy.set(boxId, Math.max(0, (this.busy.get(boxId) ?? 1) - 1));
			this.touch(boxId);
		};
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

	async stop(boxId: string, options: { by?: StoppedBy; paused?: boolean } = {}): Promise<void> {
		this.seenRunning.delete(boxId);
		await this.driver.stop(boxId);
		const by = options.by ?? "system";
		const paused = by === "system" && !!options.paused;
		this.recordStop(boxId, { by, paused });
		const spec = this.specs.get(boxId);
		if (spec) this.onStatus?.(spec, false, { stoppedBy: this.stoppedBy(boxId), paused });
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

	async remove(boxId: string): Promise<void> {
		this.seenRunning.delete(boxId);
		await this.driver.remove(boxId);
		const spec = this.specs.get(boxId);
		if (spec) this.onStatus?.(spec, false);
		this.specs.delete(boxId);
		this.lastUsed.delete(boxId);
		if (this.prefs.get().stopped?.[boxId]) this.prefs.update((v) => void delete v.stopped?.[boxId]);
		this.busy.delete(boxId);
	}

	startIdleSweeper(): void {
		const idleMs = this.config.boxIdleMinutes * 60_000;
		if (idleMs <= 0 || this.sweeper) return;
		this.sweeper = setInterval(async () => {
			const now = Date.now();
			// Many turns waiting: finished projects give their memory to the next ones sooner.
			const busyIdle = this.busyIdle();
			const limit = busyIdle === null ? idleMs : Math.min(idleMs, busyIdle * 60_000);
			for (const [boxId, last] of this.lastUsed) {
				if ((this.busy.get(boxId) ?? 0) > 0 || now - last < limit) continue;
				if (!(await this.driver.running(boxId))) continue;
				log.info("box_idle_stop", { boxId, busy: limit < idleMs || undefined });
				await this.stop(boxId, { by: "system" }).catch((err) => log.warn("box_stop_failed", { boxId, error: String(err) }));
				this.lastUsed.delete(boxId);
			}
		}, 60_000);
	}

	stopSweeper(): void {
		if (this.sweeper) clearInterval(this.sweeper);
		this.sweeper = null;
	}
}
