import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { isRoot, type RunnerConfig } from "../config.ts";
import type { HostExec } from "../exec.ts";
import { log } from "../log.ts";

/** The systemd slice every box runs in, so the kernel holds all of them together to one budget. */
export const BOX_SLICE = "yard.slice";
export const SLICE_FILE = `/etc/systemd/system/${BOX_SLICE}`;

const MB = 1024 * 1024;

/** The machine the boxes run on, as its Docker daemon sees it: the host's, also when the runner itself runs in a container. */
export interface HostMachine {
	cpus: number;
	memBytes: number;
	/** `systemd` or `cgroupfs`; null when Docker did not say. */
	cgroupDriver: string | null;
	/** `1` or `2`. */
	cgroupVersion: string | null;
	/** `Docker Desktop` on a Mac or Windows machine's VM. */
	os: string | null;
}

/** What all boxes on this runner may use together. Null: not capped. */
export interface BoxBudget {
	cpus: number | null;
	memoryMb: number | null;
	/** Boxes are started under `yard.slice`, which holds them to the budget together; without it, each box is held to it alone. */
	slice: boolean;
}

export const NO_BUDGET: BoxBudget = { cpus: null, memoryMb: null, slice: false };

/** `docker info`, read once. Falls back to what this process sees when the daemon does not answer. */
export async function readHostMachine(exec: HostExec): Promise<HostMachine> {
	const res = await exec(["docker", "info", "--format", "{{.NCPU}}|{{.MemTotal}}|{{.CgroupDriver}}|{{.CgroupVersion}}|{{.OperatingSystem}}"], { timeoutMs: 10_000 });
	const [ncpu, mem, driver, version, os] = res.code === 0 ? res.stdout.trim().split("|") : [];
	const known = (v: string | undefined) => (v && v !== "<no value>" ? v : null);
	return {
		cpus: Number(ncpu) > 0 ? Number(ncpu) : cpus().length,
		memBytes: Number(mem) > 0 ? Number(mem) : totalmem(),
		cgroupDriver: known(driver),
		cgroupVersion: known(version),
		os: known(os),
	};
}

/** What is kept for the host: the settings, or by default 15% of the cores (at least one) and of the memory (at least 1 GB). */
export function hostReserve(machine: Pick<HostMachine, "cpus" | "memBytes">, config: Pick<RunnerConfig, "hostReserveCpus" | "hostReserveMemoryMb">): { cpus: number; memoryMb: number } {
	return {
		cpus: config.hostReserveCpus ?? Math.max(1, Math.round(machine.cpus * 0.15)),
		memoryMb: config.hostReserveMemoryMb ?? Math.max(1024, Math.round((machine.memBytes / MB) * 0.15)),
	};
}

/** What is left for the boxes. A reserve of 0 leaves that resource uncapped; at least one core and 512 MB are always left. */
export function budgetFor(machine: Pick<HostMachine, "cpus" | "memBytes">, reserve: { cpus: number; memoryMb: number }): Omit<BoxBudget, "slice"> {
	const memoryMb = Math.floor(machine.memBytes / MB);
	return {
		cpus: reserve.cpus > 0 ? Math.max(1, Math.round((machine.cpus - reserve.cpus) * 100) / 100) : null,
		memoryMb: reserve.memoryMb > 0 ? Math.max(512, Math.floor(memoryMb - reserve.memoryMb)) : null,
	};
}

/** `MemoryMax` sits a little above `MemoryHigh`: the kernel first reclaims and slows the boxes down, and only kills inside them past this. */
const memoryMargin = (memoryMb: number) => Math.max(256, Math.round(memoryMb * 0.05));

/** The unit file. No single quotes: it is pasted into a shell command when a person installs it. */
export function sliceUnit(budget: Omit<BoxBudget, "slice">): string {
	const lines = [
		"# Written by the Yard runner. Every Yard box runs in this slice, so together they never take the whole machine.",
		"# The runner rewrites it when it starts: change RUNNER_HOST_RESERVE_CPUS / RUNNER_HOST_RESERVE_MEMORY_MB instead.",
		"[Unit]",
		"Description=Yard boxes",
		"Before=slices.target",
		"",
		"[Slice]",
		// Below the host's own services (100) when the CPU or the disk is contended.
		"CPUWeight=50",
		"IOWeight=50",
	];
	if (budget.cpus !== null) lines.push(`CPUQuota=${Math.round(budget.cpus * 100)}%`);
	if (budget.memoryMb !== null) lines.push(`MemoryHigh=${budget.memoryMb}M`, `MemoryMax=${budget.memoryMb + memoryMargin(budget.memoryMb)}M`);
	return `${lines.join("\n")}\n`;
}

/** Writes the unit unless it already reads the same, then has systemd load it. Run on the host, as root. */
export const installScript = `[ "$(cat ${SLICE_FILE} 2>/dev/null)" = "$(printf '%s' "$YARD_SLICE")" ] || { printf '%s' "$YARD_SLICE" > ${SLICE_FILE} && systemctl daemon-reload; }`;

/** What a person runs on the host to install the unit by hand. */
export const manualInstallCommand = (unit: string) => `printf '%s' '${unit}' | sudo tee ${SLICE_FILE} > /dev/null && sudo systemctl daemon-reload`;

