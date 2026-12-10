import { effectiveLimits } from "@yard/shared";
import type { components } from "@yard/shared/client";
import type { StackedSegment } from "@yard/shared/ui";
import { channels } from "@yard/shared/protocol";
import { api, unwrap } from "#lib/api.ts";
import { live } from "#lib/realtime/live.ts";
import { errorText } from "#lib/format/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { bytes, cores, gbToMb, mbToGb, network, percent } from "./format.ts";
import type { RunnerSettings } from "./runner.svelte.ts";

export type Usage = components["schemas"]["WorkspaceUsage"];
export type UsageBox = Usage["boxes"][number];
export type Limits = components["schemas"]["WorkspaceLimits"];
export type ProjectLimits = components["schemas"]["ContainerLimits"];

/** One open project's box as the Projects list shows it: what it gets, and which of that is its own. */
export interface ProjectBox {
	id: string;
	slug: string;
	title: string;
	own: ProjectLimits;
	overridden: boolean;
	/** "2 cores, 8 GB, 1 GB /dev/shm", with "no limit" for what is not capped. */
	text: string;
}

/** "2 cores, 8 GB, 1 GB /dev/shm" for what a box gets. */
export function limitsText(limits: { cpus: number | null; memoryMb: number | null; shmMb: number }): string {
	return [limits.cpus ? cores(limits.cpus) : "no CPU limit", limits.memoryMb ? bytes(limits.memoryMb * 1024 ** 2) : "no memory limit", `${bytes(limits.shmMb * 1024 ** 2)} /dev/shm`].join(", ");
}

/** Readings kept for the sparklines: one per new report of the runner (every 30 s at most while the numbers move). */
const HISTORY = 24;
/** No two readings closer than this, however many events come. */
const GAP_MS = 5000;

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
	/** The most memory it used since it started, when measured. */
	peak: string | null;
	/** Memory kills in it in the last 24 hours. */
	kills: number;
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
		cpuText: used === null ? "None" : capacity.cpus ? `${Number(used.toFixed(used < 10 ? 1 : 0))} of ${cores(capacity.cpus)}` : percent(box.cpuPercent),
		memory: box.memBytes === null || !box.memLimitBytes ? null : box.memBytes / box.memLimitBytes,
		memoryText: box.memLimitBytes ? `${bytes(box.memBytes)} of ${bytes(box.memLimitBytes)}` : bytes(box.memBytes),
		network: network(box.netRxBytes, box.netTxBytes),
		processes: box.pids,
		peak: box.memPeakBytes ? bytes(box.memPeakBytes) : null,
		kills: box.oomKills24h ?? 0,
	};
}

const sum = (values: (number | null)[]): number | null => (values.every((value) => value === null) ? null : values.reduce<number>((total, value) => total + (value ?? 0), 0));

