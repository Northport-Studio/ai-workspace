/**
 * Changing a mod: every change, from an agent, a person or a By Yard update, is a draft of the folder that a person
 * approves, refines (a note back to whoever made it) or rejects. Approving writes a new revision; any revision can be
 * restored. A draft of a By Yard mod becomes a copy of it in the draft's home ("copy and change").
 *
 * A mod can keep part of its config elsewhere as files (a file source, `registerModFileSource`): the health-checks
 * mod's `checks/*.yaml` are the workspace's flows. Its drafts are drafts of one workspace, show their diff against
 * the files as they are now, and approving writes those paths back through the source instead of a revision.
 *
 * An agent's draft (`ai`) waits for a person unless the workspace applies AI changes to mods at once
 * (`workspace.modAiChanges`); even then one that asks for secrets or network access, or changes an org mod, waits.
 */
import { isOrgAdmin, RequestError, type OrgRole } from "@yard/shared";
import type { ModDraftDto, ModFiles, ModProblem, ModRevisionDto } from "@yard/shared/contract";
import { applyModChanges, rebaseModFiles, mergeModUpdate, modChanges, guardedNeeds, newModNeeds, parseNeed } from "@yard/shared/mod";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { modDraft, modRevision, modSource, user, workspace } from "../../db/schema/index.ts";
import { allowedNeeds, byYardMods, checkMod, findMod, setAllowedNeeds, type ModEntry, type ModPlace } from "./catalog.ts";
import { markReauth } from "./reauth.ts";

type DraftRow = typeof modDraft.$inferSelect;

/** Config a mod keeps elsewhere, read and written as some of its files (`health-check-files.ts`). */
export interface ModFileSource {
	/** Whether a path of the mod is one of these files. */
	owns(path: string): boolean;
	/** The files as they are now, in the place's workspace. */
	read(place: ModPlace): Promise<ModFiles>;
	/** Problems of these files among a mod's files. */
	check(files: ModFiles): ModProblem[];
	/** Writes changes of these paths; refuses all of them (409 `draft_stale`) when what they change moved after `since`. */
	apply(place: ModPlace, changes: Record<string, string | null>, opts: { since: Date }): Promise<void>;
}

const fileSources = new Map<string, ModFileSource>();

export function registerModFileSource(modId: string, source: ModFileSource): void {
	fileSources.set(modId, source);
}

export const modFileSource = (modId: string): ModFileSource | null => fileSources.get(modId) ?? null;

/** A mod's files as they are now where someone stands: its folder, with a file source's files in place of its own. */
export async function liveFiles(place: ModPlace, modId: string, entry: Pick<ModEntry, "files"> | null): Promise<ModFiles> {
	const own = entry?.files ?? {};
	const source = fileSources.get(modId);
	if (!source) return own;
	return { ...Object.fromEntries(Object.entries(own).filter(([path]) => !source.owns(path))), ...(await source.read(place)) };
}

/** Changes split into a file source's paths and the mod's own. */
function splitChanges(modId: string, changes: Record<string, string | null>): { live: Record<string, string | null>; own: Record<string, string | null> } {
	const source = fileSources.get(modId);
	if (!source) return { live: {}, own: changes };
	const entries = Object.entries(changes);
	return { live: Object.fromEntries(entries.filter(([path]) => source.owns(path))), own: Object.fromEntries(entries.filter(([path]) => !source.owns(path))) };
}

/** A draft's own workspace: where a file source reads and writes. */
const draftPlace = <P extends ModPlace>(place: P, row: Pick<DraftRow, "workspaceId">): P => ({ ...place, workspaceId: row.workspaceId ?? place.workspaceId });

/** Who is acting, and what they may do where. */
export interface ModActor extends ModPlace {
	orgRole: OrgRole;
	/** May edit the workspace. */
	canEditWorkspace: boolean;
}

