/**
 * Mods on GitHub (plan 04, "Package manager"). A repo holds one mod at its root or several under `mods/<id>/`.
 * Installing reads the chosen folders at one commit into local mod folders that remember where they came from
 * (`mod_source.origin`) and writes `.yard/mods.lock` in the workspace. An update never lands by itself: it is a draft
 * with the repo's change merged under local edits. Publishing commits the folder, tags `<id>-v<version>` and makes a
 * release. Discovery is GitHub's topic `yard-mod`.
 */
import { isOrgAdmin, RequestError } from "@yard/shared";
import type { ModFiles, ModLockEntry, ModManifest, RepoModDto } from "@yard/shared/contract";
import { bumpVersion, folderFiles, rebaseModFiles, formatLock, MODS_LOCK_PATH, missingMods, modTag, newerVersion, parseLock, parseNeeds, publishChecks, repoModFolders, suggestBump, mergeModUpdate, modChanges } from "@yard/shared/mod";
import { compareVersions } from "@yard/shared";
import { and, eq } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { githubInstallation, modInstall, modKv, modRevision, modSource, modWebhook } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { GithubError, githubRest } from "../github/rest.ts";
import { checkMod, findMod, modItemId, visibleMods, type ModEntry, type ModPlace } from "./catalog.ts";
import { createDraft, mayChange, type ModActor } from "./drafts.ts";

type Deps = Pick<AppDeps, "db" | "env" | "repos" | "githubUsers" | "links">;

/** A repo is read whole at most this far: mods are small. */
const MAX_FILES = 400;
const MAX_FILE_BYTES = 256_000;
export const MOD_TOPIC = "yard-mod";