/**
 * The Resources tab: what the workspace's containers use right now (read again whenever the runner reports new
 * numbers while the tab is open, never while the window is hidden or the runner is away), its disk, and the limits its containers get.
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
	/** How far a check run (`yard run --memory`) may raise the memory limit, in GB. Null is off. */
	checkGb = $state<number | null>(null);
	/** `/dev/shm` of each container, in MB. Null is the default (1 GB, at most half the memory limit). */
	shmMb = $state<number | null>(null);

	/** The project whose own limits are being edited (its slug), and the draft: cores, memory in GB, `/dev/shm` in MB. */
	editing = $state<string | null>(null);
	projectDraft = $state<{ cpus: number | null; memoryGb: number | null; shmMb: number | null }>({ cpus: null, memoryGb: null, shmMb: null });
	savingProject = $state(false);
	projectError = $state<string | null>(null);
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
		this.checkGb = mbToGb(limits?.checkMemoryMb ?? null);
		this.shmMb = limits?.shmMb ?? null;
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

	/**
	 * Keeps the numbers fresh while something shows them: read again when the runner reports new ones for this workspace
	 * (`workspace.usage`), a project or the runner changes, or the window is shown again; never while it is hidden.
	 * Returns the stop function; several tabs' worth of callers share one subscription.
	 */
	watch(): () => void {
		this.#watchers++;
		const id = this.session.workspace?.id;
		if (!this.#stop && id) {
			const tick = () => {
				if (document.visibilityState === "visible" && this.live) void this.refresh();
			};
			const stopLive = live({
				channels: [channels.workspace(id)],
				matches: (e) => e.name === "workspace.usage" || e.name === "runner.status" || (e.name === "container.status" && !(e.payload as { tick?: boolean } | null)?.tick),
				load: tick,
				gapMs: GAP_MS,
			});
			document.addEventListener("visibilitychange", tick);
			this.#stop = () => {
				stopLive();
				document.removeEventListener("visibilitychange", tick);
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
		if (used === null) return { value: "None", detail: "not measured", share: null };
		const inCores = used / 100;
		return machine ? { value: percent((inCores / machine) * 100), detail: `${Number(inCores.toFixed(1))} of ${cores(machine)}`, share: inCores / machine } : { value: cores(Number(inCores.toFixed(1))), detail: "all containers", share: null };
	}

	get memory(): Figure {
		const used = sum(this.running.map((box) => box.memBytes));
		const machine = this.capacity.memBytes;
		if (used === null) return { value: "None", detail: "not measured", share: null };
		// The peak of the container that went highest: what a limit has to fit.
		const peaks = this.running.map((box) => box.memPeakBytes ?? null).filter((peak): peak is number => peak !== null);
		const peak = peaks.length ? `peak ${bytes(Math.max(...peaks))}` : null;
		const of = machine ? `of ${bytes(machine)}` : "all containers";
		return { value: bytes(used), detail: peak ? `${peak}, ${of}` : of, share: machine ? used / machine : null };
	}

	/** Processes the kernel ended for memory in the last 24 hours, in all containers, and the newest one. */
	get kills(): { count: number; last: { command: string | null; at: string; box: string } | null } {
		const boxes = this.usage?.boxes ?? [];
		let last: { command: string | null; at: string; box: string } | null = null;
		for (const box of boxes) if (box.lastOomKill && (!last || box.lastOomKill.at > last.at)) last = { ...box.lastOomKill, box: this.#title(box.container) };
		return { count: boxes.reduce((total, box) => total + (box.oomKills24h ?? 0), 0), last };
	}

	get network(): Figure {
		const rx = sum(this.running.map((box) => box.netRxBytes));
		const tx = sum(this.running.map((box) => box.netTxBytes));
		if (rx === null && tx === null) return { value: "None", detail: "not measured", share: null };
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
			{ id: "workspace", label: "Workspace files", value: disk.workspaceBytes, text: bytes(disk.workspaceBytes), tone: "darkest" },
			{ id: "repos", label: "Repositories", value: disk.reposBytes, text: bytes(disk.reposBytes), tone: "dark" },
			...disk.projects.map((project): StackedSegment => ({ id: `project:${project.slug}`, label: this.#title(project.slug), value: project.bytes, text: bytes(project.bytes), tone: "mid" })),
			{ id: "archived", label: "Closed projects", value: disk.archivedBytes, text: bytes(disk.archivedBytes), tone: "muted" },
		];
	}

	// ── Limits ──────────────────────────────────────────────────────────

	/** Only owners change limits, and only while the runner is there to restart the containers. */
	get canLimit(): boolean {
		return this.session.isOwner && this.live;
	}

	/** What check runs may borrow only means something on top of a memory limit, and is at least that limit. */
	get checkDraftGb(): number | null {
		return this.memoryGb === null || this.checkGb === null ? null : Math.max(this.checkGb, this.memoryGb);
	}

	get limitsDraft(): Limits {
		return { cpus: this.cpus, memoryMb: gbToMb(this.memoryGb), checkMemoryMb: gbToMb(this.checkDraftGb), shmMb: this.shmMb };
	}

	get limitsDirty(): boolean {
		const saved = this.session.workspace?.limits;
		const draft = this.limitsDraft;
		return !!saved && (saved.cpus !== draft.cpus || saved.memoryMb !== draft.memoryMb || (saved.checkMemoryMb ?? null) !== draft.checkMemoryMb || (saved.shmMb ?? null) !== draft.shmMb);
	}

	/** Only the check-run headroom changed: the containers keep running. */
	get onlyCheckChanged(): boolean {
		const saved = this.session.workspace?.limits;
		const draft = this.limitsDraft;
		return !!saved && saved.cpus === draft.cpus && saved.memoryMb === draft.memoryMb && (saved.shmMb ?? null) === draft.shmMb;
	}

	/** `/dev/shm` the containers get with the draft: the one set, or the default for the memory limit. */
	get shmEffectiveMb(): number {
		return effectiveLimits({ cpus: this.cpus, memoryMb: gbToMb(this.memoryGb), shmMb: this.shmMb }).shmMb;
	}

	resetLimits(): void {
		const saved = this.session.workspace?.limits;
		this.cpus = saved?.cpus ?? null;
		this.memoryGb = mbToGb(saved?.memoryMb ?? null);
		this.checkGb = mbToGb(saved?.checkMemoryMb ?? null);
		this.shmMb = saved?.shmMb ?? null;
		this.limitsError = null;
	}

	// ── Projects' own limits ────────────────────────────────────────────

	/** Each open project's box: what it gets (its own limits over the workspace's), in the order of the sidebar. */
	get projects(): ProjectBox[] {
		const saved = this.session.workspace?.limits ?? null;
		return (this.session.containerState?.items ?? []).map((project) => {
			const own = project.limits ?? { cpus: null, memoryMb: null, shmMb: null };
			return { id: project.id, slug: project.slug, title: project.title, own, overridden: own.cpus !== null || own.memoryMb !== null || own.shmMb !== null, text: limitsText(effectiveLimits(saved, own)) };
		});
	}

	/** Opens one project's own limits (closing another's), with its saved values as the draft. */
	editProject(slug: string | null): void {
		this.editing = slug;
		this.projectError = null;
		const own = slug ? this.projects.find((project) => project.slug === slug)?.own : null;
		this.projectDraft = { cpus: own?.cpus ?? null, memoryGb: mbToGb(own?.memoryMb ?? null), shmMb: own?.shmMb ?? null };
	}

	/** Saves the project's own limits (all null: back to the workspace's). Its box restarts with them. */
	async saveProject(clear = false): Promise<boolean> {
		const project = this.projects.find((item) => item.slug === this.editing);
		const containers = this.session.containerState;
		if (!project || !containers) return false;
		this.savingProject = true;
		this.projectError = null;
		try {
			const limits = clear ? { cpus: null, memoryMb: null, shmMb: null } : { cpus: this.projectDraft.cpus, memoryMb: gbToMb(this.projectDraft.memoryGb), shmMb: this.projectDraft.shmMb };
			if (!(await containers.setLimits(project.id, limits))) {
				this.projectError = containers.error ?? "The limits could not be saved.";
				return false;
			}
			this.session.toast(clear ? `“${project.title}” uses the workspace's limits. Its container restarts.` : `Limits for “${project.title}” saved. Its container restarts.`);
			this.editing = null;
			return true;
		} finally {
			this.savingProject = false;
		}
	}

	/** Saves the limits; the containers restart with them. False with `limitsError` set when the API refuses. */
	async saveLimits(): Promise<boolean> {
		this.savingLimits = true;
		this.limitsError = null;
		try {
			const quiet = this.onlyCheckChanged;
			const saved = await this.session.update({ limits: this.limitsDraft });
			this.cpus = saved.limits.cpus;
			this.memoryGb = mbToGb(saved.limits.memoryMb);
			this.checkGb = mbToGb(saved.limits.checkMemoryMb ?? null);
			this.shmMb = saved.limits.shmMb ?? null;
			this.session.toast(quiet ? "Saved" : saved.limits.cpus === null && saved.limits.memoryMb === null ? "Limits removed. Containers are restarting." : "Limits saved. Containers are restarting.");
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