/** Whether someone may change a mod that lives at a home (approve drafts, restore, turn it on there). */
export function mayChange(actor: ModActor, home: ModEntry["home"], homeId: string | null): boolean {
	if (home === "org" || home === "byyard") return isOrgAdmin(actor.orgRole);
	if (home === "workspace") return actor.canEditWorkspace && homeId === actor.workspaceId;
	return homeId === actor.userId;
}

/** Where a draft of an existing mod will land: its home, or for a By Yard mod the workspace (a copy). */
function draftHome(entry: ModEntry | null, draft: Pick<DraftRow, "home" | "homeId">, actor: ModPlace): { home: "org" | "workspace" | "user"; homeId: string } {
	if (entry && entry.source !== "byyard") return { home: entry.home as "org" | "workspace" | "user", homeId: entry.homeId! };
	const home = draft.home ?? "workspace";
	return { home, homeId: draft.homeId ?? (home === "org" ? actor.orgId : home === "user" ? actor.userId : actor.workspaceId) };
}

export async function filesAt(db: Db, orgId: string, modId: string, rev: number): Promise<ModFiles | null> {
	const [row] = await db
		.select({ files: modRevision.files })
		.from(modRevision)
		.where(and(eq(modRevision.orgId, orgId), eq(modRevision.modId, modId), eq(modRevision.rev, rev)));
	return row?.files ?? null;
}

async function currentOrNull(db: Db, place: ModPlace, modId: string): Promise<ModEntry | null> {
	try {
		return await findMod(db, place, modId);
	} catch {
		return null;
	}
}

export async function draftDto(db: Db, place: ModPlace, row: DraftRow, current?: ModEntry | null): Promise<ModDraftDto> {
	const entry = current === undefined ? await currentOrNull(db, place, row.modId) : current;
	const source = fileSources.get(row.modId);
	// A decided draft of a file source is shown against its mod's own files: the live ones have moved on since.
	const before = source && (row.status === "open" || row.status === "refining") ? await liveFiles(draftPlace(place, row), row.modId, entry) : (entry?.files ?? {});
	const after = rebaseModFiles(applyModChanges(before, row.changes), row.modId);
	const checked = checkMod(after, row.modId);
	const problems = source ? [...checked.problems, ...source.check(after)] : checked.problems;
	const [author] = row.by && !row.by.startsWith("agent:") ? await db.select({ name: user.name }).from(user).where(eq(user.id, row.by)) : [];
	return {
		id: row.id,
		modId: row.modId,
		status: row.status,
		summary: row.summary,
		by: row.by,
		byName: author?.name ?? (row.by?.startsWith("agent:") ? row.by.slice(6) : null),
		baseRev: row.baseRev,
		changes: modChanges(before, row.changes),
		newNeeds: newModNeeds(entry?.checked.manifest ?? null, checked.manifest),
		problems,
		feedback: row.feedback ?? null,
		createdAt: row.createdAt.toISOString(),
		decidedAt: row.decidedAt?.toISOString() ?? null,
	};
}

export async function draftsOf(db: Db, place: ModPlace, modId: string): Promise<DraftRow[]> {
	return db
		.select()
		.from(modDraft)
		// A file source's drafts change one workspace's config: only that workspace sees them.
		.where(and(eq(modDraft.orgId, place.orgId), eq(modDraft.modId, modId), fileSources.has(modId) ? eq(modDraft.workspaceId, place.workspaceId) : undefined))
		.orderBy(desc(modDraft.createdAt))
		.limit(50);
}

export async function historyOf(db: Db, orgId: string, modId: string): Promise<ModRevisionDto[]> {
	const rows = await db
		.select({ rev: modRevision.rev, message: modRevision.message, by: modRevision.by, createdAt: modRevision.createdAt })
		.from(modRevision)
		.where(and(eq(modRevision.orgId, orgId), eq(modRevision.modId, modId)))
		.orderBy(desc(modRevision.rev))
		.limit(100);
	return rows.map((r) => ({ rev: r.rev, message: r.message, by: r.by, createdAt: r.createdAt.toISOString() }));
}

