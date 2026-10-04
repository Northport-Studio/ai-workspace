import { RequestError } from "@yard/shared";
import { and, eq } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../../app.ts";
import { containerRepo, repo, workspaceRepo } from "../../db/schema/index.ts";
import { type Need, requireWorkspace } from "../workspace-scope.ts";

/** A project reached through its workspace: no access to the workspace, no project (404). */
export async function requireProject(c: Context<AppEnv>, id: string, need: Need) {
	const deps = c.get("deps");
	const row = await deps.containers.byId(id);
	if (!row || row.deletedAt) throw new RequestError(404, "container_not_found");
	const scope = await requireWorkspace(c, row.workspaceId, need).catch((err) => {
		if (err instanceof RequestError && err.status === 404) throw new RequestError(404, "container_not_found");
		throw err;
	});
	return { row, scope };
}

/** A repository of a workspace by its slug. */
export async function workspaceRepoBySlug(c: Context<AppEnv>, workspaceId: string, slug: string) {
	const [found] = await c.get("deps").db.select({ repo }).from(workspaceRepo).innerJoin(repo, eq(repo.id, workspaceRepo.repoId)).where(and(eq(workspaceRepo.workspaceId, workspaceId), eq(repo.slug, slug)));
	if (!found) throw new RequestError(404, "repo_not_found", `No repository ${slug} is in this workspace.`);
	return found.repo;
}

/** A repository a project has checked out, by its slug. */
export async function projectRepoBySlug(c: Context<AppEnv>, containerId: string, slug: string) {
	const [found] = await c.get("deps").db.select({ repo }).from(containerRepo).innerJoin(repo, eq(repo.id, containerRepo.repoId)).where(and(eq(containerRepo.containerId, containerId), eq(repo.slug, slug)));
	if (!found) throw new RequestError(404, "repo_not_found", `This project has no checkout of ${slug}.`);
	return found.repo;
}