/** The one-shot container that installs the unit on the host from a runner in a container. It has no more power than the Docker socket the runner already holds. */
export function helperArgs(image: string, unit: string): string[] {
	return ["run", "--rm", "--privileged", "--pid", "host", "--network", "none", "--user", "0:0", "-e", `YARD_SLICE=${unit}`, "--entrypoint", "nsenter", image, "-t", "1", "-m", "--", "sh", "-c", installScript];
}

export interface SliceContext {
	platform: NodeJS.Platform;
	root: boolean;
	/** The runner runs in a container (`/.dockerenv`): the host's systemd is reached through a helper container. */
	inContainer: boolean;
	/** The machine the runner runs on is managed by systemd. Only asked when the runner is not in a container. */
	systemd: boolean;
}

export const currentSliceContext = (): SliceContext => ({
	platform: process.platform,
	root: isRoot(),
	inContainer: existsSync("/.dockerenv"),
	systemd: existsSync("/run/systemd/system"),
});

/** Why the boxes cannot share a slice here, or null when they can. */
export function sliceBlocker(machine: HostMachine, ctx: SliceContext): string | null {
	if (ctx.platform !== "linux") return `the runner runs on ${ctx.platform}, not Linux`;
	if (/docker desktop/i.test(machine.os ?? "")) return "Docker Desktop runs containers in its own VM";
	if (machine.cgroupDriver !== "systemd") return `Docker uses the ${machine.cgroupDriver ?? "unknown"} cgroup driver, not systemd`;
	if (machine.cgroupVersion !== "2") return `the host uses cgroup v${machine.cgroupVersion ?? "?"}, not v2`;
	if (!ctx.inContainer && !ctx.systemd) return "the host does not run systemd";
	if (!ctx.inContainer && !ctx.root) return "the runner is not root, so it cannot write /etc/systemd/system";
	return null;
}

export interface SetupOptions {
	config: Pick<RunnerConfig, "hostReserveCpus" | "hostReserveMemoryMb" | "manageHostSlice" | "boxImage">;
	exec: HostExec;
	ctx?: SliceContext;
	/** Tests: where the unit goes when the runner writes it itself. */
	sliceFile?: string;
}

/**
 * Works out the box budget and, where it can, installs `yard.slice` so the
 * kernel holds every box together to it. `retry` is set when the slice could
 * not be tried yet (the box image is not there to run the helper from).
 */
export async function setupBoxBudget(options: SetupOptions): Promise<{ budget: BoxBudget; machine: HostMachine; retry: boolean }> {
	const { config, exec } = options;
	const ctx = options.ctx ?? currentSliceContext();
	const machine = await readHostMachine(exec);
	const reserve = hostReserve(machine, config);
	const limits = budgetFor(machine, reserve);
	const unit = sliceUnit(limits);
	const unavailable = (reason: string, extra: Record<string, unknown> = {}) => {
		log.warn("box_slice_unavailable", { reason, note: "each box is still held to the budget on its own, at a lower priority than the host", boxCpus: limits.cpus, boxMemoryMb: limits.memoryMb, ...extra });
		return { budget: { ...limits, slice: false }, machine, retry: false };
	};

	const blocker = sliceBlocker(machine, ctx);
	if (blocker) return unavailable(blocker);
	if (!config.manageHostSlice) return unavailable("RUNNER_MANAGE_HOST_SLICE=0", { unit, install: manualInstallCommand(unit) });

	if (ctx.inContainer) {
		if ((await exec(["docker", "image", "inspect", "-f", "{{.Id}}", config.boxImage])).code !== 0) {
			log.info("box_slice_waiting", { reason: `the box image ${config.boxImage} is not there yet to run the helper from` });
			return { budget: { ...limits, slice: false }, machine, retry: true };
		}
		const res = await exec(["docker", ...helperArgs(config.boxImage, unit)], { timeoutMs: 30_000 });
		if (res.code !== 0) return unavailable("the helper container could not install the unit on the host", { error: (res.stderr || res.stdout).trim().slice(-500), unit, install: manualInstallCommand(unit) });
	} else {
		const file = options.sliceFile ?? SLICE_FILE;
		let current: string | null = null;
		try {
			current = readFileSync(file, "utf8");
		} catch {
			// Not installed yet.
		}
		if (current !== unit) {
			try {
				writeFileSync(file, unit, { mode: 0o644 });
			} catch (err) {
				return unavailable(`could not write ${file}: ${String(err)}`, { unit, install: manualInstallCommand(unit) });
			}
			const reload = await exec(["systemctl", "daemon-reload"], { timeoutMs: 30_000 });
			if (reload.code !== 0) return unavailable("systemctl daemon-reload failed", { error: reload.stderr.trim().slice(-500) });
		}
	}
	log.info("box_slice_ready", { slice: BOX_SLICE, boxCpus: limits.cpus, boxMemoryMb: limits.memoryMb, hostCpus: machine.cpus, hostMemoryMb: Math.floor(machine.memBytes / MB) });
	return { budget: { ...limits, slice: true }, machine, retry: false };
}
