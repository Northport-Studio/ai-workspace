import type { components } from "@yard/shared/client";
import type { ContainerUsageRow } from "@yard/shared/ui";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { channels } from "@yard/shared/protocol";
import { errorText } from "#lib/format/nav.ts";
import { live } from "#lib/realtime/live.ts";
import { bytes, cores, percent } from "./format.ts";

export type OrgUsage = components["schemas"]["OrgUsage"];
type WorkspaceEntry = OrgUsage["workspaces"][number];

/** No two readings closer than this, however many events come (every workspace of the org reports on its own). */
const GAP_MS = 10_000;

/** A figure for a tile. */
export interface UsageTotal {
	label: string;
	value: string;
	detail: string;
}

/** The tiles at the top: what the organization's runners report altogether. */
export function usageTotals(usage: OrgUsage): UsageTotal[] {
	const t = usage.totals;
	const measured = usage.workspaces.filter((w) => w.usage?.supported).length;
	const workspaces = usage.workspaces.length;
	return [
		{ label: "Computers online", value: String(t.runnersOnline), detail: `${workspaces} ${workspaces === 1 ? "workspace" : "workspaces"}` },
		{ label: "Containers running", value: String(t.containersRunning), detail: measured ? `in ${measured} measured ${measured === 1 ? "workspace" : "workspaces"}` : "CPU and memory not measured" },
		{ label: "CPU", value: measured ? cores(t.cpuPercent / 100) : "None", detail: measured ? `${percent(t.cpuPercent)} of one core` : "not measured" },
		{ label: "Memory", value: measured ? bytes(t.memBytes) : "None", detail: measured ? "in use right now" : "not measured" },
		{ label: "Storage", value: bytes(t.diskBytes), detail: "on the computers' disks" },
		// Traffic of the free subdomains through the public edge this month, while there is an edge.
		...(usage.publicHosting
			? [{ label: "Free subdomains", value: bytes(usage.publicHosting.bytes), detail: `of ${bytes(usage.publicHosting.limitBytes)} this month, ${usage.publicHosting.labels} of ${usage.publicHosting.labelLimit} names` }]
			: []),
	];
}

/** One workspace's rows: its own container and each project's, or one row that says why there are no numbers. */
export function usageRows(entry: WorkspaceEntry, href: string): ContainerUsageRow[] {
	const base = { workspace: entry.name, href, runner: entry.runner?.name ?? null, runnerOnline: entry.runner?.online ?? false, cpu: null, memory: null, cpuText: "None", memoryText: "None" };
	const usage = entry.usage;
	const one = (state: ContainerUsageRow["state"], note: string, diskText = ""): ContainerUsageRow[] => [{ ...base, key: `${entry.id}:`, project: null, state, note, diskText }];
	if (!entry.runner) return one("no-runner", "This workspace has no computer.");
	if (!entry.runner.online) return one("offline", "Its computer is offline, so nothing can be measured.");
	if (entry.error || !usage) return one("error", entry.error ?? "The computer did not report anything.");

	const disk = usage.disk;
	const diskOf = (slug: string | null) => (slug === null ? disk.workspaceBytes + disk.reposBytes : (disk.projects.find((p) => p.slug === slug)?.bytes ?? null));
	if (!usage.supported) {
		// Direct mode: no containers around the workspace, so only the disk is known.
		const projects = disk.projects.map((p) => ({ ...base, key: `${entry.id}:${p.slug}`, project: p.slug, state: "unmeasured" as const, note: "CPU and memory are not measured on this computer", diskText: bytes(p.bytes) }));
		return [...one("unmeasured", "CPU and memory are not measured on this computer (direct mode)", bytes(diskOf(null))), ...projects];
	}
	const boxes = [...usage.boxes].sort((a, b) => (a.container === null ? -1 : b.container === null ? 1 : a.container.localeCompare(b.container)));
	const cpus = usage.limits.cpus;
	return boxes.map((box) => {
		const used = box.cpuPercent === null ? null : box.cpuPercent / 100;
		return {
			...base,
			key: `${entry.id}:${box.container ?? ""}`,
			project: box.container,
			state: box.running ? "running" : "stopped",
			cpu: used === null || !cpus ? null : used / cpus,
			cpuText: used === null ? "None" : cpus ? `${Number(used.toFixed(1))} of ${cpus}` : percent(box.cpuPercent),
			memory: box.memBytes === null || !box.memLimitBytes ? null : box.memBytes / box.memLimitBytes,
			memoryText: box.memLimitBytes ? `${bytes(box.memBytes)} of ${bytes(box.memLimitBytes)}` : bytes(box.memBytes),
			diskText: bytes(diskOf(box.container)),
		} satisfies ContainerUsageRow;
	});
}

/**
 * Org settings → Usage: what every workspace of the organization uses, read from the runners that are online.
 * Read again on the org's events while the page is open and the window visible (at most every ten seconds).
 */
export class OrgUsageState {
	usage = $state.raw<OrgUsage | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	/** Only admins may read it. */
	forbidden = $state(false);
	#reading = false;

	constructor(private readonly orgId: () => string | undefined) {}

	/** The last reading failed, so what is on screen is older than it looks. */
	get stale(): boolean {
		return this.usage !== null && this.error !== null;
	}

	async load(): Promise<void> {
		const org = this.orgId();
		if (!org || this.#reading) return;
		this.#reading = true;
		this.loading = this.usage === null;
		try {
			this.usage = (await unwrap(api.GET("/v1/orgs/{org}/usage", { params: { path: { org } } }))) as OrgUsage;
			this.error = null;
		} catch (err) {
			if (err instanceof ApiRequestError && (err.status === 403 || err.status === 404)) this.forbidden = true;
			this.error = errorText(err);
		} finally {
			this.#reading = false;
			this.loading = false;
		}
	}

	/**
	 * Reads now, then again when the org's channel says numbers or states moved (`workspace.usage`, a runner or a
	 * workspace changed) or the window is shown again, never while it is hidden. Returns the stop function.
	 */
	watch(): () => void {
		const tick = () => {
			if (document.visibilityState === "visible" && !this.forbidden) void this.load();
		};
		const org = this.orgId();
		let first = true;
		const stopLive = org
			? live({
					channels: [channels.org(org)],
					matches: (e) => e.name === "workspace.usage" || e.name === "runner.status" || e.name === "workspace.status",
					load: () => (first ? ((first = false), void this.load()) : tick()),
					gapMs: GAP_MS,
				})
			: () => {};
		document.addEventListener("visibilitychange", tick);
		return () => {
			stopLive();
			document.removeEventListener("visibilitychange", tick);
		};
	}
}
