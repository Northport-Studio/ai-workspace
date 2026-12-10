/**
 * A project's own mods (plan 16): each folder `.yard/mods/<id>/` with a `mod.json` in one of the project's repos is a
 * mod seen and on in that project only (source "project"). The files are read through the workspace's computer, from
 * the project's checkout (`fs.list` / `fs.read`, inside the jail), never from this host; they are checked with the
 * same manifest checker as any mod and kept a short while (`setProjectMods`): a minute when it found mods, a few
 * seconds when it found none (the files may be on their way). They change in the repo, not here: a write under
 * `.yard/mods/` in the project, or its checkout moving (a turn ending, a pull, a commit), forgets the read
 * (`startProjectModsWatch`), and the Mods page's Reload (`POST /mods/reload`, `yard mod reload`) does it by hand.
 */
import { rebaseModFiles } from "@yard/shared/mod";
import type { ModFiles } from "@yard/shared/contract";
import type { RootRef } from "@yard/shared/protocol";
import { and, eq } from "drizzle-orm";
import { container, containerRepo, repo, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { checkMod, projectModsOf, setProjectMods, type ModEntry, type ModPlace } from "./catalog.ts";

const DIR = ".yard/mods";
const TTL_MS = 60_000;
/** A read that found nothing (or failed on a repo) is kept only this long: the files may be being written. */
const EMPTY_TTL_MS = 5_000;
const MAX_FILES = 200;
const MAX_FILE_BYTES = 256_000;
const MOD_ID = /^[a-z][a-z0-9-]{1,39}$/;

/** When each project's read stops counting. */
const freshUntil = new Map<string, number>();
const reading = new Map<string, Promise<ModEntry[]>>();
/** Bumped by each forget: a read that started before it is kept but does not count as fresh. */
const generation = new Map<string, number>();
/** `<workspaceId>:<slug>` → project id, for the runner's events, which name a project by its slug. */
const bySlug = new Map<string, string>();

/** Forget what was read, so the next load reads the repos again (tests; a change under `.yard/mods`; Reload). */
export function forgetProjectMods(projectId?: string): void {
	for (const id of projectId ? [projectId] : [...new Set([...freshUntil.keys(), ...reading.keys()])]) {
		freshUntil.delete(id);
		reading.delete(id);
		generation.set(id, (generation.get(id) ?? 0) + 1);
	}
}

/** Forget every project of a workspace read so far (Reload with no project named). */
export function forgetWorkspaceProjectMods(workspaceId: string): void {
	for (const [key, projectId] of bySlug) if (key.startsWith(`${workspaceId}:`)) forgetProjectMods(projectId);
}

const touchesMods = (path: string) => path === DIR || path.startsWith(`${DIR}/`) || path.includes(`/${DIR}/`);

/** What a project's mods are, to tell whether a read again changed anything. */
const fingerprint = (entries: ModEntry[]) => JSON.stringify(entries.map((e) => [e.id, e.files]).sort(([a], [b]) => String(a).localeCompare(String(b))));

/**
 * Reads a project's mods again when its files change: a write under `.yard/mods/` (`fs.changed`), or its checkout
 * moving (`git.changed`, `history.changed`: a turn ended, a pull, a merge, a commit; those name no paths). Only
 * projects read before are followed (the rest have nothing kept); a burst of events reads once, and when what it
 * finds differs, `mods.changed` tells the open pages to load their mods again.
 */
export function startProjectModsWatch(deps: Pick<AppDeps, "db" | "links" | "broker" | "workspaces">): void {
	const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; before: string }>();
	const changed = async (runnerId: string, workspaceId: string, slug: string | null) => {
		const projectId = slug ? bySlug.get(`${workspaceId}:${slug}`) : undefined;
		if (!projectId || !(await deps.workspaces.hostedBy(runnerId, workspaceId))) return;
		forgetProjectMods(projectId);
		const waiting = pending.get(projectId);
		if (waiting) clearTimeout(waiting.timer);
		const before = waiting?.before ?? fingerprint(projectModsOf(projectId));
		const timer = setTimeout(() => {
			pending.delete(projectId);
			void loadProjectMods(deps, { workspaceId, projectId })
				.then((after) => {
					if (fingerprint(after) !== before) deps.broker.publish(`ws:${workspaceId}`, "mods.changed", { modId: null, projectId });
				})
				.catch(() => undefined);
		}, 500);
		pending.set(projectId, { timer, before });
	};
	deps.links.on("fs.changed", (runnerId, p) => {
		if (p.paths.some(touchesMods)) void changed(runnerId, p.workspaceId, p.container);
	});
	deps.links.on("git.changed", (runnerId, p) => void changed(runnerId, p.workspaceId, p.container));
	deps.links.on("history.changed", (runnerId, p) => void changed(runnerId, p.workspaceId, p.container));
}

/** The mods in a project's repos, read at most once a minute; the last good read stays when the computer is away. */
export async function loadProjectMods(deps: Pick<AppDeps, "db" | "links">, place: Pick<ModPlace, "workspaceId" | "projectId">): Promise<ModEntry[]> {
	const projectId = place.projectId;
	if (!projectId) return [];
	const until = freshUntil.get(projectId);
	if (until !== undefined && Date.now() < until) return projectModsOf(projectId);
	const running = reading.get(projectId);
	if (running) return running;
	const gen = generation.get(projectId) ?? 0;
	const job: Promise<ModEntry[]> = readProject(deps, place.workspaceId, projectId)
		.then((entries) => {
			// Forgotten while reading: what it found may miss the change (and a newer read may be under way), so it is
			// not kept and the next load reads again.
			if (entries && (generation.get(projectId) ?? 0) === gen) {
				setProjectMods(projectId, entries);
				freshUntil.set(projectId, Date.now() + (entries.length ? TTL_MS : EMPTY_TTL_MS));
			}
			return projectModsOf(projectId);
		})
		.finally(() => {
			if (reading.get(projectId) === job) reading.delete(projectId);
		});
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
	bySlug.set(`${workspaceId}:${row.slug}`, projectId);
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
			// `.yard/mods/<id>/` is the mod's id, whatever its manifest says: a copied folder works under its new name.
			const own = rebaseModFiles(files, id);
			out.set(id, { id, source: "project", home: "project", homeId: projectId, origin: null, files: own, rev: 0, checked: checkMod(own, id), copiedFrom: null, baseFiles: null });
		}
	}
	return [...out.values()];
}
