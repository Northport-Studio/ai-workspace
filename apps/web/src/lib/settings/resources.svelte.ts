import type { components } from "@yard/shared/client";
import type { StackedSegment } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/state/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { bytes, cores, gbToMb, mbToGb, network, percent } from "./format.ts";
import type { RunnerSettings } from "./runner.svelte.ts";

export type Usage = components["schemas"]["WorkspaceUsage"];
export type UsageBox = Usage["boxes"][number];
export type Limits = components["schemas"]["WorkspaceLimits"];

/** How often the numbers are read while the tab is open and the window is visible. */
const POLL_MS = 5000;
/** Without containers only the disk is measured, and that moves slowly. */
const DISK_ONLY_MS = 30_000;
/** Readings kept for the sparklines: two minutes at one every five seconds. */
const HISTORY = 24;

/** One container's reading, in the words and shares its row shows. */
export interface BoxReading {
	key: string;
	name: string;
	kind: "workspace" | "project";
	running: boolean;
	cpu: number | null;
	cpuText: string;
	memory: number | null;
	memoryText: string;
	network: string;
	processes: number | null;
}

/** A figure for a tile. `share` is how full it is, when there is something to compare with. */
export interface Figure {
	value: string;
	detail: string;
	share: number | null;
}

/** What a reading is turned into for the screen. Plain functions of the reading, so the catalog can show them from made-up numbers. */
export function readBox(box: UsageBox, name: string, capacity: { cpus: number | null }): BoxReading {
	const used = box.cpuPercent === null ? null : box.cpuPercent / 100;
	return {
		key: box.container ?? "",
		name,
		kind: box.container ? "project" : "workspace",
		running: box.running,
		cpu: used === null || !capacity.cpus ? null : used / capacity.cpus,
		cpuText: used === null ? "—" : capacity.cpus ? `${Number(used.toFixed(used < 10 ? 1 : 0))} of ${cores(capacity.cpus)}` : percent(box.cpuPercent),
		memory: box.memBytes === null || !box.memLimitBytes ? null : box.memBytes / box.memLimitBytes,
		memoryText: box.memLimitBytes ? `${bytes(box.memBytes)} of ${bytes(box.memLimitBytes)}` : bytes(box.memBytes),
		network: network(box.netRxBytes, box.netTxBytes),
		processes: box.pids,
	};
}

/** CPU or disk pressure, as the runner reports it, from which the runner counts as under heavy load. */
export const HEAVY_PRESSURE = 50;

/** `26 of 32 GB`, or `900 MB of 2 GB` when the units differ. */
function share(part: string, whole: string): string {
	const unit = whole.split(" ")[1];
	return part.endsWith(` ${unit}`) ? `${part.split(" ")[0]} of ${whole}` : `${part} of ${whole}`;
}

/** What all of a runner's containers may use together, as one sentence. Null when it reports none (older runners, direct mode, no reserve). */
export function budgetText(budget: { cpus: number | null; memoryMb: number | null } | null | undefined, machine: { cpus: number; memBytes: number } | null): string | null {
	if (!budget || (budget.cpus === null && budget.memoryMb === null)) return null;
	const parts = [
		budget.cpus !== null ? (machine ? `${Number(budget.cpus.toFixed(2))} of ${cores(machine.cpus)}` : cores(budget.cpus)) : null,
		budget.memoryMb !== null ? (machine ? share(bytes(budget.memoryMb * 2 ** 20), bytes(machine.memBytes)) : bytes(budget.memoryMb * 2 ** 20)) : null,
	].filter(Boolean);
	return `All containers on this runner share up to ${parts.join(" and ")}; the rest is kept for the machine itself.`;
}

/** Where a workspace's limits ask for more than the runner gives all its containers together: what they get instead. */
export function overBudget(limits: Limits, budget: { cpus: number | null; memoryMb: number | null } | null | undefined): string | null {
	if (!budget) return null;
	const over = [
		limits.cpus !== null && budget.cpus !== null && limits.cpus > budget.cpus ? cores(budget.cpus) : null,
		limits.memoryMb !== null && budget.memoryMb !== null && limits.memoryMb > budget.memoryMb ? bytes(budget.memoryMb * 2 ** 20) : null,
	].filter(Boolean);
	return over.length ? `This is more than the runner gives all its containers together, so each gets at most ${over.join(" and ")}.` : null;
}

const sum = (values: (number | null)[]): number | null => (values.every((value) => value === null) ? null : values.reduce<number>((total, value) => total + (value ?? 0), 0));