export interface NewDraft {
	modId: string;
	summary: string;
	changes: Record<string, string | null>;
	by: string;
	baseRev?: number;
	/** For a new mod or a copy: where its folder goes. */
	home?: "org" | "workspace" | "user";
	/** An update from GitHub (`github.ts`): approving it moves the mod's origin to this commit. */
	origin?: { repo: string; path: string; ref: string; sha: string; files: ModFiles };
	/** Made by an agent (also when `by` is `agent:<name>`): the workspace's `modAiChanges` decides whether it waits. */
	ai?: boolean;
}

const OPEN = ["open", "refining"] as const;

/** A mod that is only a draft so far: its newest open draft, if any. */
export async function pendingDraft(db: Db, place: ModPlace, modId: string): Promise<DraftRow | null> {
	const [row] = await db
		.select()
		.from(modDraft)
		.where(and(eq(modDraft.orgId, place.orgId), eq(modDraft.modId, modId), inArray(modDraft.status, [...OPEN])))
		.orderBy(desc(modDraft.createdAt))
		.limit(1);
	return row && seesHome(place, row) ? row : null;
}

/** Mods being made that the caller can see: the newest open draft of each mod that has no folder yet. */
export async function pendingDrafts(db: Db, place: ModPlace, existing: Set<string>): Promise<DraftRow[]> {
	const rows = await db
		.select()
		.from(modDraft)
		.where(and(eq(modDraft.orgId, place.orgId), inArray(modDraft.status, [...OPEN]), isNotNull(modDraft.home)))
		.orderBy(desc(modDraft.createdAt))
		.limit(200);
	const seen = new Set<string>();
	return rows.filter((row) => {
		if (existing.has(row.modId) || seen.has(row.modId) || !seesHome(place, row)) return false;
		seen.add(row.modId);
		return true;
	});
}

function seesHome(place: ModPlace, row: Pick<DraftRow, "home" | "homeId">): boolean {
	if (row.home === "org") return row.homeId === place.orgId;
	if (row.home === "user") return row.homeId === place.userId;
	return row.homeId === place.workspaceId;
}

/**
 * Opens a draft. Nothing changes until someone approves it. A new draft of a mod that has no folder yet builds on the
 * newest open one (its files, its home) and replaces it, so a mod being made has one draft to look at. `replaces`
 * names the draft this one was edited from; it is set aside the same way.
 */
export async function createDraft(db: Db, place: ModPlace, input: NewDraft & { replaces?: string }): Promise<DraftRow> {
	const entry = await currentOrNull(db, place, input.modId);
	if (Object.keys(input.changes).length === 0) throw new RequestError(400, "empty_draft", "A draft changes at least one file");
	const earlier = entry ? null : await pendingDraft(db, place, input.modId);
	let changes = input.changes;
	let home = input.home ?? null;
	let homeId = home === "org" ? place.orgId : home === "user" ? place.userId : home === "workspace" ? place.workspaceId : null;
	if (earlier) {
		changes = Object.fromEntries(Object.entries({ ...earlier.changes, ...input.changes }).filter(([, text]) => text !== null));
		if (Object.keys(changes).length === 0) throw new RequestError(400, "empty_draft", "A draft changes at least one file");
		if (!input.home) ({ home, homeId } = earlier);
	} else if (!entry && !home) {
		// A new mod with no home named: the workspace's.
		home = "workspace";
		homeId = place.workspaceId;
	}
	const [row] = await db
		.insert(modDraft)
		.values({ orgId: place.orgId, modId: input.modId, workspaceId: place.workspaceId, summary: input.summary, by: input.by, baseRev: input.baseRev ?? entry?.rev ?? 0, changes, home, homeId, origin: input.origin ?? null })
		.returning();
	const replaced = [earlier?.id, input.replaces].filter((id): id is string => !!id && id !== row!.id);
	if (replaced.length > 0) {
		await db
			.update(modDraft)
			.set({ status: "rejected", decidedAt: new Date(), feedback: "Replaced by a newer draft" })
			.where(and(eq(modDraft.orgId, place.orgId), eq(modDraft.modId, input.modId), inArray(modDraft.id, replaced), inArray(modDraft.status, [...OPEN])));
	}
	if (input.ai || input.by.startsWith("agent:")) return (await applyAtOnce(db, place, row!, entry)) ?? row!;
	return row!;
}

