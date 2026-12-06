import { canEditWorkspace, RequestError, type WorkspaceRole } from "@yard/shared";
import type { BoxCliOp } from "@yard/shared/protocol";
import type { AppDeps } from "../../deps.ts";
import { activeDto, activeMods, findMod } from "./catalog.ts";
import { createDraft, draftDto } from "./drafts.ts";
import { runModAction } from "./runner.ts";

/**
 * `yard mod …` in a box (docker/box/yard.ts). An agent sees the mods that are on where it works (for the person whose
 * chat it is in), runs their actions, and proposes changes to a mod as a draft. An action that writes needs a person:
 * the agent's run stops with `needs_approval`, and the person runs it from ⌘K or the mod's view. A draft is never live
 * before someone approves it on the mod's page.
 */

export type ModOp = Extract<BoxCliOp, { op: `mods.${string}` }>;
export const isModOp = (op: BoxCliOp): op is ModOp => op.op.startsWith("mods.");

interface Caller {
	workspaceId: string;
	orgId: string;
	role: WorkspaceRole;
	userId: string;
	/** The project's slug whose box this is; null: the workspace's box. */
	container: string | null;
}

export async function modBoxOp(deps: AppDeps, caller: Caller, request: ModOp): Promise<unknown> {
	const ctr = caller.container ? await deps.containers.bySlug(caller.workspaceId, caller.container) : null;
	const place = { orgId: caller.orgId, workspaceId: caller.workspaceId, userId: caller.userId, projectId: ctr?.id ?? null };
	const announce = (modId: string) => deps.broker.publish(`ws:${caller.workspaceId}`, "mods.changed", { modId });

	switch (request.op) {
		case "mods.list": {
			const on = await activeMods(deps.db, place);
			return { mods: on.map(activeDto).map((m) => ({ id: m.id, name: m.name, version: m.version, kinds: m.kinds.map((k) => k.kind), actions: m.actions.filter((a) => a.tool).map((a) => ({ name: a.name, description: a.description, write: a.write, params: a.params })) })) };
		}
		case "mods.show": {
			const entry = await findMod(deps.db, place, request.mod);
			return { id: entry.id, source: entry.source, home: entry.home, rev: entry.rev, files: entry.files, problems: entry.checked.problems };
		}
		case "mods.run": {
			const result = await runModAction(deps, { place, by: caller.userId, action: request.action, args: request.params, approved: false, canWrite: canEditWorkspace(caller.role) });
			return result;
		}
		case "mods.draft": {
			if (!canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot propose changes to mods.");
			const entry = await findMod(deps.db, place, request.mod).catch(() => null);
			const row = await createDraft(deps.db, place, { modId: request.mod, summary: request.summary, changes: request.files, by: caller.userId, ...(request.home ? { home: request.home } : entry ? {} : { home: "workspace" as const }) });
			announce(request.mod);
			return { draft: await draftDto(deps.db, place, row, entry) };
		}
	}
}
