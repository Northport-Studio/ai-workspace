/**
 * DM14: the object registry of one org. Every item, person, agent, machine, repository and automation gets its
 * `object`; every `entity_link` is copied to `object_link` (keeping its `lnk_` id, so a re-run adds nothing), with
 * container and task keys read as their items; and the `[[kind:target]](label)` references in item bodies and
 * instructions that no link was written for yet are added as `references`. Runs after `item-merge`: a link whose end
 * has no item yet is skipped here and written by the dual-write the next time its origin is saved.
 */
import { entityKey, referencesOfMarkdown } from "@yard/shared/entity";
import { and, asc, eq, gt, inArray, notExists } from "drizzle-orm";
import type { Db } from "../../../db/client.ts";
import { action, agent, dataMigration, entityLink, item, machine, machineOrg, object, objectLink, type ObjectLinkRelation, org, orgMember, project, repo, user } from "../../../db/schema/index.ts";
import { ensureObject, OBJECT_ORG_WIDE_KINDS, objectRefOfKey } from "../../objects.ts";
import type { MigrationJob } from "../registry.ts";

const BATCH = 500;

/** Object ids by entity key, per project, so a batch of links resolves each end once. */
class KeyObjects {
	private cache = new Map<string, string | null>();
	constructor(
		private readonly db: Db,
		private readonly orgId: string,
	) {}
	async of(projectId: string, key: string): Promise<string | null> {
		const at = `${projectId}|${key}`;
		if (this.cache.has(at)) return this.cache.get(at)!;
		const ref = await objectRefOfKey(this.db, key);
		const id = ref ? await ensureObject(this.db, { ...ref, orgId: this.orgId, projectId: OBJECT_ORG_WIDE_KINDS.includes(ref.kind) ? null : projectId }) : null;
		this.cache.set(at, id);
		return id;
	}
}

/** Every thing of the org that has a row of its own. */
async function registerThings(db: Db, orgId: string): Promise<number> {
	let n = 0;
	const add = async (rows: { kind: string; refId: string; projectId: string | null; title: string | null }[]) => {
		for (const r of rows) await ensureObject(db, { ...r, orgId });
		n += rows.length;
	};
	let after = "";
	for (;;) {
		const rows = await db.select({ id: item.id, projectId: item.projectId, title: item.title }).from(item).where(and(eq(item.orgId, orgId), gt(item.id, after))).orderBy(asc(item.id)).limit(BATCH);
		await add(rows.map((r) => ({ kind: "item", refId: r.id, projectId: r.projectId, title: r.title })));
		if (rows.length < BATCH) break;
		after = rows[rows.length - 1]!.id;
	}
	await add((await db.select({ id: user.id, name: user.name }).from(orgMember).innerJoin(user, eq(user.id, orgMember.userId)).where(eq(orgMember.orgId, orgId))).map((r) => ({ kind: "person", refId: r.id, projectId: null, title: r.name })));
	await add((await db.select({ id: agent.id, name: agent.name }).from(agent).where(eq(agent.orgId, orgId))).map((r) => ({ kind: "agent", refId: r.id, projectId: null, title: r.name })));
	await add((await db.select({ id: machine.id, name: machine.name }).from(machineOrg).innerJoin(machine, eq(machine.id, machineOrg.machineId)).where(eq(machineOrg.orgId, orgId))).map((r) => ({ kind: "machine", refId: r.id, projectId: null, title: r.name })));
	await add((await db.select({ id: repo.id, name: repo.fullName }).from(repo).where(eq(repo.orgId, orgId))).map((r) => ({ kind: "repo", refId: r.id, projectId: null, title: r.name })));
	await add((await db.select({ id: action.id, projectId: action.workspaceId, title: action.title }).from(action).where(eq(action.orgId, orgId))).map((r) => ({ kind: "automation", refId: r.id, projectId: r.projectId, title: r.title })));
	return n;
}

