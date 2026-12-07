/**
 * Changing a mod: every change, from an agent, a person or a By Yard update, is a draft of the folder that a person
 * approves, refines (a note back to whoever made it) or rejects. Approving writes a new revision; any revision can be
 * restored. A draft of a By Yard mod becomes a copy of it in the draft's home ("copy and change").
 */
import { isOrgAdmin, RequestError, type OrgRole } from "@yard/shared";
import type { ModDraftDto, ModFiles, ModRevisionDto } from "@yard/shared/contract";
import { applyModChanges, checkModFiles, mergeModUpdate, modChanges, newModNeeds, parseNeed } from "@yard/shared/mod";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { modDraft, modRevision, modSource, user } from "../../db/schema/index.ts";
import { byYardMods, findMod, parseModFile, type ModEntry, type ModPlace } from "./catalog.ts";
import { markReauth } from "./reauth.ts";

type DraftRow = typeof modDraft.$inferSelect;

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
	const before = entry?.files ?? {};
	const after = applyModChanges(before, row.changes);
	const checked = checkModFiles(after, parseModFile, row.modId);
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
		problems: checked.problems,
		feedback: row.feedback ?? null,
		createdAt: row.createdAt.toISOString(),
		decidedAt: row.decidedAt?.toISOString() ?? null,
	};
}

export async function draftsOf(db: Db, place: ModPlace, modId: string): Promise<DraftRow[]> {
	return db
		.select()
		.from(modDraft)
		.where(and(eq(modDraft.orgId, place.orgId), eq(modDraft.modId, modId)))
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
	return row!;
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

	const before = entry?.files ?? {};
	if (entry && entry.source !== "byyard" && row.baseRev !== entry.rev) {
		const base = (await filesAt(db, actor.orgId, row.modId, row.baseRev)) ?? {};
		const moved = Object.keys(row.changes).filter((path) => (base[path] ?? null) !== (before[path] ?? null));
		if (moved.length > 0) throw new RequestError(409, "draft_stale", `Changed since this draft was made: ${moved.join(", ")}`);
	}
	const after = applyModChanges(before, row.changes);
	const checked = checkModFiles(after, parseModFile, row.modId);
	if (checked.problems.length > 0) throw new RequestError(400, "mod_has_problems", checked.problems.map((p) => `${p.path}: ${p.message}`).join("; "));
	if (home.home !== "org" && newModNeeds(entry?.checked.manifest ?? null, checked.manifest).some((need) => ["secret", "network", "oauth", "cli"].includes(parseNeed(need).type)) && !isOrgAdmin(actor.orgRole) && home.home !== "user") {
		throw new RequestError(403, "needs_admin", "This draft asks for secrets or network access; an org admin approves that.");
	}
	// A By Yard mod changed here becomes a copy based on it; a copy taking Yard's update moves its base along.
	const original = entry?.copiedFrom ? byYardMods().get(entry.copiedFrom.id) : undefined;
	const originalVersion = original?.checked.manifest?.version;
	const copy =
		entry?.source === "byyard"
			? { from: entry.id, version: entry.checked.manifest?.version ?? "0.0.0", files: entry.files }
			: original && originalVersion && originalVersion !== entry!.copiedFrom!.version && checked.manifest?.version === originalVersion
				? { from: original.id, version: originalVersion, files: original.files }
				: undefined;
	await writeRevision(db, actor.orgId, row.modId, home, after, row.summary, row.by ?? actor.userId, copy);
	await markReauth(db, actor.orgId, row.modId, entry?.checked.manifest ?? null, checked.manifest);
	if (row.origin) {
		const { files, ...origin } = row.origin;
		await db
			.update(modSource)
			.set({ origin, baseFiles: files, baseVersion: checked.manifest?.version ?? null })
			.where(and(eq(modSource.orgId, actor.orgId), eq(modSource.modId, row.modId)));
	}
	const [saved] = await db.update(modDraft).set({ status: "approved", decidedBy: actor.userId, decidedAt: new Date() }).where(eq(modDraft.id, id)).returning();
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
