import { readFileSync } from "node:fs";
import { DEFAULT_LOAD_POLICY, type LoadPolicy, type LoadState } from "@yard/shared/protocol";
import { log } from "./log.ts";

/** One reading of the machine: CPU busy and memory in use, 0–100, null where it cannot say. */
export interface LoadSample {
	cpuPercent: number | null;
	memPercent: number | null;
}

export interface LoadReading extends LoadSample {
	state: LoadState;
}

/** How often the monitor reads the machine. More often than the pong, so the gate reacts within seconds. */
const SAMPLE_MS = 3_000;
/** The time constant of the smoothing: a reading counts fully after about this long. */
const SMOOTH_MS = 5_000;
/** The smoothed value must stay over a threshold this long before turns are held: a spike shorter than ~15 s does nothing. */
const SUSTAIN_MS = 10_000;
/** Points over a threshold that make the load `critical`. */
const CRITICAL_MARGIN = 5;
/** Memory this full is `critical` whatever the threshold: the next box could push the machine into the OOM killer. */
const MEMORY_CRITICAL = 97;

/**
 * cgroup v2 numbers for the cgroup this process runs in, when it has limits of its own (a runner in a container).
 * Boxes run beside it as their own containers, so the machine's numbers count too: the monitor takes the higher.
 */
export class CgroupReader {
	private last: { usageUsec: number; at: number } | null = null;

	constructor(private readonly root = "/sys/fs/cgroup") {}

	private read(name: string): string | null {
		try {
			return readFileSync(`${this.root}/${name}`, "utf8").trim();
		} catch {
			return null;
		}
	}

	sample(): LoadSample {
		let memPercent: number | null = null;
		const max = this.read("memory.max");
		const current = Number(this.read("memory.current"));
		if (max && max !== "max" && Number(max) > 0 && Number.isFinite(current)) {
			// Page cache the kernel gives back on demand is not memory in use.
			const inactive = Number(this.read("memory.stat")?.match(/^inactive_file (\d+)$/m)?.[1] ?? 0);
			memPercent = Math.min(100, Math.max(0, ((current - inactive) / Number(max)) * 100));
		}
		let cpuPercent: number | null = null;
		const quota = this.read("cpu.max")?.split(/\s+/);
		const usageUsec = Number(this.read("cpu.stat")?.match(/^usage_usec (\d+)$/m)?.[1]);
		if (quota && quota[0] !== "max" && Number(quota[1]) > 0 && Number.isFinite(usageUsec)) {
			const cpus = Number(quota[0]) / Number(quota[1]);
			const now = Date.now();
			if (this.last && now > this.last.at) cpuPercent = Math.min(100, Math.max(0, ((usageUsec - this.last.usageUsec) / ((now - this.last.at) * 1000 * cpus)) * 100));
			this.last = { usageUsec, at: now };
		}
		return { cpuPercent, memPercent };
	}
}

const higher = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.max(a, b));

export interface LoadMonitorOptions {
	/** Reads the machine; the runner passes its `HostSampler` (and the cgroup reader). */
	read: () => LoadSample;
	sampleMs?: number;
	smoothMs?: number;
	sustainMs?: number;
	now?: () => number;
}

/**
 * Watches the machine's CPU and memory and says whether new agent turns may start: `ok`, `pressured` (either one
 * has stayed over its threshold) or `critical` (well over it, or memory nearly full). Readings are smoothed and must
 * stay high for a while, so a short spike does nothing; the state goes back to `ok` only once both are below
 * `threshold - hysteresis`, so it does not flap around the line.
 */
export class LoadMonitor {
	private policy: LoadPolicy = DEFAULT_LOAD_POLICY;
	private smoothed: LoadSample = { cpuPercent: null, memPercent: null };
	private lastAt: number | null = null;
	private overSince: number | null = null;
	private current: LoadState = "ok";
	private forced: LoadSample | null = null;
	private timer: ReturnType<typeof setInterval> | null = null;
	private readonly listeners: ((reading: LoadReading, previous: LoadState) => void)[] = [];
	private readonly tickListeners: ((reading: LoadReading) => void)[] = [];

	constructor(private readonly options: LoadMonitorOptions) {}

	get state(): LoadState {
		return this.current;
	}

	get reading(): LoadReading {
		const round = (v: number | null) => (v === null ? null : Math.round(v));
		return { state: this.current, cpuPercent: round(this.smoothed.cpuPercent), memPercent: round(this.smoothed.memPercent) };
	}