/**
 * An agent's draft where the workspace applies AI changes to mods: approved now, as if by the workspace. Null (the
 * draft waits) when the workspace asks to review, the mod is an org's or someone else's, it asks for secrets or
 * network access, or approving it fails (problems, stale): a person sees it as any draft.
 */
async function applyAtOnce(db: Db, place: ModPlace, row: DraftRow, entry: ModEntry | null): Promise<DraftRow | null> {
	const [ws] = await db.select({ mode: workspace.modAiChanges }).from(workspace).where(eq(workspace.id, place.workspaceId));
	if (ws?.mode !== "apply") return null;
	const home = draftHome(entry, row, place);
	if (home.home === "org" || home.homeId !== (home.home === "user" ? place.userId : place.workspaceId)) return null;
	try {
		return await approveRow(db, { ...place, orgRole: "member" }, row, entry, { decidedBy: null, auto: true });
	} catch (err) {
		if (err instanceof RequestError) return null;
		throw err;
	}
}

export async function draftRow(db: Db, orgId: string, id: string): Promise<DraftRow> {
	const [row] = await db
		.select()
		.from(modDraft)
		.where(and(eq(modDraft.orgId, orgId), eq(modDraft.id, id)));
	if (!row) throw new RequestError(404, "draft_not_found", "No such draft");
	return row;
}

async function writeRevision(db: Db, orgId: string, modId: string, home: { home: "org" | "workspace" | "user"; homeId: string }, files: ModFiles, message: string, by: string, copy?: { from: string; version: string; files: ModFiles }): Promise<number> {
	return db.transaction(async (tx) => {
		const [existing] = await tx
			.select({ rev: modSource.rev })
			.from(modSource)
			.where(and(eq(modSource.orgId, orgId), eq(modSource.modId, modId)))
			.for("update");
		const rev = (existing?.rev ?? 0) + 1;
		const createdBy = by.startsWith("agent:") ? null : by;
		if (existing) await tx.update(modSource).set({ files, rev }).where(and(eq(modSource.orgId, orgId), eq(modSource.modId, modId)));
		else await tx.insert(modSource).values({ orgId, modId, home: home.home, homeId: home.homeId, files, rev, copiedFrom: copy?.from ?? null, baseVersion: copy?.version ?? null, baseFiles: copy?.files ?? null, createdBy });
		if (copy && existing) await tx.update(modSource).set({ baseVersion: copy.version, baseFiles: copy.files }).where(and(eq(modSource.orgId, orgId), eq(modSource.modId, modId)));
		await tx.insert(modRevision).values({ orgId, modId, rev, files, message, by });
		return rev;
	});
}

/**
 * Approve, refine or reject. Approving checks the result again: a draft with problems, or one whose files moved
 * since it was made, is refused (make a new one). New access on an org mod needs an org admin.
 */