/**
 * The Resources tab: what the workspace's containers use right now (read every five seconds while the tab is
 * open, never while the window is hidden or the runner is away), its disk, and the limits its containers get.
 */
export class ResourcesState {
	usage = $state.raw<Usage | null>(null);
	/** The first reading is on its way. */
	loading = $state(false);
	error = $state<string | null>(null);
	/** Cores in use and bytes of memory, summed over the containers, oldest first. */
	cpuHistory = $state.raw<number[]>([]);
	memoryHistory = $state.raw<number[]>([]);

	/** The limits as edited: cores, and memory in GB. Null is no limit. */
	cpus = $state<number | null>(null);
	memoryGb = $state<number | null>(null);
	savingLimits = $state(false);
	limitsError = $state<string | null>(null);

	#reading = false;
	#watchers = 0;
	#stop: (() => void) | null = null;

	constructor(
		private readonly session: WorkspaceSession,
		private readonly runner: RunnerSettings,
	) {
		const limits = session.workspace?.limits;
		this.cpus = limits?.cpus ?? null;
		this.memoryGb = mbToGb(limits?.memoryMb ?? null);
	}

	// ── Reading ─────────────────────────────────────────────────────────

	/** The runner can be asked: it is online and the workspace is set up. */
	get live(): boolean {
		return this.session.ready && this.session.runnerOnline;
	}

	/** What is on screen is from before the runner went away. */
	get stale(): boolean {
		return !this.live && this.usage !== null;
	}

	/** False for a runner without containers (direct mode): only the disk is measured. */
	get supported(): boolean {
		return this.usage?.supported ?? true;
	}

	async refresh(): Promise<void> {
		const id = this.session.workspace?.id;
		if (!id || !this.live || this.#reading) return;
		this.#reading = true;
		if (!this.usage) this.loading = true;
		try {
			const usage = await unwrap(api.GET("/v1/workspaces/{ws}/usage", { params: { path: { ws: id } } }));
			this.usage = usage;
			this.error = null;
			if (usage.supported) {
				const running = usage.boxes.filter((box) => box.running);
				this.cpuHistory = [...this.cpuHistory, (sum(running.map((box) => box.cpuPercent)) ?? 0) / 100].slice(-HISTORY);
				this.memoryHistory = [...this.memoryHistory, sum(running.map((box) => box.memBytes)) ?? 0].slice(-HISTORY);
			}
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.#reading = false;
			this.loading = false;
		}
	}

	/** Keeps the numbers fresh while something shows them. Returns the stop function; several tabs' worth of callers share one timer. */
	watch(): () => void {
		this.#watchers++;
		if (!this.#stop) {
			let last = 0;
			const tick = () => {
				if (document.visibilityState !== "visible" || !this.live) return;
				if (!this.supported && Date.now() - last < DISK_ONLY_MS) return;
				last = Date.now();
				void this.refresh();
			};
			const shown = () => {
				last = 0;
				tick();
			};
			tick();
			const timer = setInterval(tick, POLL_MS);
			document.addEventListener("visibilitychange", shown);
			this.#stop = () => {
				clearInterval(timer);
				document.removeEventListener("visibilitychange", shown);
			};
		}
		return () => {
			if (--this.#watchers > 0) return;
			this.#stop?.();
			this.#stop = null;
		};
	}

	// ── What the tab shows ──────────────────────────────────────────────

	/** What one container of this workspace may use: its limit, or else the whole machine. */
	get capacity(): { cpus: number | null; memBytes: number | null } {
		const machine = this.runner.current?.capabilities ?? null;
		return { cpus: this.usage?.limits.cpus ?? machine?.cpus ?? null, memBytes: machine?.memBytes ?? null };
	}

	#title(slug: string | null): string {
		if (!slug) return "Workspace";
		const projects = this.session.containerState;
		return (projects?.bySlug(slug) ?? projects?.closedBySlug(slug))?.title ?? slug;
	}

