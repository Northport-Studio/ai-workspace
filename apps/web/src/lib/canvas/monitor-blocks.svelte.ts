/**
 * The monitor blocks of a canvas (`flow`, `cron`, `insight`, `environment`): adding one from the Add menu (pick one of
 * the workspace's monitors or name a new one, which creates it), opening what a block stands for, running a flow,
 * its environment switcher, and the connectors from an environment block to a flow block, which set that flow's
 * environment. What the blocks show comes from the workspace's monitors store, kept live by the workspace channel.
 */
import { goto } from "$app/navigation";
import { connectBlocks, disconnect, isMonitorBlock, monitorIdOf, type Block, type BlockOf, type Edge, type MonitorBlockType } from "@yard/shared/canvas";
import { api, unwrap } from "#lib/api.ts";
import type { CronMonitor, FlowListItem } from "@yard/shared/contract";
import { lastRanLine } from "#lib/monitors/draft-text.ts";
import { cronStatus, flowStatus } from "#lib/monitors/format.ts";
import { monitorsOf, type WorkspaceMonitors } from "#lib/monitors/store.svelte.ts";
import { monitorUi } from "#lib/monitors/ui.svelte.ts";
import type { CanvasState } from "./canvas.svelte.ts";
import type { Point } from "./geometry.ts";

/** What the Add menu calls each kind, and what a new one is called. */
export const MONITOR_KINDS: Record<MonitorBlockType, { label: string; noun: string; fresh: string }> = {
	flow: { label: "Flow", noun: "flow", fresh: "New flow" },
	cron: { label: "Cron monitor", noun: "cron monitor", fresh: "New cron monitor" },
	insight: { label: "Insight", noun: "insight board", fresh: "New insight board" },
	environment: { label: "Environment", noun: "environment", fresh: "production" },
};

/** "Add a flow" is open: pick one of the workspace's, or name a new one. */
export interface PendingMonitor {
	kind: MonitorBlockType;
	at: Point | undefined;
	/** The existing monitor picked; "" for a new one. */
	existing: string;
	name: string;
	busy: boolean;
	error: string | null;
}

export class MonitorBlocks {
	pending = $state.raw<PendingMonitor | null>(null);
	/** Environment → flow connectors already acted on, per document; null until the document's first read. */
	#seen: { doc: string; keys: Set<string> } | null = null;

	constructor(private readonly canvas: CanvasState) {}

	get store(): WorkspaceMonitors {
		return monitorsOf(this.canvas.host.workspaceId);
	}

	/** The person may change the board, and so the monitors on it. */
	get canEdit(): boolean {
		return !this.canvas.host.readOnly;
	}

	/** What a monitor block is called: its monitor's name where it is known, else what the block last knew. */
	titleOf(block: BlockOf<MonitorBlockType>): string | null {
		const id = monitorIdOf(block);
		const s = this.store;
		const name =
			block.type === "flow"
				? (s.details.get(id)?.name ?? s.flow(id)?.name)
				: block.type === "cron"
					? s.cron.find((c) => c.id === id)?.name
					: block.type === "insight"
						? (s.boardDetails.get(id)?.name ?? s.boards.find((b) => b.id === id)?.name)
						: s.environment(id)?.name;
		return name ?? (block.title || null);
	}

	/** The existing monitors of a kind, for "Add …": those not on this board yet first. */
	choices(kind: MonitorBlockType): { value: string; label: string }[] {
		const s = this.store;
		const list =
			kind === "flow" ? s.flows.map((f) => ({ value: f.id, label: f.name })) : kind === "cron" ? s.cron.map((c) => ({ value: c.id, label: c.name })) : kind === "insight" ? s.boards.map((b) => ({ value: b.id, label: b.name })) : s.environments.map((e) => ({ value: e.id, label: e.name }));
		const here = new Set(this.canvas.blocks.filter(isMonitorBlock).map(monitorIdOf));
		return list.filter((item) => !here.has(item.value));
	}