/** Copies the org's `entity_link` rows, a batch at a time in id order. */
async function copyLinks(db: Db, orgId: string, keys: KeyObjects): Promise<void> {
	const projects = (await db.select({ id: project.id }).from(project).where(eq(project.orgId, orgId))).map((p) => p.id);
	if (projects.length === 0) return;
	let after = "";
	for (;;) {
		const rows = await db.select().from(entityLink).where(and(inArray(entityLink.workspaceId, projects), gt(entityLink.id, after))).orderBy(asc(entityLink.id)).limit(BATCH);
		const values: (typeof objectLink.$inferInsert)[] = [];
		for (const r of rows) {
			const from = await keys.of(r.workspaceId, r.fromKey);
			const to = await keys.of(r.workspaceId, r.toKey);
			const origin = r.originKey === r.fromKey ? from : await keys.of(r.workspaceId, r.originKey);
			if (!from || !to || from === to) continue;
			values.push({ id: r.id, orgId, fromObjectId: from, toObjectId: to, relation: r.relation, originObjectId: origin, quote: r.quote, createdBy: r.createdBy, createdAt: r.createdAt });
		}
		if (values.length) await db.insert(objectLink).values(values).onConflictDoNothing();
		if (rows.length < BATCH) break;
		after = rows[rows.length - 1]!.id;
	}
}

/** References in item text no link was written for (a container's instructions never wrote links). */
async function itemReferences(db: Db, orgId: string, keys: KeyObjects): Promise<void> {
	let after = "";
	for (;;) {
		const rows = await db
			.select({ id: item.id, projectId: item.projectId, body: item.body, instructions: item.instructions, createdBy: item.createdBy })
			.from(item)
			.where(and(eq(item.orgId, orgId), gt(item.id, after)))
			.orderBy(asc(item.id))
			.limit(BATCH);
		for (const r of rows) {
			const refs = [...referencesOfMarkdown(r.body ?? ""), ...referencesOfMarkdown(r.instructions ?? "")];
			if (refs.length === 0) continue;
			const [self] = await db.select({ id: object.id }).from(object).where(and(eq(object.orgId, orgId), eq(object.kind, "item"), eq(object.refId, r.id)));
			if (!self) continue;
			const values: (typeof objectLink.$inferInsert)[] = [];
			for (const ref of refs) {
				const to = await keys.of(r.projectId, entityKey(ref));
				if (to && to !== self.id) values.push({ orgId, fromObjectId: self.id, toObjectId: to, relation: "references" satisfies ObjectLinkRelation, originObjectId: self.id, createdBy: r.createdBy });
			}
			if (values.length) await db.insert(objectLink).values(values).onConflictDoNothing();
		}
		if (rows.length < BATCH) break;
		after = rows[rows.length - 1]!.id;
	}
}

export const objectBackfillJob: MigrationJob = {
	name: "object-backfill",
	scope: "org",
	async scopes({ db }) {
		// Orgs whose every project has its items (`item-merge` done), or that have no project.
		const merged = db
			.select({ one: dataMigration.id })
			.from(dataMigration)
			.where(and(eq(dataMigration.name, "item-merge"), eq(dataMigration.scopeKind, "project"), eq(dataMigration.scopeId, project.id), eq(dataMigration.state, "done")));
		const rows = await db
			.select({ id: org.id })
			.from(org)
			.where(notExists(db.select({ one: project.id }).from(project).where(and(eq(project.orgId, org.id), notExists(merged)))));
		return rows.map((r) => r.id);
	},
	async run({ deps, scopeId, progress }) {
		const db = deps.db;
		const orgId = scopeId!;
		const keys = new KeyObjects(db, orgId);
		await registerThings(db, orgId);
		await progress(1, 3);
		await copyLinks(db, orgId, keys);
		await progress(2, 3);
		await itemReferences(db, orgId, keys);
		await progress(3, 3);
	},
};

