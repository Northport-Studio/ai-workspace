import { join } from "node:path";
import { isValidContainerSlug } from "@yard/shared";
import type { WorkspaceAccount } from "@yard/shared/protocol";
import { RpcError } from "../rpc.ts";
import type { RunnerConfig } from "../config.ts";
import { log } from "../log.ts";
import { stateFile, type StateFile } from "../state.ts";
import type { BoxDriver, BoxSpec } from "./driver.ts";

const SEEN_RUNNING_MS = 10_000;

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
	onStatus?: (spec: BoxSpec, running: boolean) => void;
	/** Which workspaces asked for the GPU. Kept on disk so a box restarted after an idle stop comes back the same. */
	private readonly prefs: StateFile<{ gpu: Record<string, boolean> }>;
	/** Set once the machine's capabilities are known; without a usable GPU the preference is ignored. */
	gpuAvailable = false;

	constructor(
		private readonly config: Pick<RunnerConfig, "dataDir" | "boxIdleMinutes"> & Partial<Pick<RunnerConfig, "shareHostDisplay">>,
		readonly driver: BoxDriver,
	) {
		this.prefs = stateFile(join(config.dataDir, "state"), "boxes", { gpu: {} });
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

	/** Stops every running box of a workspace; each starts again, with current settings, when next needed. */
	async stopWorkspace(workspaceId: string): Promise<void> {
		for (const spec of [...this.specs.values()].filter((s) => s.workspaceId === workspaceId)) {
			if ((this.busy.get(spec.id) ?? 0) > 0) continue;
			await this.stop(spec.id).catch((err) => log.warn("box_stop_failed", { boxId: spec.id, error: String(err) }));
		}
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
			limits: {},
		};
	}

	/** Makes sure the box is running. Concurrent callers share one start. */
	async ensure(spec: BoxSpec): Promise<BoxSpec> {
		this.specs.set(spec.id, spec);
		this.lastUsed.set(spec.id, Date.now());
		// Seen running a moment ago: asking Docker again before every command makes each one noticeably slower.
		if (Date.now() - (this.seenRunning.get(spec.id) ?? 0) < SEEN_RUNNING_MS) return spec;
		let starting = this.starting.get(spec.id);
		if (!starting) {
			starting = (async () => {
				const wasRunning = await this.driver.running(spec.id);
				await this.driver.ensure(spec);
				if (!wasRunning) this.onStatus?.(spec, true);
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

	async stop(boxId: string): Promise<void> {
		this.seenRunning.delete(boxId);
		await this.driver.stop(boxId);
		const spec = this.specs.get(boxId);
		if (spec) this.onStatus?.(spec, false);
	}

	async remove(boxId: string): Promise<void> {
		this.seenRunning.delete(boxId);
		await this.driver.remove(boxId);
		const spec = this.specs.get(boxId);
		if (spec) this.onStatus?.(spec, false);
		this.specs.delete(boxId);
		this.lastUsed.delete(boxId);
		this.busy.delete(boxId);
	}

	startIdleSweeper(): void {
		const idleMs = this.config.boxIdleMinutes * 60_000;
		if (idleMs <= 0 || this.sweeper) return;
		this.sweeper = setInterval(async () => {
			const now = Date.now();
			for (const [boxId, last] of this.lastUsed) {
				if ((this.busy.get(boxId) ?? 0) > 0 || now - last < idleMs) continue;
				if (!(await this.driver.running(boxId))) continue;
				log.info("box_idle_stop", { boxId });
				await this.stop(boxId).catch((err) => log.warn("box_stop_failed", { boxId, error: String(err) }));
				this.lastUsed.delete(boxId);
			}
		}, 60_000);
	}

	stopSweeper(): void {
		if (this.sweeper) clearInterval(this.sweeper);
		this.sweeper = null;
	}
}
