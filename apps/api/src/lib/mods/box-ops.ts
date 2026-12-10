import { canEditWorkspace, RequestError, type OrgRole, type WorkspaceRole } from "@yard/shared";
import { publishChecks, rebaseModFiles } from "@yard/shared/mod";
import type { BoxCliOp } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { orgMember, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { activeDto, activeMods, checkMod, findMod } from "./catalog.ts";
import { createDraft, draftDto, pendingDraft, type ModActor } from "./drafts.ts";
import { forgetProjectMods, forgetWorkspaceProjectMods, loadProjectMods } from "./project-mods.ts";
import { installFromRepo, publishMod, publishPlan, removeMod, updateFromRepo } from "./github.ts";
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
	if (request.op === "mods.reload") {
		if (ctr) forgetProjectMods(ctr.id);
		else forgetWorkspaceProjectMods(caller.workspaceId);
	}
	await loadProjectMods(deps, place);
	const announce = (modId: string) => deps.broker.publish(`ws:${caller.workspaceId}`, "mods.changed", { modId });

	switch (request.op) {
		case "mods.reload":
			deps.broker.publish(`ws:${caller.workspaceId}`, "mods.changed", { modId: null, projectId: place.projectId });
		// falls through: what is on here now.
		case "mods.list": {
			const on = await activeMods(deps.db, place);
			return { mods: on.map(activeDto).map((m) => ({ id: m.id, name: m.name, version: m.version, kinds: m.kinds.map((k) => k.kind), actions: m.actions.filter((a) => a.tool).map((a) => ({ name: a.name, description: a.description, write: a.write, params: a.params })) })) };
		}
		case "mods.show": {
			const entry = await findMod(deps.db, place, request.mod).catch(async (error: unknown) => {
				// A mod being made: the files of its open draft, so the agent can build on them.
				const row = await pendingDraft(deps.db, place, request.mod);
				if (!row) throw error;
				return row;
			});
			if ("modId" in entry) {
				const files = rebaseModFiles(Object.fromEntries(Object.entries(entry.changes).filter((pair): pair is [string, string] => pair[1] !== null)), entry.modId);
				return { id: entry.modId, source: "local", home: entry.home ?? "workspace", rev: 0, files, problems: checkMod(files, entry.modId).problems, pending: true };
			}
			return { id: entry.id, source: entry.source, home: entry.home, rev: entry.rev, files: entry.files, problems: entry.checked.problems };
		}
		case "mods.run": {
			const result = await runModAction(deps, { place, by: caller.userId, action: request.action, args: request.params, approved: false, canWrite: canEditWorkspace(caller.role) });
			return result;
		}
		case "mods.draft": {
			if (!canEditWorkspace(caller.role)) throw new RequestError(403, "forbidden", "You can only read this workspace, so you cannot propose changes to mods.");
			const entry = await findMod(deps.db, place, request.mod).catch(() => null);
			// A new mod with no home named goes to the workspace, or stays where its open draft put it.
			const row = await createDraft(deps.db, place, { modId: request.mod, summary: request.summary, changes: request.files, by: caller.userId, ai: true, ...(request.home ? { home: request.home } : {}) });
			announce(request.mod);
			return { draft: await draftDto(deps.db, place, row, entry) };
		}
		case "mods.check": {
			// The folder's name is the mod's id, so a copied folder checks as the mod it will be.
			const files = rebaseModFiles(request.files, request.mod);
			const checked = checkMod(files, request.mod);
			const { problems, warnings } = publishChecks(files, checked.manifest, checked.problems);
			return { id: request.mod, version: checked.manifest?.version ?? null, problems, warnings };
		}
	}
	// GitHub: as the person, with their org role.
	const [member] = await deps.db.select({ role: orgMember.role }).from(orgMember).where(and(eq(orgMember.orgId, caller.orgId), eq(orgMember.userId, caller.userId)));
	const actor: ModActor = { ...place, orgRole: (member?.role ?? "member") as OrgRole, canEditWorkspace: canEditWorkspace(caller.role) };
	const [ws] = await deps.db.select({ runnerId: workspace.runnerId }).from(workspace).where(eq(workspace.id, caller.workspaceId));
	const runnerId = ws?.runnerId ?? null;
	switch (request.op) {
		case "mods.add": {
			const out = await installFromRepo(deps, actor, runnerId, { repo: request.repo, ...(request.ref ? { ref: request.ref } : {}), ...(request.mods ? { mods: request.mods } : {}), ...(request.as ? { as: request.as } : {}), for: request.for, without: [] });
			for (const id of out.installed) announce(id);
			return out;
		}
		case "mods.update": {
			const entry = await findMod(deps.db, place, request.mod);
			if (entry.source !== "github") throw new RequestError(400, "not_from_github", `${request.mod} was not installed from GitHub; a By Yard copy updates on its page.`);
			const out = await updateFromRepo(deps, actor, entry);
			announce(request.mod);
			return { draft: out.draft ? await draftDto(deps.db, place, out.draft, entry) : null, conflicts: out.conflicts };
		}
		case "mods.remove": {
			const lock = await removeMod(deps, actor, runnerId, request.mod);
			announce(request.mod);
			return { removed: request.mod, lock };
		}
		case "mods.publish": {
			const entry = await findMod(deps.db, place, request.mod);
			const repo = request.repo ?? entry.origin?.repo;
			if (!repo) throw new RequestError(400, "repo_required", "Name the repo: --repo owner/name");
			const input = { repo, create: false, private: true, ...(request.path !== undefined ? { path: request.path } : entry.origin ? { path: entry.origin.path } : {}), ...(request.version ? { version: request.version } : {}), ...(request.changelog ? { changelog: request.changelog } : {}) };
			if (!request.yes) return { plan: publishPlan(entry, input), repo };
			const published = await publishMod(deps, actor, entry, input);
			announce(request.mod);
			return { published };
		}
	}
	return null;
}
