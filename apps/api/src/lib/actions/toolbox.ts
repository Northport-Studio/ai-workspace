import type { ActionToolbox as Toolbox, PutActionFolderBody, PutActionToolBody } from "@yard/shared/contract";
import { RequestError } from "@yard/shared";
import { and, eq, inArray } from "drizzle-orm";
import { action, actionFolder, actionTool, actionVersion, runner } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { Actions } from "./index.ts";

/**
 * The workspace's toolbox (programs every action can call, each with its install script, installed on the runner
 * into `.yard/toolbox/`) and the `files/` folders actions share.
 */
export class ActionToolbox {
	constructor(
		private readonly deps: AppDeps,
		private readonly actions: Actions,
	) {}

	async list(workspaceId: string): Promise<Toolbox> {
		const { db } = this.deps;
		const tools = await db.select().from(actionTool).where(eq(actionTool.workspaceId, workspaceId)).orderBy(actionTool.name);
		const folders = await db.select().from(actionFolder).where(eq(actionFolder.workspaceId, workspaceId)).orderBy(actionFolder.path);
		const runnerIds = [...new Set(tools.flatMap((t) => Object.keys(t.cachedOn)))];
		const runners = new Map(runnerIds.length ? (await db.select({ id: runner.id, name: runner.name }).from(runner).where(inArray(runner.id, runnerIds))).map((r) => [r.id, r.name]) : []);
		const actions = await db.select().from(action).where(eq(action.workspaceId, workspaceId));
		const versionIds = actions.map((a) => a.currentVersionId).filter((x): x is string => !!x);
		const versions = versionIds.length ? await db.select().from(actionVersion).where(inArray(actionVersion.id, versionIds)) : [];
		const usesFolder = (path: string) =>
			actions.filter((a) => {
				const m = versions.find((v) => v.id === a.currentVersionId)?.manifest;
				const base = path.replace(/\/+$/, "");
				return !!m && [...m.outputs, ...m.steps.flatMap((s) => [...s.reads, ...s.writes])].some((p) => p.startsWith(base));
			});
		return {
			tools: tools.map((t) => ({ id: t.id, name: t.name, version: t.version, installScript: t.installScript, source: t.source, cachedOn: Object.entries(t.cachedOn).map(([runnerId, c]) => ({ runnerId, runnerName: runners.get(runnerId) ?? runnerId, version: c.version, installedAt: c.installedAt })) })),
			folders: folders.map((f) => ({ id: f.id, path: f.path, holds: f.holds, keep: f.keep ?? null, bytes: f.bytes, usedBy: usesFolder(f.path).map((a) => ({ actionId: a.id, title: a.title })) })),
		};
	}

	/** Adds or replaces a tool and installs it on the actions' runner at once; the log says how it went. */
	async putTool(workspaceId: string, body: PutActionToolBody): Promise<{ ok: boolean; log: string }> {
		const runnerId = await this.actions.runnerOf(workspaceId);
		const result = await this.actions.call(runnerId, "actions.tool", { workspaceId, name: body.name, script: body.script }, 31 * 60_000);
		const [old] = await this.deps.db.select().from(actionTool).where(and(eq(actionTool.workspaceId, workspaceId), eq(actionTool.name, body.name)));
		const cachedOn = { ...(old?.cachedOn ?? {}), ...(result.ok ? { [runnerId]: { version: body.version ?? null, installedAt: new Date().toISOString() } } : {}) };
		const values = { version: body.version ?? null, installScript: `actions/.toolbox/${body.name}.sh`, source: body.source ?? null, cachedOn };
		if (old) await this.deps.db.update(actionTool).set(values).where(eq(actionTool.id, old.id));
		else await this.deps.db.insert(actionTool).values({ workspaceId, name: body.name, ...values });
		this.actions.changed(workspaceId, null);
		return result;
	}

	async removeTool(workspaceId: string, id: string): Promise<void> {
		const [gone] = await this.deps.db.delete(actionTool).where(and(eq(actionTool.workspaceId, workspaceId), eq(actionTool.id, id))).returning();
		if (!gone) throw new RequestError(404, "tool_not_found", "There is no such tool in the toolbox.");
		this.actions.changed(workspaceId, null);
	}

	async putFolder(workspaceId: string, body: PutActionFolderBody): Promise<void> {
		const path = body.path.endsWith("/") ? body.path : `${body.path}/`;
		if (path.split("/").some((p) => p === "..")) throw new RequestError(400, "invalid_path", "A folder under files/.");
		const values = { holds: body.holds ?? null, keep: body.keep ?? null };
		await this.deps.db.insert(actionFolder).values({ workspaceId, path, ...values }).onConflictDoUpdate({ target: [actionFolder.workspaceId, actionFolder.path], set: values });
		this.actions.changed(workspaceId, null);
	}

	async removeFolder(workspaceId: string, id: string): Promise<void> {
		const [gone] = await this.deps.db.delete(actionFolder).where(and(eq(actionFolder.workspaceId, workspaceId), eq(actionFolder.id, id))).returning();
		if (!gone) throw new RequestError(404, "folder_not_found", "There is no such folder.");
		this.actions.changed(workspaceId, null);
	}

	/** Measures the folders on the runner (best effort: an offline runner leaves the sizes as they were). */
	async measure(workspaceId: string): Promise<void> {
		const folders = await this.deps.db.select().from(actionFolder).where(eq(actionFolder.workspaceId, workspaceId));
		if (!folders.length) return;
		try {
			const runnerId = await this.actions.runnerOf(workspaceId);
			const { sizes } = await this.actions.call(runnerId, "actions.folders", { workspaceId, paths: folders.map((f) => f.path.replace(/\/+$/, "")) });
			for (const f of folders) {
				const bytes = sizes[f.path.replace(/\/+$/, "")];
				if (bytes !== undefined) await this.deps.db.update(actionFolder).set({ bytes: Math.min(bytes, 2_147_483_647) }).where(eq(actionFolder.id, f.id));
			}
		} catch {
			// measured again next time
		}
	}
}