interface RepoRead {
	repo: string;
	ref: string;
	sha: string;
	defaultBranch: string;
	/** Every file of every mod folder, by its path in the repo. */
	files: Record<string, string>;
	folders: string[];
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

/** The mod folders of a repo at a ref (its default branch when none), with their files. */
export async function readRepo(deps: Pick<Deps, "env">, token: string | null, repo: string, ref?: string): Promise<RepoRead> {
	const opts = token ? { token } : {};
	const meta = await githubRest<{ default_branch: string }>(deps.env, `/repos/${repo}`, opts).catch((err) => {
		if (err instanceof GithubError && err.githubStatus === 404) throw new RequestError(404, "repo_not_found", `No repo ${repo}, or Yard may not read it`);
		throw err;
	});
	const at = ref ?? meta.default_branch;
	const commit = await githubRest<{ sha: string }>(deps.env, `/repos/${repo}/commits/${encodePath(at)}`, opts);
	const tree = await githubRest<{ tree: { path: string; type: string; sha: string; size?: number }[]; truncated: boolean }>(deps.env, `/repos/${repo}/git/trees/${commit.sha}`, { ...opts, query: { recursive: 1 } });
	const blobs = tree.tree.filter((t) => t.type === "blob");
	const folders = repoModFolders(blobs.map((b) => b.path));
	if (!folders.length) throw new RequestError(404, "no_mods_in_repo", `${repo} has no mod.json at its root or in mods/<id>/`);
	const wanted = blobs.filter((b) => folders.some((f) => (f ? b.path.startsWith(`${f}/`) : !b.path.startsWith("mods/"))) && (b.size ?? 0) <= MAX_FILE_BYTES);
	if (wanted.length > MAX_FILES) throw new RequestError(413, "repo_too_big", `${repo} has more than ${MAX_FILES} files in its mod folders`);
	const files: Record<string, string> = {};
	for (const blob of wanted) {
		const got = await githubRest<{ content: string; encoding: string }>(deps.env, `/repos/${repo}/git/blobs/${blob.sha}`, opts);
		files[blob.path] = got.encoding === "base64" ? Buffer.from(got.content, "base64").toString("utf8") : got.content;
	}
	return { repo, ref: at, sha: commit.sha, defaultBranch: meta.default_branch, files, folders };
}

const tokenFor = (deps: Deps, place: ModPlace, repo: string) => deps.repos.readToken(place.orgId, place.userId, repo);

/** The mod format this Yard runs: step 2 (secrets, webhooks, schedules). A manifest's `yard: 3.0.0` asks for more. */
export const MOD_FORMAT = "2.0.0";
const runsHere = (manifest: ModManifest | null) => !manifest?.yard || !/^\d+\.\d+\.\d+$/.test(manifest.yard) || compareVersions(manifest.yard, MOD_FORMAT) <= 0;

function describeFolder(read: RepoRead, folder: string, installed: ReadonlyMap<string, string>): RepoModDto & { files: ModFiles } {
	const files = folderFiles(read.files, folder);
	const checked = checkMod(files);
	const m = checked.manifest;
	return {
		path: folder,
		id: m?.id ?? (folder.split("/").pop() || read.repo.split("/")[1]!),
		name: m?.name ?? folder,
		version: m?.version ?? "0.0.0",
		description: m?.description ?? "",
		needs: m?.needs ?? [],
		adds: {
			entities: Object.keys(m?.entities ?? {}),
			components: Object.keys(m?.components ?? {}),
			systems: Object.keys(m?.systems ?? {}),
			actions: Object.keys(m?.actions ?? {}),
			views: m?.views ?? [],
		},
		missing: missingMods(m?.needs ?? [], installed),
		problems: checked.problems,
		runs: runsHere(m),
		installed: m ? (installed.get(m.id) ?? null) : null,
		files,
	};
}

async function installedVersions(deps: Deps, place: ModPlace): Promise<Map<string, string>> {
	return new Map((await visibleMods(deps.db, place)).map((e) => [e.id, e.checked.manifest?.version ?? "0.0.0"]));
}

/** What a repo offers, before anything is installed. */
export async function inspectRepo(deps: Deps, place: ModPlace, repo: string, ref?: string) {
	const read = await readRepo(deps, await tokenFor(deps, place, repo), repo, ref);
	const installed = await installedVersions(deps, place);
	return { repo, ref: read.ref, sha: read.sha, mods: read.folders.map((f) => strip(describeFolder(read, f, installed))) };
}

const strip = ({ files: _files, ...dto }: RepoModDto & { files: ModFiles }): RepoModDto => dto;

// The lock

/** The lock as the database knows it: every mod from GitHub visible in the workspace. */
async function lockEntries(deps: Deps, place: ModPlace): Promise<ModLockEntry[]> {
	const out: ModLockEntry[] = [];
	for (const entry of await visibleMods(deps.db, place)) {
		if (!entry.origin) continue;
		out.push({ name: entry.id, repo: entry.origin.repo, path: entry.origin.path, version: entry.checked.manifest?.version ?? "0.0.0", sha: entry.origin.sha });
	}
	return out;
}

/**
 * Writes `.yard/mods.lock` on the workspace's computer: its lines for mods Yard no longer has from GitHub go, others
 * it does not know (a mod someone added by hand) stay. Not written when the computer is offline; the next change does.
 */
export async function syncLock(deps: Deps, place: ModPlace, runnerId: string | null, removed: readonly string[] = []) {
	const known = await lockEntries(deps, place);
	let entries = known;
	let written = false;
	if (runnerId && deps.links.isOnline(runnerId)) {
		const root = { workspaceId: place.workspaceId, scope: "workspace" as const };
		const before = await deps.links
			.call(runnerId, "fs.read", { root, path: MODS_LOCK_PATH, encoding: "auto" })
			.then((r) => parseLock((r as { content: string }).content))
			.catch(() => [] as ModLockEntry[]);
		const ours = new Set([...(await visibleMods(deps.db, place)).map((e) => e.id), ...removed]);
		entries = [...before.filter((e) => !ours.has(e.name)), ...known];
		try {
			await deps.links.call(runnerId, "fs.write", { root, path: MODS_LOCK_PATH, content: formatLock(entries), encoding: "utf8" });
			written = true;
		} catch {
			written = false;
		}
	}
	return { entries: [...entries].sort((a, b) => a.name.localeCompare(b.name)), text: formatLock(entries), written };
}

// Install, update, remove

type For = "org" | "project" | "me" | "workspace";

function homeFor(actor: ModActor, target: For): { home: "org" | "workspace" | "user"; homeId: string } {
	if (target === "org") return { home: "org", homeId: actor.orgId };
	if (target === "me") return { home: "user", homeId: actor.userId };
	return { home: "workspace", homeId: actor.workspaceId };
}

/** `mod.json` without the needs the person unticked. */
function withoutNeeds(files: ModFiles, without: readonly string[]): ModFiles {
	if (!without.length || !files["mod.json"]) return files;
	const manifest = JSON.parse(files["mod.json"]) as { needs?: string[] };
	manifest.needs = (manifest.needs ?? []).filter((n) => !without.includes(n));
	return { ...files, "mod.json": `${JSON.stringify(manifest, null, "\t")}\n` };
}

export async function installFromRepo(
	deps: Deps,
	actor: ModActor,
	runnerId: string | null,
	input: { repo: string; ref?: string; mods?: string[]; for: For; without: string[]; as?: string },
): Promise<{ installed: string[]; lock: Awaited<ReturnType<typeof syncLock>> }> {
	if (input.for === "org" && !isOrgAdmin(actor.orgRole)) throw new RequestError(403, "forbidden", "Only org admins install a mod for the whole org.");
	if (input.for !== "me" && !actor.canEditWorkspace) throw new RequestError(403, "forbidden", "Installing a mod here needs edit rights in the workspace.");
	if (input.for === "project" && !actor.projectId) throw new RequestError(400, "project_required", "Name the project");
	const read = await readRepo(deps, await tokenFor(deps, actor, input.repo), input.repo, input.ref);
	const installed = await installedVersions(deps, actor);
	const all = read.folders.map((f) => describeFolder(read, f, installed));
	const chosen = input.mods ? all.filter((m) => input.mods!.includes(m.path) || input.mods!.includes(m.id)) : all;
	if (!chosen.length) throw new RequestError(400, "no_mods_chosen", "None of those folders is a mod in this repo");
	if (input.as) {
		if (chosen.length !== 1) throw new RequestError(400, "one_mod_to_rename", "Choose one mod to install under another name");
		if (!/^[a-z][a-z0-9-]{1,39}$/.test(input.as)) throw new RequestError(400, "bad_mod_id", "A mod's name is lowercase letters, digits and dashes, 2–40 long");
	}
	// Dependencies: a `mod: x` need another folder of the same repo meets comes along.
	for (let i = 0; i < chosen.length; i++) {
		for (const need of parseNeeds(chosen[i]!.needs)) {
			if (need.type !== "mod" || installed.has(need.id) || chosen.some((m) => m.id === need.id)) continue;
			const dep = all.find((m) => m.id === need.id);
			if (dep) chosen.push(dep);
		}
	}
	const target = homeFor(actor, input.for);
	const done: string[] = [];
	const renamed = input.as ? chosen[0] : undefined;
	for (const chosenMod of chosen) {
		// Installed under its own id, or the name asked for: its kinds and actions move under that name with it.
		const mod = chosenMod === renamed && input.as ? { ...chosenMod, id: input.as, files: rebaseModFiles(chosenMod.files, input.as) } : chosenMod;
		const missing = mod.missing.filter((raw) => !chosen.some((m) => raw.split(/\s+/)[1] === m.id));
		if (missing.length) throw new RequestError(400, "mod_needs_missing", `${mod.id} needs ${missing.join(", ")}, which is not installed here`);
		if (mod.problems.length) throw new RequestError(400, "mod_has_problems", `${mod.id}: ${mod.problems.map((p) => `${p.path}: ${p.message}`).join("; ")}`);
		const files = rebaseModFiles(withoutNeeds(mod.files, input.without), mod.id);
		const asks = parseNeeds(checkMod(files).manifest?.needs ?? []).some((n) => n.type === "secret" || n.type === "network" || n.type === "oauth" || n.type === "cli");
		if (asks && target.home === "workspace" && !isOrgAdmin(actor.orgRole)) throw new RequestError(403, "needs_admin", `${mod.id} asks for secrets or network access; an org admin installs it for the workspace (or install it for yourself).`);
		const [existing] = await deps.db
			.select({ origin: modSource.origin })
			.from(modSource)
			.where(and(eq(modSource.orgId, actor.orgId), eq(modSource.modId, mod.id)));
		if (existing) throw new RequestError(409, "mod_exists", existing.origin ? `${mod.id} is installed from ${existing.origin.repo}; update it instead` : `This org already has a mod called ${mod.id}`);
		const origin = { repo: read.repo, path: mod.path, ref: read.ref, sha: read.sha };
		await deps.db.transaction(async (tx) => {
			await tx.insert(modSource).values({ orgId: actor.orgId, modId: mod.id, home: target.home, homeId: target.homeId, files, rev: 1, origin, baseFiles: mod.files, baseVersion: mod.version, createdBy: actor.userId });
			await tx.insert(modRevision).values({ orgId: actor.orgId, modId: mod.id, rev: 1, files, message: `Installed from ${read.repo}${mod.path ? `/${mod.path}` : ""} at ${read.sha.slice(0, 7)}`, by: actor.userId });
			const scope = input.for === "me" ? "user" : input.for;
			const scopeId = input.for === "me" ? actor.userId : input.for === "project" ? actor.projectId! : input.for === "org" ? actor.orgId : actor.workspaceId;
			await tx
				.insert(modInstall)
				.values({ orgId: actor.orgId, modId: mod.id, scope, scopeId, itemId: modItemId(scope, scopeId), source: "github", version: mod.version, enabled: true, installedBy: actor.userId })
				.onConflictDoUpdate({ target: [modInstall.orgId, modInstall.modId, modInstall.scope, modInstall.scopeId], set: { enabled: true, source: "github", version: mod.version, updatedAt: new Date() } });
		});
		done.push(mod.id);
	}
	return { installed: done, lock: await syncLock(deps, actor, runnerId) };
}

/**
 * The repo's newer commit as a draft: its change merged under local edits (both changed: the local file stays, and
 * the summary says so). Null when the repo has nothing new for the mod.
 */
export async function updateFromRepo(deps: Deps, actor: ModActor, entry: ModEntry) {
	if (!entry.origin) throw new RequestError(409, "not_from_github", `${entry.id} is not installed from GitHub`);
	const { repo, path, ref } = entry.origin;
	const read = await readRepo(deps, await tokenFor(deps, actor, repo), repo, ref);
	if (read.sha === entry.origin.sha) return { draft: null, conflicts: [] as string[] };
	if (!read.folders.includes(path)) throw new RequestError(404, "mod_gone_from_repo", `${repo} no longer has ${path || "a mod at its root"}`);
	// The repo's files under the name this mod was installed as.
	const theirs = rebaseModFiles(folderFiles(read.files, path), entry.id);
	const base = entry.baseFiles ?? entry.files;
	const { files, conflicts } = mergeModUpdate(base, entry.files, theirs);
	const changes: Record<string, string | null> = {};
	for (const change of modChanges(entry.files, { ...Object.fromEntries(Object.keys(entry.files).map((p) => [p, null])), ...files })) changes[change.path] = change.after;
	if (!Object.keys(changes).length) {
		// Nothing for this folder changed: just follow the commit.
		await deps.db.update(modSource).set({ origin: { repo, path, ref, sha: read.sha } }).where(and(eq(modSource.orgId, actor.orgId), eq(modSource.modId, entry.id)));
		return { draft: null, conflicts: [] };
	}
	const from = entry.checked.manifest?.version ?? "?";
	const to = checkMod(theirs).manifest?.version ?? "?";
	const summary = `Update from ${repo} ${from} → ${to} (${read.sha.slice(0, 7)})${conflicts.length ? `; kept yours where both changed: ${conflicts.map((c) => c.path).join(", ")}` : ""}`;
	const draft = await createDraft(deps.db, actor, { modId: entry.id, summary, changes, by: actor.userId, origin: { repo, path, ref, sha: read.sha, files: theirs } });
	return { draft, conflicts: conflicts.map((c) => c.path) };
}

/** Takes a mod from GitHub out of the org: its folder, history, installs, cache and webhooks. */
export async function removeMod(deps: Deps, actor: ModActor, runnerId: string | null, modId: string) {
	const entry = await findMod(deps.db, actor, modId);
	if (entry.source !== "github") throw new RequestError(409, "not_from_github", "Only a mod installed from GitHub is removed this way; turn others off");
	if (!mayChange(actor, entry.home, entry.homeId)) throw new RequestError(403, "forbidden", entry.home === "org" ? "Only org admins remove org mods." : "You may not remove this mod.");
	await deps.db.transaction(async (tx) => {
		const where = (t: { orgId: AnyPgColumn; modId: AnyPgColumn }) => and(eq(t.orgId, actor.orgId), eq(t.modId, modId));
		await tx.delete(modInstall).where(where(modInstall));
		await tx.delete(modRevision).where(where(modRevision));
		await tx.delete(modKv).where(where(modKv));
		await tx.delete(modWebhook).where(where(modWebhook));
		await tx.delete(modSource).where(where(modSource));
	});
	return syncLock(deps, actor, runnerId, [modId]);
}

// Publish

/** The version, changelog and checks a publish would use. */
export function publishPlan(entry: ModEntry, input: { version?: string; changelog?: string }) {
	const manifest = entry.checked.manifest;
	const before = entry.origin && entry.baseFiles ? checkMod(entry.baseFiles).manifest : null;
	const suggested = manifest ? suggestBump(before, manifest) : { bump: "patch" as const, lines: [] };
	const current = manifest?.version ?? "0.0.0";
	const version = input.version ?? (before && !newerVersion(current, before.version) ? bumpVersion(before.version, suggested.bump) : current);
	const { problems, warnings } = publishChecks(entry.files, manifest, entry.checked.problems);
	if (before && !newerVersion(version, before.version)) problems.push({ path: "mod.json", message: `version ${version} is not newer than ${before.version}, published before` });
	return { version, bump: suggested.bump, changelog: input.changelog ?? suggested.lines.map((l) => `- ${l}`).join("\n"), tag: modTag(entry.id, version), problems, warnings };
}

/**
 * Commits the mod's folder to the repo's default branch (with `version` in mod.json), tags the commit
 * `<id>-v<version>`, makes a GitHub release with the changelog, and gives the repo the `yard-mod` topic. The App's
 * installation writes when it covers the repo; otherwise the person's own GitHub (which also makes a new repo).
 */
export async function publishMod(deps: Deps, actor: ModActor, entry: ModEntry, input: { repo: string; path?: string; create: boolean; private: boolean; version?: string; changelog?: string }) {
	if (!mayChange(actor, entry.home === "byyard" ? "org" : entry.home, entry.homeId)) throw new RequestError(403, "forbidden", "You may not publish this mod.");
	const plan = publishPlan(entry, input);
	if (plan.problems.length) throw new RequestError(400, "publish_checks_failed", plan.problems.map((p) => `${p.path}: ${p.message}`).join("; "));
	const own = await deps.githubUsers.token(actor.userId).catch(() => null);
	const [owner, name] = input.repo.split("/") as [string, string];
	if (input.create) {
		if (!own) throw new RequestError(412, "github_not_connected", "Connect GitHub to make a repo");
		const me = await githubRest<{ login: string }>(deps.env, "/user", { token: own });
		await githubRest(deps.env, me.login === owner ? "/user/repos" : `/orgs/${owner}/repos`, { token: own, method: "POST", body: { name, private: input.private, auto_init: true, description: entry.checked.manifest?.description ?? "" } });
	}
	const token = (await deps.repos.installationWriteToken(actor.orgId, input.repo)) ?? own;
	if (!token) throw new RequestError(412, "github_not_connected", "Install the Yard GitHub App on this repo, or connect GitHub, to publish");
	const sameRepo = entry.origin?.repo === input.repo;
	const path = input.path ?? (sameRepo ? entry.origin!.path : input.create ? "" : `mods/${entry.id}`);
	const files: ModFiles = { ...entry.files };
	const manifest = JSON.parse(files["mod.json"]!) as Record<string, unknown>;
	manifest.version = plan.version;
	files["mod.json"] = `${JSON.stringify(manifest, null, "\t")}\n`;

	const repoMeta = await githubRest<{ default_branch: string; topics?: string[] }>(deps.env, `/repos/${input.repo}`, { token });
	const branch = repoMeta.default_branch;
	const head = await githubRest<{ object: { sha: string } }>(deps.env, `/repos/${input.repo}/git/ref/heads/${encodePath(branch)}`, { token });
	const parent = await githubRest<{ tree: { sha: string } }>(deps.env, `/repos/${input.repo}/git/commits/${head.object.sha}`, { token });
	const prefix = path ? `${path}/` : "";
	const gone = sameRepo && entry.origin!.path === path ? Object.keys(entry.baseFiles ?? {}).filter((p) => !(p in files)) : [];
	const tree = await githubRest<{ sha: string }>(deps.env, `/repos/${input.repo}/git/trees`, {
		token,
		method: "POST",
		body: {
			base_tree: parent.tree.sha,
			tree: [...Object.entries(files).map(([p, content]) => ({ path: `${prefix}${p}`, mode: "100644", type: "blob", content })), ...gone.map((p) => ({ path: `${prefix}${p}`, mode: "100644", type: "blob", sha: null }))],
		},
	});
	const commit = await githubRest<{ sha: string }>(deps.env, `/repos/${input.repo}/git/commits`, { token, method: "POST", body: { message: `${entry.id} ${plan.version}\n\n${plan.changelog}`, tree: tree.sha, parents: [head.object.sha] } });
	await githubRest(deps.env, `/repos/${input.repo}/git/refs/heads/${encodePath(branch)}`, { token, method: "PATCH", body: { sha: commit.sha } });
	await githubRest(deps.env, `/repos/${input.repo}/git/refs`, { token, method: "POST", body: { ref: `refs/tags/${plan.tag}`, sha: commit.sha } }).catch((err) => {
		if (err instanceof GithubError && err.githubStatus === 422) throw new RequestError(409, "tag_exists", `${plan.tag} is already published; choose a newer version`);
		throw err;
	});
	const release = await githubRest<{ html_url: string }>(deps.env, `/repos/${input.repo}/releases`, { token, method: "POST", body: { tag_name: plan.tag, name: `${entry.checked.manifest?.name ?? entry.id} ${plan.version}`, body: plan.changelog } });
	if (!(repoMeta.topics ?? []).includes(MOD_TOPIC)) {
		await githubRest(deps.env, `/repos/${input.repo}/topics`, { token, method: "PUT", body: { names: [...(repoMeta.topics ?? []), MOD_TOPIC] } }).catch(() => undefined);
	}

	// The mod here now is what was published: its version, and where it lives.
	if (entry.source !== "byyard") {
		await deps.db.transaction(async (tx) => {
			const rev = entry.rev + 1;
			await tx
				.update(modSource)
				.set({ files, rev, origin: { repo: input.repo, path, ref: branch, sha: commit.sha }, baseFiles: files, baseVersion: plan.version })
				.where(and(eq(modSource.orgId, actor.orgId), eq(modSource.modId, entry.id)));
			await tx.insert(modRevision).values({ orgId: actor.orgId, modId: entry.id, rev, files, message: `Published ${plan.tag} to ${input.repo}`, by: actor.userId });
		});
	}
	return { tag: plan.tag, sha: commit.sha, release: release.html_url };
}

// Search

/** Repos with the `yard-mod` topic: the org's own first (the accounts its GitHub App is installed on). */
export async function searchModRepos(deps: Deps, place: ModPlace, q: string) {
	const token = await deps.githubUsers.token(place.userId).catch(() => null);
	const found = await githubRest<{ items: { full_name: string; description: string | null; stargazers_count: number; updated_at: string | null; owner: { login: string } }[] }>(deps.env, "/search/repositories", {
		...(token ? { token } : {}),
		query: { q: `topic:${MOD_TOPIC} ${q}`.trim(), per_page: 30, sort: "stars" },
	});
	const accounts = new Set((await deps.db.select({ login: githubInstallation.accountLogin }).from(githubInstallation).where(eq(githubInstallation.orgId, place.orgId))).map((r) => r.login.toLowerCase()));
	const repos = found.items.map((r) => ({ repo: r.full_name, description: r.description ?? "", stars: r.stargazers_count, updatedAt: r.updated_at, org: accounts.has(r.owner.login.toLowerCase()) }));
	return { repos: repos.sort((a, b) => Number(b.org) - Number(a.org)) };
}