	/** The workspace's own container first, then the projects'. */
	get boxes(): BoxReading[] {
		const capacity = this.capacity;
		return (this.usage?.boxes ?? []).map((box) => readBox(box, this.#title(box.container), capacity)).sort((a, b) => Number(a.kind === "project") - Number(b.kind === "project"));
	}

	get running(): UsageBox[] {
		return (this.usage?.boxes ?? []).filter((box) => box.running);
	}

	get cpu(): Figure {
		const used = sum(this.running.map((box) => box.cpuPercent));
		const machine = this.runner.current?.capabilities?.cpus ?? null;
		if (used === null) return { value: "—", detail: "not measured", share: null };
		const inCores = used / 100;
		return machine ? { value: percent((inCores / machine) * 100), detail: `${Number(inCores.toFixed(1))} of ${cores(machine)}`, share: inCores / machine } : { value: cores(Number(inCores.toFixed(1))), detail: "all containers", share: null };
	}

	get memory(): Figure {
		const used = sum(this.running.map((box) => box.memBytes));
		const machine = this.capacity.memBytes;
		if (used === null) return { value: "—", detail: "not measured", share: null };
		return { value: bytes(used), detail: machine ? `of ${bytes(machine)}` : "all containers", share: machine ? used / machine : null };
	}

	get network(): Figure {
		const rx = sum(this.running.map((box) => box.netRxBytes));
		const tx = sum(this.running.map((box) => box.netTxBytes));
		if (rx === null && tx === null) return { value: "—", detail: "not measured", share: null };
		return { value: `↓ ${bytes(rx)}`, detail: `↑ ${bytes(tx)} sent`, share: null };
	}

	/** Bytes on disk of one project (open or closed), when the runner reports it on its own. */
	sizeOf(slug: string): number | null {
		// Open projects are listed by name; closed ones are found in the archive.
		const disk = this.usage?.disk;
		return (disk?.projects.find((project) => project.slug === slug) ?? disk?.archived.find((project) => project.slug === slug))?.bytes ?? null;
	}

	/** The disk, by what owns it: workspace files, repositories, each project, then what closed projects still hold. */
	get storage(): StackedSegment[] {
		const disk = this.usage?.disk;
		if (!disk) return [];
		return [
			{ id: "workspace", label: "Workspace files", value: disk.workspaceBytes, text: bytes(disk.workspaceBytes), tone: "violet" },
			{ id: "repos", label: "Repositories", value: disk.reposBytes, text: bytes(disk.reposBytes), tone: "orange" },
			...disk.projects.map((project): StackedSegment => ({ id: `project:${project.slug}`, label: this.#title(project.slug), value: project.bytes, text: bytes(project.bytes), tone: "blue" })),
			{ id: "archived", label: "Closed projects", value: disk.archivedBytes, text: bytes(disk.archivedBytes), tone: "muted" },
		];
	}

	// ── The runner as a whole ───────────────────────────────────────────

	get budget(): { cpus: number | null; memoryMb: number | null; slice: boolean } | null {
		return this.runner.current?.capabilities?.boxBudget ?? null;
	}

	get budgetText(): string | null {
		return budgetText(this.budget, this.runner.current?.capabilities ?? null);
	}

	/** Work on the runner's machine keeps waiting for a CPU or the disk (reported with every pong). */
	get heavyLoad(): boolean {
		const host = this.session.health.host;
		return this.live && ((host?.cpuPressure ?? 0) >= HEAVY_PRESSURE || (host?.ioPressure ?? 0) >= HEAVY_PRESSURE);
	}

	// ── Limits ──────────────────────────────────────────────────────────

	/** Only owners change limits, and only while the runner is there to restart the containers. */
	get canLimit(): boolean {
		return this.session.isOwner && this.live;
	}

	get limitsDraft(): Limits {
		return { cpus: this.cpus, memoryMb: gbToMb(this.memoryGb) };
	}

	/** The edited limits ask for more than the runner's budget, which they are held to. */
	get limitsOverBudget(): string | null {
		return overBudget(this.limitsDraft, this.budget);
	}

	get limitsDirty(): boolean {
		const saved = this.session.workspace?.limits;
		const draft = this.limitsDraft;
		return !!saved && (saved.cpus !== draft.cpus || saved.memoryMb !== draft.memoryMb);
	}

	resetLimits(): void {
		const saved = this.session.workspace?.limits;
		this.cpus = saved?.cpus ?? null;
		this.memoryGb = mbToGb(saved?.memoryMb ?? null);
		this.limitsError = null;
	}

	/** Saves the limits; the containers restart with them. False with `limitsError` set when the API refuses. */
	async saveLimits(): Promise<boolean> {
		this.savingLimits = true;
		this.limitsError = null;
		try {
			const saved = await this.session.update({ limits: this.limitsDraft });
			this.cpus = saved.limits.cpus;
			this.memoryGb = mbToGb(saved.limits.memoryMb);
			this.session.toast(saved.limits.cpus === null && saved.limits.memoryMb === null ? "Limits removed · containers are restarting" : "Limits saved · containers are restarting");
			void this.refresh();
			return true;
		} catch (err) {
			this.limitsError = errorText(err);
			return false;
		} finally {
			this.savingLimits = false;
		}
	}
}
