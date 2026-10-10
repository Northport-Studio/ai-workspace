import { RequestError } from "@yard/shared";
import { docIds, parseDocId } from "@yard/shared/canvas";
import type { ContainerOutputs, MergeOutputsResult, MonitorKind, MonitorOutput, MonitorSource, MonitorsWaiting } from "@yard/shared/contract";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { canvasSheet, container, cronMonitor, flow, monitorEnvironment, monitorEnvVar, repo, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { ensureBoards, FIRST_SHEET_NAME, sheetPlace } from "../sheets.ts";
import { type PlacedMonitor, placeMonitorBlocks } from "./blocks.ts";
import type { CronRow } from "./cron.ts";
import { deleteEnvironment, type EnvironmentRow, environmentMissing, knownEnvironments, turnOnEnvironment } from "./environments.ts";
import type { FlowRow } from "./flows.ts";

/**
 * Draft monitors (docs/monitors.md → Drafts): what an agent drafted on a board tab or made in a project, before a
 * person turned it on. This is where the three kinds are treated as one list: which drafts a tab or a project has,
 * what each still needs, turning the ready ones on, and merging a project's into the workspace.
 */

type Draft = { kind: "flow"; row: FlowRow } | { kind: "cron"; row: CronRow } | { kind: "environment"; row: EnvironmentRow };
type DraftItem = Draft & { id: string; name: string; missing: string[]; containerId: string | null; docId: string | null };

type ContainerRef = { id: string; workspaceId: string; slug: string; sourceSheetId: string | null };

/** Environments first: a flow turned on in the same go then finds its environment live. */
const ORDER: Record<MonitorKind, number> = { environment: 0, flow: 1, cron: 2 };

export class MonitorDrafts {
	constructor(private readonly deps: AppDeps) {}

	/** The drafts of a workspace, each with what it still needs. `where` narrows them to a project, a tab or some ids. */
	private async drafts(workspaceId: string, where: { containerId?: string; docId?: string; ids?: string[] } = {}): Promise<DraftItem[]> {
		const { db, monitors } = this.deps;
		const [flows, crons, envs] = await Promise.all([
			db.select().from(flow).where(and(eq(flow.workspaceId, workspaceId), isNull(flow.liveAt))),
			db.select().from(cronMonitor).where(and(eq(cronMonitor.workspaceId, workspaceId), isNull(cronMonitor.liveAt))),
			db.select().from(monitorEnvironment).where(and(eq(monitorEnvironment.workspaceId, workspaceId), isNull(monitorEnvironment.liveAt))),
		]);
		const known = flows.length ? await knownEnvironments(this.deps, workspaceId) : null;
		const vars = envs.length ? await db.select().from(monitorEnvVar).where(inArray(monitorEnvVar.environmentId, envs.map((e) => e.id))) : [];
		const all: DraftItem[] = [
			...envs.map((row) => ({ kind: "environment" as const, row, id: row.id, name: row.name, missing: environmentMissing(row, vars), containerId: row.containerId, docId: row.docId })),
			...flows.map((row) => ({ kind: "flow" as const, row, id: row.id, name: row.name, missing: monitors.flows.missing(row, known!), containerId: row.containerId, docId: row.docId })),
			...crons.map((row) => ({ kind: "cron" as const, row, id: row.id, name: row.name, missing: [] as string[], containerId: row.containerId, docId: row.docId })),
		];
		return all
			.filter((d) => (where.containerId === undefined || d.containerId === where.containerId) && (where.docId === undefined || (d.docId === where.docId && !d.containerId)) && (!where.ids || where.ids.includes(d.id)))
			.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.name.localeCompare(b.name));
	}

	private async outputs(items: DraftItem[], live = false): Promise<MonitorOutput[]> {
		const sources = new Map<string, MonitorSource[]>();
		for (const kind of ["flow", "cron", "environment"] as const) {
			const found = await this.deps.monitors.sources.forMonitors(kind, items.filter((d) => d.kind === kind).map((d) => d.id));
			for (const [id, list] of found) sources.set(id, list);
		}
		const now = new Date().toISOString();
		return items.map((d) => ({ kind: d.kind, id: d.id, name: d.name, liveAt: live ? now : null, ready: d.missing.length === 0, missing: d.missing, sources: sources.get(d.id) ?? [] }));
	}

	private async turnOnOne(d: DraftItem, place?: { docId: string | null }): Promise<void> {
		if (d.kind === "flow") await this.deps.monitors.flows.turnOn(d.row, place);
		else if (d.kind === "cron") await this.deps.monitors.cron.turnOn(d.row, place);
		else {
			await turnOnEnvironment(this.deps, d.row, place);
			this.deps.broker.publish(`ws:${d.row.workspaceId}`, "monitor.changed", { workspaceId: d.row.workspaceId, kind: "environment", id: d.id });
		}
	}

	/** The document of a board tab a person may open (`sheetId` null: the first tab), or null. */
	async docOf(workspaceId: string, userId: string, sheetId: string | null): Promise<string | null> {
		return (await sheetPlace(this.deps.db, userId, workspaceId, sheetId))?.docId ?? null;
	}

	/**
	 * "Turn on N ready" on a tab (`sheetId`, null for the first tab), or the drafts named. The ones that still need
	 * values are left as they are and returned as `waiting`. A project's drafts are not turned on here: they are merged.
	 */
	async turnOn(workspaceId: string, userId: string, input: { sheetId?: string | null; ids?: string[] }): Promise<{ turnedOn: MonitorOutput[]; waiting: MonitorOutput[] }> {
		let where: { docId?: string; ids?: string[] } = {};
		if (input.sheetId !== undefined) {
			const docId = await this.docOf(workspaceId, userId, input.sheetId);
			if (!docId) throw new RequestError(404, "sheet_not_found");
			where = { docId };
		}
		if (input.ids) where = { ...where, ids: input.ids };
		if (input.sheetId === undefined && !input.ids) throw new RequestError(400, "invalid_request", "Name a tab (sheetId) or the drafts (ids) to turn on.");
		const items = (await this.drafts(workspaceId, where)).filter((d) => !d.containerId);
		const ready = items.filter((d) => d.missing.length === 0);
		for (const d of ready) await this.turnOnOne(d);
		return { turnedOn: await this.outputs(ready, true), waiting: await this.outputs(items.filter((d) => d.missing.length > 0)) };
	}

	/**
	 * What waits for a person, for the Monitors page and the sidebar's count: per board tab its drafts, per project
	 * its unmerged monitors. A tab the person may not open is not told to them.
	 */
	async waiting(workspaceId: string, userId: string): Promise<MonitorsWaiting> {
		const { db } = this.deps;
		const items = await this.drafts(workspaceId);
		const boards: MonitorsWaiting["boards"] = [];
		const onTabs = new Map<string, DraftItem[]>();
		for (const d of items) if (!d.containerId && d.docId) onTabs.set(d.docId, [...(onTabs.get(d.docId) ?? []), d]);
		if (onTabs.size) {
			const allBoards = await ensureBoards(db, workspaceId);
			const sheets = await db.select().from(canvasSheet).where(eq(canvasSheet.workspaceId, workspaceId));
			for (const [docId, list] of onTabs) {
				const ref = parseDocId(docId);
				if (!ref || ref.container || ref.workspaceId !== workspaceId) continue;
				if (!(await sheetPlace(db, userId, workspaceId, ref.sheet))) continue;
				const sheet = ref.sheet ? sheets.find((s) => s.id === ref.sheet) : null;
				const board = ref.sheet ? allBoards.find((b) => b.id === sheet?.boardId) : allBoards.find((b) => b.first);
				boards.push({ sheetId: ref.sheet, docId, boardId: board?.id ?? null, boardName: board?.name ?? "", tabName: sheet?.name ?? FIRST_SHEET_NAME, count: list.length, ready: list.filter((d) => d.missing.length === 0).length });
			}
			boards.sort((a, b) => a.boardName.localeCompare(b.boardName) || a.tabName.localeCompare(b.tabName));
		}
		const inProjects = new Map<string, DraftItem[]>();
		for (const d of items) if (d.containerId) inProjects.set(d.containerId, [...(inProjects.get(d.containerId) ?? []), d]);
		const rows = inProjects.size ? await db.select({ id: container.id, slug: container.slug, title: container.title }).from(container).where(and(inArray(container.id, [...inProjects.keys()]), isNull(container.deletedAt))) : [];
		const projects = rows
			.map((row) => ({ ...row, count: inProjects.get(row.id)!.length, ready: inProjects.get(row.id)!.filter((d) => d.missing.length === 0).length }))
			.sort((a, b) => a.title.localeCompare(b.title));
		return { boards, projects, count: boards.reduce((n, b) => n + b.count, 0) + projects.reduce((n, p) => n + p.count, 0) };
	}

	// ---- a project's monitors ------------------------------------------------------------------------------------

	/** How many monitors a project made and has not merged. */
	async unmerged(row: ContainerRef): Promise<number> {
		return (await this.drafts(row.workspaceId, { containerId: row.id })).length;
	}

	/**
	 * The tab a project's monitors are merged onto: the one asked for; else the one the project was made from; else,
	 * when that one is gone or closed to this person, the first tab of the first board.
	 */
	private async target(row: ContainerRef, userId: string, sheetId?: string | null): Promise<ContainerOutputs["target"]> {
		const { db } = this.deps;
		let place = await sheetPlace(db, userId, row.workspaceId, sheetId === undefined ? row.sourceSheetId : sheetId);
		if (!place && sheetId !== undefined) throw new RequestError(404, "sheet_not_found");
		place ??= await sheetPlace(db, userId, row.workspaceId, null);
		if (!place) throw new RequestError(404, "sheet_not_found");
		const boards = await ensureBoards(db, row.workspaceId);
		const [sheet] = place.sheetId ? await db.select({ boardId: canvasSheet.boardId }).from(canvasSheet).where(eq(canvasSheet.id, place.sheetId)) : [];
		const board = place.sheetId ? boards.find((b) => b.id === sheet?.boardId) : boards.find((b) => b.first);
		return { sheetId: place.sheetId, docId: place.docId, boardName: board?.name ?? "", tabName: place.name };
	}

	/** "Made by this project": its unmerged monitors with their linked files and what each needs, and the tab a merge would use. */
	async outputsOf(row: ContainerRef, userId: string): Promise<ContainerOutputs> {
		return { outputs: await this.outputs(await this.drafts(row.workspaceId, { containerId: row.id })), target: await this.target(row, userId) };
	}

	/** The repositories each monitor's linked files are in, as the blocks placed for them need them. */
	private async placed(workspaceId: string, items: { kind: MonitorKind; id: string; name: string }[]): Promise<PlacedMonitor[]> {
		const { db, monitors } = this.deps;
		const out: PlacedMonitor[] = [];
		const mounted = await db.select({ id: repo.id, slug: repo.slug, fullName: repo.fullName, defaultBranch: repo.defaultBranch, branch: workspaceRepo.branch }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(eq(workspaceRepo.workspaceId, workspaceId));
		for (const item of items) {
			const sources = await monitors.sources.list({ kind: item.kind, id: item.id });
			const repoIds = [...new Set(sources.map((s) => s.repoId))];
			out.push({ kind: item.kind, id: item.id, name: item.name, repos: mounted.filter((m) => repoIds.includes(m.id)).map((m) => ({ id: m.id, slug: m.slug, fullName: m.fullName, branch: m.branch ?? m.defaultBranch })) });
		}
		return out;
	}

	/**
	 * Puts the blocks of monitors on a document (a board tab, or a project's own), connected to their repositories'
	 * blocks on a board. Needs the workspace's runner, which holds the documents.
	 */
	async place(workspaceId: string, docId: string, items: { kind: MonitorKind; id: string; name: string }[]): Promise<void> {
		const [ws] = await this.deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, workspaceId));
		if (!ws?.runnerId || !this.deps.links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The runner for this workspace is offline, so the blocks cannot be put on the board.");
		await placeMonitorBlocks(this.deps, ws.runnerId, docId, await this.placed(workspaceId, items));
	}

	/**
	 * "Merge into the workspace": the project's ready monitors (or the ready ones among `ids`) leave the project,
	 * are turned on, and get a block on a board tab. The ones that still need values stay in the project.
	 */
	async merge(row: ContainerRef, userId: string, input: { ids?: string[]; sheetId?: string | null } = {}): Promise<MergeOutputsResult> {
		const target = await this.target(row, userId, input.sheetId);
		const all = await this.drafts(row.workspaceId, { containerId: row.id });
		const picked = all.filter((d) => d.missing.length === 0 && (!input.ids || input.ids.includes(d.id)));
		if (picked.length) {
			// The blocks first: a merge that cannot put them on the board changes nothing.
			await this.place(row.workspaceId, target.docId, picked);
			for (const d of picked) await this.turnOnOne(d, { docId: target.docId });
		}
		const gone = new Set(picked.map((d) => d.id));
		return { merged: await this.outputs(picked, true), stayed: await this.outputs(all.filter((d) => !gone.has(d.id))), target };
	}

	/** Deletes what a project made and never merged (the person chose so when closing or deleting it). */
	async deleteOutputs(row: ContainerRef): Promise<number> {
		const items = await this.drafts(row.workspaceId, { containerId: row.id });
		for (const d of items) await this.remove(d);
		return items.length;
	}

	private async remove(d: Draft): Promise<void> {
		if (d.kind === "flow") await this.deps.monitors.flows.remove(d.row);
		else if (d.kind === "cron") await this.deps.monitors.cron.remove(d.row);
		else {
			await deleteEnvironment(this.deps, d.row);
			this.deps.broker.publish(`ws:${d.row.workspaceId}`, "monitor.changed", { workspaceId: d.row.workspaceId, kind: "environment", id: d.row.id });
		}
	}

	/**
	 * Before a project is closed or deleted: with unmerged monitors the person must have said what happens to them.
	 * `merge` merges the ready ones (onto the tab the project was made from); when the project is being deleted, the
	 * ones that still need values go with it. `delete` deletes them all.
	 */
	async requireChoice(row: ContainerRef, userId: string | null, choice: "merge" | "delete" | undefined): Promise<number> {
		const count = await this.unmerged(row);
		if (count && (!choice || (choice === "merge" && !userId))) {
			throw new RequestError(409, "unmerged_outputs", `This project made ${count} ${count === 1 ? "monitor that is" : "monitors that are"} not in the workspace yet. Merge ${count === 1 ? "it" : "them"} into the workspace, or delete ${count === 1 ? "it" : "them"} with the project.`);
		}
		return count;
	}

	/** Does what was chosen (see `requireChoice`, which refuses when nothing was). */
	async settle(row: ContainerRef, userId: string | null, choice: "merge" | "delete" | undefined, leaving: "close" | "delete"): Promise<void> {
		if (!(await this.requireChoice(row, userId, choice))) return;
		if (choice === "merge") await this.merge(row, userId!);
		if (choice === "delete" || leaving === "delete") await this.deleteOutputs(row);
	}

	/** Where a draft made from a box goes: the project's own document, or the board tab named (`sheet`: an id, or null for the first tab). */
	async placeFor(workspaceId: string, userId: string, project: { id: string; slug: string } | null, sheet: string | null | undefined): Promise<{ containerId: string | null; docId: string }> {
		if (project) return { containerId: project.id, docId: docIds.container(workspaceId, project.slug) };
		const docId = await this.docOf(workspaceId, userId, sheet ?? null);
		if (!docId) throw new RequestError(404, "sheet_not_found", `There is no board tab ${sheet} you can open in this workspace.`);
		return { containerId: null, docId };
	}
}