export async function decideDraft(db: Db, actor: ModActor, id: string, decision: "approve" | "reject" | "refine", feedback?: string): Promise<DraftRow> {
	const row = await draftRow(db, actor.orgId, id);
	if (row.status === "approved" || row.status === "rejected") throw new RequestError(409, "draft_decided", `This draft was already ${row.status}`);
	const entry = await currentOrNull(db, actor, row.modId);
	const home = draftHome(entry, row, actor);
	if (!mayChange(actor, home.home, home.homeId)) throw new RequestError(403, "forbidden", home.home === "org" ? "Only org admins can change org mods." : "You may not change this mod.");

	if (decision !== "approve") {
		const [saved] = await db
			.update(modDraft)
			.set(decision === "reject" ? { status: "rejected", decidedBy: actor.userId, decidedAt: new Date(), feedback: feedback ?? row.feedback } : { status: "refining", feedback: feedback ?? null })
			.where(eq(modDraft.id, id))
			.returning();
		return saved!;
	}
	return approveRow(db, actor, row, entry, { decidedBy: actor.userId, auto: false });
}

/**
 * Approves a draft, checking the result again: a draft with problems, or one whose files moved since it was made, is
 * refused (make a new one). New access on a workspace mod needs an org admin; `auto` (applied without a person)
 * refuses new access on any mod. A file source's paths are written back through it, after the mod's own files are
 * checked and before they are written.
 */
async function approveRow(db: Db, actor: ModPlace & { orgRole: OrgRole }, row: DraftRow, entry: ModEntry | null, opts: { decidedBy: string | null; auto: boolean }): Promise<DraftRow> {
	const id = row.id;
	const home = draftHome(entry, row, actor);
	const { live, own } = splitChanges(row.modId, row.changes);
	const source = fileSources.get(row.modId);
	const hasLive = !!source && Object.keys(live).length > 0;
	if (hasLive) {
		if (row.workspaceId && row.workspaceId !== actor.workspaceId) throw new RequestError(409, "other_workspace", "This draft changes another workspace's config; approve it there.");
		const problems = source.check(applyModChanges(await source.read(actor), live));
		if (problems.length > 0) throw new RequestError(400, "mod_has_problems", problems.map((p) => `${p.path}: ${p.message}`).join("; "));
	}
	if (Object.keys(own).length === 0) {
		if (hasLive) await source.apply(actor, live, { since: row.createdAt });
		const [saved] = await db.update(modDraft).set({ status: "approved", decidedBy: opts.decidedBy, decidedAt: new Date() }).where(eq(modDraft.id, id)).returning();
		return saved!;
	}

	const before = entry?.files ?? {};
	if (entry && entry.source !== "byyard" && row.baseRev !== entry.rev) {
		const base = (await filesAt(db, actor.orgId, row.modId, row.baseRev)) ?? {};
		const moved = Object.keys(own).filter((path) => (base[path] ?? null) !== (before[path] ?? null));
		if (moved.length > 0) throw new RequestError(409, "draft_stale", `Changed since this draft was made: ${moved.join(", ")}`);
	}
	// Stored under the mod's own name: files written (or pasted) for another id are renamed to this one.
	const after = rebaseModFiles(applyModChanges(before, own), row.modId);
	const checked = checkMod(after, row.modId);
	if (checked.problems.length > 0) throw new RequestError(400, "mod_has_problems", checked.problems.map((p) => `${p.path}: ${p.message}`).join("; "));
	const asked = newModNeeds(entry?.checked.manifest ?? null, checked.manifest);
	const widens = asked.some((need) => ["secret", "network", "oauth", "cli"].includes(parseNeed(need).type));
	if (widens && (opts.auto || (home.home !== "org" && !isOrgAdmin(actor.orgRole) && home.home !== "user"))) {
		throw new RequestError(403, "needs_admin", "This draft asks for secrets or network access; an org admin approves that.");
	}
	// Asks for new access to Yard (reading its kinds, an agent, core actions): allowed with the draft when an org admin
	// approves it by hand; anyone else's approval leaves those needs waiting for an admin's consent on the setup page.
	const consent = guardedNeeds(asked);
	if (consent.length && !opts.auto && isOrgAdmin(actor.orgRole)) await setAllowedNeeds(db, actor.orgId, row.modId, [...(await allowedNeeds(db, actor.orgId, row.modId)), ...consent], actor.userId);
	if (hasLive) await source.apply(actor, live, { since: row.createdAt });
	// A By Yard mod changed here becomes a copy based on it; a copy taking Yard's update moves its base along.
	const original = entry?.copiedFrom ? byYardMods().get(entry.copiedFrom.id) : undefined;
	const originalVersion = original?.checked.manifest?.version;
	const copy =
		entry?.source === "byyard"
			? { from: entry.id, version: entry.checked.manifest?.version ?? "0.0.0", files: entry.files }
			: original && originalVersion && originalVersion !== entry!.copiedFrom!.version && checked.manifest?.version === originalVersion
				? { from: original.id, version: originalVersion, files: original.files }
				: undefined;
	await writeRevision(db, actor.orgId, row.modId, home, after, row.summary, row.by ?? opts.decidedBy ?? actor.userId, copy);
	// A new key of each member's own, or a sign-in asking for more: every member gives it again.
	await markReauth(db, actor.orgId, row.modId, entry?.checked.manifest ?? null, checked.manifest);
	if (row.origin) {
		const { files, ...origin } = row.origin;
		await db
			.update(modSource)
			.set({ origin, baseFiles: files, baseVersion: checked.manifest?.version ?? null })
			.where(and(eq(modSource.orgId, actor.orgId), eq(modSource.modId, row.modId)));
	}
	const [saved] = await db.update(modDraft).set({ status: "approved", decidedBy: opts.decidedBy, decidedAt: new Date() }).where(eq(modDraft.id, id)).returning();
	return saved!;
}