	get settings(): LoadPolicy {
		return this.policy;
	}

	setPolicy(policy: LoadPolicy): void {
		this.policy = policy;
		// New thresholds count from the next reading, not from the next state change.
		this.evaluate(this.now());
	}

	/** Called whenever the state changes. */
	onChange(listener: (reading: LoadReading, previous: LoadState) => void): void {
		this.listeners.push(listener);
	}

	/** Called after every reading (the box manager pauses or restarts boxes from here). */
	onTick(listener: (reading: LoadReading) => void): void {
		this.tickListeners.push(listener);
	}

	start(): void {
		if (this.timer) return;
		this.timer = setInterval(() => this.tick(), this.options.sampleMs ?? SAMPLE_MS);
		this.timer.unref?.();
	}

	stop(): void {
		if (this.timer) clearInterval(this.timer);
		this.timer = null;
	}

	/**
	 * Tests: replace the machine's readings with these (null: read the machine again). They count at once, without
	 * smoothing or waiting, so a test does not sit through the sustain time.
	 */
	force(sample: LoadSample | null): void {
		this.forced = sample;
		if (sample) {
			this.smoothed = { ...sample };
			this.overSince = this.over(sample) ? this.now() - (this.options.sustainMs ?? SUSTAIN_MS) : null;
		}
		this.evaluate(this.now());
		for (const listener of this.tickListeners) listener(this.reading);
	}

	/** Takes one reading. Public so tests can drive it with their own clock. */
	tick(sample?: LoadSample): void {
		const now = this.now();
		const raw = sample ?? this.forced ?? this.safeRead();
		if (this.forced && !sample) this.smoothed = { ...this.forced };
		else {
			const dt = this.lastAt === null ? Infinity : now - this.lastAt;
			const alpha = 1 - Math.exp(-dt / (this.options.smoothMs ?? SMOOTH_MS));
			const blend = (prev: number | null, next: number | null) => (next === null ? prev : prev === null ? next : prev + alpha * (next - prev));
			this.smoothed = { cpuPercent: blend(this.smoothed.cpuPercent, raw.cpuPercent), memPercent: blend(this.smoothed.memPercent, raw.memPercent) };
		}
		this.lastAt = now;
		this.evaluate(now);
		for (const listener of this.tickListeners) listener(this.reading);
	}

	private now(): number {
		return this.options.now?.() ?? Date.now();
	}

	private safeRead(): LoadSample {
		try {
			return this.options.read();
		} catch (err) {
			log.warn("load_sample_failed", { error: String(err) });
			return { cpuPercent: null, memPercent: null };
		}
	}

	private over(s: LoadSample): boolean {
		return (s.cpuPercent ?? 0) > this.policy.cpuThreshold || (s.memPercent ?? 0) > this.policy.memoryThreshold;
	}

	private evaluate(now: number): void {
		const { cpuPercent: cpu, memPercent: mem } = this.smoothed;
		const p = this.policy;
		const over = this.over(this.smoothed);
		if (over) this.overSince ??= now;
		else this.overSince = null;
		const sustained = over && now - (this.overSince ?? now) >= (this.options.sustainMs ?? SUSTAIN_MS);
		const critical = (cpu ?? 0) >= p.cpuThreshold + CRITICAL_MARGIN || (mem ?? 0) >= Math.min(MEMORY_CRITICAL, p.memoryThreshold + CRITICAL_MARGIN);
		const below = (cpu ?? 0) < p.cpuThreshold - p.hysteresis && (mem ?? 0) < p.memoryThreshold - p.hysteresis;

		let next = this.current;
		if (this.current === "ok") {
			if (sustained) next = critical ? "critical" : "pressured";
		} else if (below) next = "ok";
		else if (this.current === "pressured" && critical && over) next = "critical";
		// Out of critical once it is no longer over the threshold itself; it stays held until below the hysteresis line.
		else if (this.current === "critical" && !over) next = "pressured";

		if (next === this.current) return;
		const previous = this.current;
		this.current = next;
		log.info("runner_load", { state: next, from: previous, cpu: this.reading.cpuPercent, mem: this.reading.memPercent });
		for (const listener of this.listeners) listener(this.reading, previous);
	}
}

/** Merges the machine's numbers with the runner's own cgroup's, when it has limits: whichever is fuller counts. */
export function combine(host: LoadSample, cgroup: LoadSample): LoadSample {
	return { cpuPercent: higher(host.cpuPercent, cgroup.cpuPercent), memPercent: higher(host.memPercent, cgroup.memPercent) };
}
