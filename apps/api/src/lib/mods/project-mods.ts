/**
 * A project's own mods (plan 16): each folder `.yard/mods/<id>/` with a `mod.json` in one of the project's repos is a
 * mod seen and on in that project only (source "project"). The files are read through the workspace's computer, from
 * the project's checkout (`fs.list` / `fs.read`, inside the jail), never from this host; they are checked with the
 * same manifest checker as any mod and kept a short while (`setProjectMods`). They change in the repo, not here.
 */
import { checkModFiles } from "@yard/shared/mod";
import type { ModFiles } from "@yard/shared/contract";
import type { RootRef } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { container, containerRepo, repo, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { parseModFile, projectModsOf, setProjectMods, type ModEntry, type ModPlace } from "./catalog.ts";

const DIR = ".yard/mods";
const TTL_MS = 60_000;
const MAX_FILES = 200;
const MAX_FILE_BYTES = 256_000;
const MOD_ID = /^[a-z][a-z0-9-]{1,39}$/;

const readAt = new Map<string, number>();
const reading = new Map<string, Promise<ModEntry[]>>();

/** Forget what was read, so the next load reads the repos again (tests; a push to the project). */
export function forgetProjectMods(projectId?: string): void {
	if (projectId) readAt.delete(projectId);
	else readAt.clear();
}

/** The mods in a project's repos, read at most once a minute; the last good read stays when the computer is away. */
export async function loadProjectMods(deps: Pick<AppDeps, "db" | "links">, place: Pick<ModPlace, "workspaceId" | "projectId">): Promise<ModEntry[]> {
	const projectId = place.projectId;
	if (!projectId) return [];
	const at = readAt.get(projectId);
	if (at !== undefined && Date.now() - at < TTL_MS) return projectModsOf(projectId);
	const running = reading.get(projectId);
	if (running) return running;
	const job = readProject(deps, place.workspaceId, projectId)
		.then((entries) => {
			if (entries) {
				setProjectMods(projectId, entries);
				readAt.set(projectId, Date.now());
			}
			return projectModsOf(projectId);
		})
		.finally(() => reading.delete(projectId));
	reading.set(projectId, job);
	return job;
}

/** null: could not look (computer offline), so keep what was there. */
async function readProject(deps: Pick<AppDeps, "db" | "links">, workspaceId: string, projectId: string): Promise<ModEntry[] | null> {
	const [row] = await deps.db
		.select({ slug: container.slug, runnerId: workspace.runnerId })
		.from(container)
		.innerJoin(workspace, eq(workspace.id, container.workspaceId))
		.where(and(eq(container.id, projectId), eq(container.workspaceId, workspaceId)));
	if (!row) return [];
	if (!row.runnerId || !deps.links.isOnline(row.runnerId)) return null;
	const runnerId = row.runnerId;
	const repos = await deps.db
		.select({ slug: repo.slug })
		.from(containerRepo)
		.innerJoin(repo, eq(repo.id, containerRepo.repoId))
		.where(and(eq(containerRepo.containerId, projectId), eq(containerRepo.mode, "worktree"), eq(containerRepo.dir, "")));
	const out = new Map<string, ModEntry>();
	for (const r of repos) {
		const root: RootRef = { workspaceId, scope: "worktree", container: row.slug, repo: r.slug };
		let listed: { entries: { path: string; dir: boolean; size: number }[] };
		try {
			listed = await deps.links.call(runnerId, "fs.list", { root, path: DIR, recursive: true, includeHidden: false }, { timeoutMs: 15_000 });
		} catch {
			continue; // No `.yard/mods` in this repo (or no checkout yet).
		}
		const byMod = new Map<string, string[]>();
		for (const entry of listed?.entries ?? []) {
			if (entry.dir || entry.size > MAX_FILE_BYTES || !entry.path.startsWith(`${DIR}/`)) continue;
			const [id, ...rest] = entry.path.slice(DIR.length + 1).split("/");
			if (!id || !MOD_ID.test(id) || !rest.length) continue;
			byMod.set(id, [...(byMod.get(id) ?? []), rest.join("/")]);
		}
		for (const [id, paths] of byMod) {
			// The first repo with a mod of this id wins.
			if (out.has(id) || !paths.includes("mod.json")) continue;
			const files: ModFiles = {};
			for (const path of paths.slice(0, MAX_FILES)) {
				try {
					const file = await deps.links.call(runnerId, "fs.read", { root, path: `${DIR}/${id}/${path}`, maxBytes: MAX_FILE_BYTES, encoding: "auto" }, { timeoutMs: 15_000 });
					if (file.encoding === "utf8" && !file.truncated) files[path] = file.content;
				} catch {
					// A file that went away between the list and the read.
				}
			}
			out.set(id, { id, source: "project", home: "project", homeId: projectId, origin: null, files, rev: 0, checked: checkModFiles(files, parseModFile, id), copiedFrom: null, baseFiles: null });
		}
	}
	return [...out.values()];
}