/** Puts an earlier revision back, as a new revision. */
export async function restoreRevision(db: Db, actor: ModActor, modId: string, rev: number): Promise<number> {
	const entry = await findMod(db, actor, modId);
	if (!mayChange(actor, entry.home, entry.homeId)) throw new RequestError(403, "forbidden", "You may not change this mod.");
	if (entry.source === "byyard") throw new RequestError(409, "not_local", "Only a mod with a history can be restored");
	const files = await filesAt(db, actor.orgId, modId, rev);
	if (!files) throw new RequestError(404, "revision_not_found", `No version ${rev}`);
	return writeRevision(db, actor.orgId, modId, { home: entry.home as "org" | "workspace" | "user", homeId: entry.homeId! }, files, `Restored version ${rev}`, actor.userId);
}

/**
 * A copy of a By Yard mod whose original has a newer version: a draft with Yard's update merged under the copy's own
 * changes. Conflicts keep the copy's file and are listed in the summary.
 */
export async function draftUpdate(db: Db, place: ModPlace, modId: string, by: string): Promise<{ draft: DraftRow | null; conflicts: string[] }> {
	const entry = await findMod(db, place, modId);
	const original = entry.copiedFrom ? byYardMods().get(entry.copiedFrom.id) : undefined;
	if (!original || !entry.baseFiles) throw new RequestError(409, "not_a_copy", "Only a copy of a By Yard mod takes updates");
	const version = original.checked.manifest?.version ?? "0.0.0";
	if (version === entry.copiedFrom!.version) return { draft: null, conflicts: [] };
	const { files, conflicts } = mergeModUpdate(entry.baseFiles, entry.files, original.files);
	const changes: Record<string, string | null> = {};
	for (const change of modChanges(entry.files, { ...Object.fromEntries(Object.keys(entry.files).map((p) => [p, null])), ...files })) changes[change.path] = change.after;
	const summary = `Update from By Yard ${entry.copiedFrom!.version} → ${version}${conflicts.length ? `; kept yours where both changed: ${conflicts.map((c) => c.path).join(", ")}` : ""}`;
	if (Object.keys(changes).length === 0) return { draft: null, conflicts: conflicts.map((c) => c.path) };
	const draft = await createDraft(db, place, { modId, summary, changes, by });
	return { draft, conflicts: conflicts.map((c) => c.path) };
}
