/**
 * Mod actions on a repository's events: an action listed `on: [repo.tag]` runs when a tag is pushed to a GitHub
 * repository of the workspace, with `$tag` (`name`, `version`, `repo`) in its scope. It runs as an owner of the org
 * (there is no project and no one who asked), approved like a project event. A mod with built-in work on a new tag
 * (the Studio's outdated check) does it after its actions.
 */
import { and, asc, eq } from "drizzle-orm";
import { orgMember, repo, workspace, workspaceRepo } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { versionOfTag } from "../actions/triggers.ts";
import { activeMods, type ModPlace } from "./catalog.ts";
import { runModAction, type RunDeps } from "./runner.ts";
import { markOutdated } from "./studio-builds.ts";

/** Work a By Yard mod does in code on a new tag, after its `repo.tag` actions. */
const ON_TAG: Record<string, (deps: RunDeps, place: ModPlace, tag: string) => Promise<unknown>> = { studio: markOutdated };

export interface RepoTagRun {
	workspaceId: string;
	/** The actions that ran, and the mods whose built-in work did. */
	ran: string[];
}

export async function runRepoTag(deps: RunDeps, fullName: string, tag: string): Promise<RepoTagRun[]> {
	const rows = await deps.db
		.selectDistinct({ workspaceId: workspaceRepo.workspaceId, orgId: workspace.orgId })
		.from(repo)
		.innerJoin(workspaceRepo, eq(workspaceRepo.repoId, repo.id))
		.innerJoin(workspace, eq(workspace.id, workspaceRepo.workspaceId))
		.where(eq(repo.fullName, fullName));
	const runs: RepoTagRun[] = [];
	for (const row of rows) {
		const [owner] = await deps.db.select({ userId: orgMember.userId }).from(orgMember).where(and(eq(orgMember.orgId, row.orgId), eq(orgMember.role, "owner"))).orderBy(asc(orgMember.createdAt)).limit(1);
		if (!owner) continue;
		const place: ModPlace = { orgId: row.orgId, workspaceId: row.workspaceId, userId: owner.userId, projectId: null };
		const scope = { $tag: { name: tag, version: versionOfTag(tag), repo: fullName } };
		const ran: string[] = [];
		for (const entry of await activeMods(deps.db, place)) {
			for (const [name, def] of Object.entries(entry.checked.manifest?.actions ?? {})) {
				if (!def.on?.includes("repo.tag")) continue;
				await runModAction(deps, { place, by: owner.userId, action: name, args: {}, approved: true, canWrite: true, scope }, "repo.tag").catch((err) =>
					console.error(JSON.stringify({ tag: "mod_repo_event_failed", action: name, workspaceId: row.workspaceId, error: String(err) })),
				);
				ran.push(name);
			}
			const builtIn = entry.source === "byyard" ? ON_TAG[entry.id] : undefined;
			if (builtIn) {
				await builtIn(deps, place, tag).catch((err) => console.error(JSON.stringify({ tag: "mod_repo_event_failed", mod: entry.id, workspaceId: row.workspaceId, error: String(err) })));
				ran.push(entry.id);
			}
		}
		runs.push({ workspaceId: row.workspaceId, ran });
	}
	return runs;
}

/** Hooks tags pushed to GitHub up to mod actions. */
export function startRepoEvents(deps: AppDeps): void {
	deps.githubWebhook.push((event, payload) => {
		if (event !== "push") return;
		const p = payload as { ref?: string; deleted?: boolean; repository?: { full_name?: string } };
		if (p.deleted || !p.ref?.startsWith("refs/tags/") || !p.repository?.full_name) return;
		void runRepoTag(deps, p.repository.full_name, p.ref.slice("refs/tags/".length)).catch((err) => console.error(JSON.stringify({ tag: "mod_repo_event_failed", error: String(err) })));
	});
}
