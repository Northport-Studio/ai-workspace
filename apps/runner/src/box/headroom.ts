import { memorySize } from "@yard/shared";
import { log } from "../log.ts";
import type { BoxDriver, BoxSpec } from "./driver.ts";

const MB = 1024 * 1024;
/** What the machine keeps for everything else when a box borrows memory. */
const MARGIN_BYTES = 1024 * MB;
/** A raise nobody released (a `yard run` that was killed) ends after this long. */
const CAP_MS = 60 * 60_000;

export type HeadroomResult =
	| { applied: true; memoryMb: number; message: string }
	| { applied: false; memoryMb: number | null; reason: "no_headroom" | "no_limit" | "unsupported" | "not_running" | "failed"; message: string };

export interface HeadroomDeps {
	driver: BoxDriver;
	/** What the machine can still give (`MemAvailable`), in bytes; null when unknown. */
	available(): number | null;
	/** Whether the load gate is `ok`: a busy machine lends nothing. */
	loadOk(): boolean;
	capMs?: number;
}

/** `4096m` → 4096; null when there is no limit. */
const limitMb = (spec: Pick<BoxSpec, "limits">) => (spec.limits.memory ? Number.parseInt(spec.limits.memory, 10) || null : null);

/**
 * Lets a check run (`yard run --memory`) borrow memory: the box's limit is raised in place (`docker update`, no
 * restart, `boxShape` unchanged) while at least one raise holds, and goes back to the workspace's limit when the last
 * is released, when the box stops, or after an hour. Only when the machine has the extra to spare, plus a margin, and
 * its load is normal.
 */
export class MemoryHeadroom {
	private readonly raised = new Map<string, { spec: BoxSpec; holds: number; memoryMb: number; cap: ReturnType<typeof setTimeout> }>();

	constructor(private readonly deps: HeadroomDeps) {}

	async raise(spec: BoxSpec, memoryMb: number): Promise<HeadroomResult> {
		const base = limitMb(spec);
		if (base === null) return { applied: false, memoryMb: null, reason: "no_limit", message: "This workspace's containers have no memory limit: the command can use what the machine has." };
		const current = this.raised.get(spec.id);
		const now = current?.memoryMb ?? base;
		if (memoryMb <= now) {
			if (current) current.holds++;
			return current ? { applied: true, memoryMb: now, message: `The box may use up to ${memorySize(now * MB, true)} while this runs.` } : { applied: false, memoryMb: base, reason: "no_limit", message: `The box's limit is ${memorySize(base * MB, true)} already.` };
		}
		if (!(await this.deps.driver.running(spec.id).catch(() => false))) return { applied: false, memoryMb: now, reason: "not_running", message: "The box is not running." };
		const extra = (memoryMb - now) * MB;
		const available = this.deps.available();
		if (!this.deps.loadOk() || available === null || available < extra + MARGIN_BYTES) {
			const why = !this.deps.loadOk() ? "the computer is under heavy load" : available === null ? "the computer cannot tell how much memory it has free" : `the computer has ${memorySize(Math.max(0, available))} free and keeps 1 GB for itself`;
			return { applied: false, memoryMb: now, reason: "no_headroom", message: `Not raised: ${why}. The command runs at the normal ${memorySize(now * MB, true)} limit.` };
		}
		const ok = await this.deps.driver.setMemory(spec, `${memoryMb}m`).catch((err) => {
			log.warn("box_memory_raise_failed", { boxId: spec.id, error: String(err) });
			return false;
		});
		if (!ok) return { applied: false, memoryMb: now, reason: this.deps.driver.name === "docker" ? "failed" : "unsupported", message: this.deps.driver.name === "docker" ? "The computer could not change the box's limit." : "This computer works without containers: there is no limit to raise." };
		if (current) clearTimeout(current.cap);
		const cap = setTimeout(() => void this.restore(spec.id, "cap"), this.deps.capMs ?? CAP_MS);
		cap.unref?.();
		this.raised.set(spec.id, { spec, holds: (current?.holds ?? 0) + 1, memoryMb, cap });
		log.info("box_memory_raised", { boxId: spec.id, memoryMb, from: now });
		return { applied: true, memoryMb, message: `The box may use up to ${memorySize(memoryMb * MB, true)} while this runs.` };
	}

	/** One raise is done; the last one puts the workspace's limit back. */
	async release(boxId: string): Promise<void> {
		const current = this.raised.get(boxId);
		if (!current) return;
		current.holds--;
		if (current.holds <= 0) await this.restore(boxId, "released");
	}

	/** The box stopped: whatever it borrowed goes back now, or a later `docker start` would keep it. */
	async stopped(boxId: string): Promise<void> {
		await this.restore(boxId, "stopped");
	}

	/** Boxes that borrow memory now, and how much. */
	current(boxId: string): number | null {
		return this.raised.get(boxId)?.memoryMb ?? null;
	}

	private async restore(boxId: string, why: "released" | "stopped" | "cap"): Promise<void> {
		const current = this.raised.get(boxId);
		if (!current) return;
		this.raised.delete(boxId);
		clearTimeout(current.cap);
		const memory = current.spec.limits.memory;
		if (!memory) return;
		const ok = await this.deps.driver.setMemory(current.spec, memory).catch(() => false);
		log.info("box_memory_restored", { boxId, why, ok });
	}
}