	// ── Adding ─────────────────────────────────────────────────────────

	/** Add → Flow (and the others): asks which, or for a name. */
	ask(kind: MonitorBlockType, at?: Point): void {
		if (this.canvas.readOnly) return this.canvas.refused();
		this.pending = { kind, at, existing: "", name: "", busy: false, error: null };
	}

	cancel(): void {
		this.pending = null;
	}

	/** Puts the picked monitor on the board, or creates the named one first. */
	async confirm(): Promise<void> {
		const p = this.pending;
		if (!p || p.busy) return;
		this.pending = { ...p, busy: true, error: null };
		try {
			let id: string | null = p.existing;
			let title = this.choices(p.kind).find((c) => c.value === id)?.label ?? "";
			if (!id) {
				title = p.name.trim() || MONITOR_KINDS[p.kind].fresh;
				id = await this.#create(p.kind, title);
				if (!id) return;
			}
			this.pending = null;
			this.add(p.kind, id, title, p.at);
		} catch (err) {
			this.pending = { ...p, busy: false, error: (err as Error).message || "That did not work." };
		}
	}

	async #create(kind: MonitorBlockType, name: string): Promise<string | null> {
		const s = this.store;
		if (kind === "flow") return (await s.createFlow({ name, steps: [], environmentId: s.environments.find((e) => e.isDefault)?.id ?? null })).id;
		if (kind === "cron") return (await s.createCron({ name, schedule: "1d" })).id;
		if (kind === "environment") return (await s.createEnvironment(name)).id;
		// A board reads one database: without one connected it is made in the Monitors view.
		const source = await this.#firstSource();
		if (!source) {
			this.pending = null;
			this.canvas.host.toast("An insight board needs a database to ask. Add a stat instead (Add, then Stat): its form connects one.");
			return null;
		}
		return (await s.createBoard(name, source)).id;
	}

	async #firstSource(): Promise<string | null> {
		const sources = (await unwrap(api.GET("/v1/workspaces/{ws}/insights/sources", { params: { path: { ws: this.store.workspaceId } } }))).sources;
		return sources[0]?.id ?? null;
	}

	/** A block for a monitor (made from the Add menu, or by an agent with `yard-canvas monitor`). */
	add(kind: MonitorBlockType, id: string, title: string, at?: Point): Block | null {
		const input = kind === "environment" ? { type: kind, environmentId: id, title } : { type: kind, monitorId: id, title };
		return this.canvas.addMonitorBlock(input as never, at);
	}

	// ── Drafts and linked files ────────────────────────────────────────

	/** The project that made a monitor and has not merged it yet, by name. */
	projectOf(containerId: string | null | undefined): string | null {
		return containerId ? (this.canvas.host.projects?.find((project) => project.id === containerId)?.title ?? "a project") : null;
	}

	/** "Open" on a draft's block: the monitor with "Needs you" beside it. */
	openDraft(block: BlockOf<MonitorBlockType>): void {
		if (block.type === "insight") return;
		monitorUi.openDraft(block.type, monitorIdOf(block));
	}

	/** "Turn on" on a ready draft's block. */
	async turnOn(block: BlockOf<MonitorBlockType>): Promise<void> {
		if (block.type === "insight") return;
		try {
			await this.store.turnOn(block.type, monitorIdOf(block));
		} catch (err) {
			this.canvas.host.toast(`${this.titleOf(block) ?? "The draft"} was not turned on: ${(err as Error).message}`, "error");
		}
	}

	/** The draft monitors with a block on this board, once each: what the line above the board counts. */
	get drafts(): { count: number; ready: number } {
		const s = this.store;
		const seen = new Set<string>();
		let count = 0;
		let ready = 0;
		for (const block of this.canvas.blocks) {
			if (!isMonitorBlock(block) || block.type === "insight") continue;
			const id = monitorIdOf(block);
			if (seen.has(id)) continue;
			seen.add(id);
			const monitor = s.monitor(block.type, id);
			if (!monitor || monitor.liveAt || monitor.containerId) continue;
			count++;
			if (monitor.ready) ready++;
		}
		return { count, ready };
	}

	/**
	 * What the board's list says about a monitor block: a draft says so, a running one its state; a cron monitor's
	 * quiet text is when its job last ran.
	 */
	listState(block: Block): { label: string; tone: "ok" | "warn" | "danger" | "info" | "neutral" } | undefined {
		if (!isMonitorBlock(block) || block.type === "insight") return undefined;
		const monitor = this.store.monitor(block.type, monitorIdOf(block));
		if (!monitor) return undefined;
		if (!monitor.liveAt) return monitor.ready ? { label: "Draft, ready", tone: "neutral" } : { label: `Draft, needs ${monitor.missing.length} ${monitor.missing.length === 1 ? "value" : "values"}`, tone: "warn" };
		if (block.type === "flow") return flowStatus(monitor as FlowListItem, this.store.live.has(monitor.id));
		if (block.type === "cron") return cronStatus((monitor as CronMonitor).active ? (monitor as CronMonitor).status : "paused");
		return undefined;
	}

	listDetail(block: Block): string | undefined {
		if (!isMonitorBlock(block) || block.type === "insight") return undefined;
		const monitor = this.store.monitor(block.type, monitorIdOf(block));
		if (!monitor) return undefined;
		const changed = monitor.changedCount ? `${monitor.changedCount} linked ${monitor.changedCount === 1 ? "file" : "files"} changed` : "";
		const last = block.type === "cron" && monitor.liveAt ? lastRanLine((monitor as CronMonitor).lastPingAt, (monitor as CronMonitor).lastDurationMs) : "";
		return [last, changed].filter(Boolean).join(". ") || undefined;
	}

	// ── Opening and running ────────────────────────────────────────────

	/** Where a block's monitor is edited. */
	hrefOf(block: BlockOf<MonitorBlockType>): string | null {
		const id = monitorIdOf(block);
		// A52: on the Canvas app a flow or cron monitor is an automation (its page takes the old id), an environment the health checks.
		const objects = this.canvas.objectsBase;
		if (objects && block.type !== "insight") {
			return block.type === "environment" ? `${objects}/automations?tab=health` : `${objects}/automations?automation=${encodeURIComponent(id)}`;
		}
		const base = this.canvas.host.monitorsHref;
		if (!base) return null;
		return block.type === "flow" ? `${base}/flows/${id}` : block.type === "cron" ? `${base}/cron/${id}` : block.type === "insight" ? `${base}/insights/${id}` : `${base}?section=environments`;
	}

	open(block: BlockOf<MonitorBlockType>): void {
		// A draft opens with "Needs you" beside it; a running monitor opens its page.
		if (block.type !== "insight") {
			const monitor = this.store.monitor(block.type, monitorIdOf(block));
			if (monitor && !monitor.liveAt) return this.openDraft(block);
		}
		const href = this.hrefOf(block);
		if (href) void goto(href);
	}

	async run(block: BlockOf<"flow">): Promise<void> {
		try {
			const run = await this.store.runFlow(block.monitorId);
			if (run.status !== "passed") this.canvas.host.toast(`${this.titleOf(block) ?? "The flow"}: ${run.status === "inconclusive" ? "inconclusive, the computer could not tell" : "failed"}.`, run.status === "inconclusive" ? "default" : "error");
		} catch (err) {
			this.canvas.host.toast(`The flow could not run: ${(err as Error).message}`, "error");
		}
	}

	/**
	 * The flow block's environment switcher: sets the flow's environment, and keeps the board's connectors saying the
	 * same (one from that environment's block, none from the others).
	 */
	async setEnvironment(block: BlockOf<"flow">, environmentId: string | null): Promise<void> {
		try {
			await this.store.patchFlow(block.monitorId, { environmentId });
		} catch (err) {
			return this.canvas.host.toast(`The environment did not change: ${(err as Error).message}`, "error");
		}
		if (this.canvas.readOnly) return;
		const envBlocks = this.canvas.blocks.filter((b): b is BlockOf<"environment"> => b.type === "environment");
		const wanted = envBlocks.find((b) => b.environmentId === environmentId);
		this.canvas.editEdges((doc, origin) => {
			for (const env of envBlocks) if (env !== wanted) disconnect(doc, { from: env.id, to: block.id }, origin);
			if (wanted) connectBlocks(doc, wanted.id, block.id, { by: this.canvas.host.user.name, byId: this.canvas.host.user.id }, origin);
			if (wanted) this.#remember(this.#key(wanted.id, block.id));
		}, "set environment");
	}

	// ── Connectors ─────────────────────────────────────────────────────

	#key = (from: string, to: string) => `${from}>${to}`;

	#remember(key: string): void {
		if (key) this.#seen?.keys.add(key);
	}

	/**
	 * The connectors changed: a new one from an environment block to a flow block (an agent's `yard-canvas connect`,
	 * or someone else's switcher) sets that flow's environment. The connectors a document already had when it was
	 * read are not acted on; nor are any for a viewer.
	 */
	connectorsChanged(docId: string, edges: readonly Edge[], byId: ReadonlyMap<string, Block>): void {
		const pairs = edges.flatMap((edge) => {
			const from = byId.get(edge.from);
			const to = byId.get(edge.to);
			return from?.type === "environment" && to?.type === "flow" ? [{ key: this.#key(from.id, to.id), env: from, flow: to }] : [];
		});
		if (this.#seen?.doc !== docId) {
			this.#seen = { doc: docId, keys: new Set(pairs.map((p) => p.key)) };
			return;
		}
		const seen = this.#seen;
		for (const pair of pairs) {
			if (seen.keys.has(pair.key)) continue;
			seen.keys.add(pair.key);
			if (!this.canEdit) continue;
			const current = this.store.details.get(pair.flow.monitorId)?.environmentId ?? this.store.flow(pair.flow.monitorId)?.environmentId;
			if (current === pair.env.environmentId) continue;
			void this.store.patchFlow(pair.flow.monitorId, { environmentId: pair.env.environmentId }).catch(() => {});
		}
		// A connector that went may come back (undo): it counts as new again then.
		const now = new Set(pairs.map((p) => p.key));
		for (const key of [...seen.keys]) if (!now.has(key)) seen.keys.delete(key);
	}

	// ── Deleting ───────────────────────────────────────────────────────

	/** The monitors the chosen blocks stand for (once each), for "Delete the monitors too". */
	monitorsOf(blocks: readonly Block[]): { type: MonitorBlockType; id: string; title: string }[] {
		const out = new Map<string, { type: MonitorBlockType; id: string; title: string }>();
		for (const block of blocks) if (isMonitorBlock(block)) out.set(monitorIdOf(block), { type: block.type, id: monitorIdOf(block), title: this.titleOf(block) ?? MONITOR_KINDS[block.type].label });
		return [...out.values()];
	}

	/** Deletes the monitors themselves (after their blocks went). What could not be deleted is said. */
	async deleteMonitors(list: { type: MonitorBlockType; id: string; title: string }[]): Promise<void> {
		const s = this.store;
		const failed: string[] = [];
		for (const m of list) {
			try {
				if (m.type === "flow") await s.deleteFlow(m.id);
				else if (m.type === "cron") await s.deleteCron(m.id);
				else if (m.type === "insight") await s.deleteBoard(m.id);
				else await s.deleteEnvironment(m.id);
			} catch {
				failed.push(m.title);
			}
		}
		if (failed.length) this.canvas.host.toast(`Not deleted: ${failed.join(", ")}. Their blocks are gone from the canvas.`, "error");
	}
}
