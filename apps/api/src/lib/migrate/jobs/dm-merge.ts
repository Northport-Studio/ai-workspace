/**
 * DM9: direct messages become org-level. The DMs of an org between exactly the same people (one per workspace before)
 * merge into the oldest: every message moves to it, numbered again in the order they were written (ids, threads,
 * reactions and pins go with the rows), each member's read mark is carried over to the new numbering, and the other
 * DMs are archived with an alias to the one they became. Nothing is deleted, and a re-run finds nothing to merge.
 * Where each moved message was (its DM and number before) is kept in `legacy_archive` (`conversation_message.origin`),
 * so the old numbering is never lost.
 *
 * Attachments keep their paths (`uploads/messages/<old id>/…` in the old workspace's files): the API does not move
 * files, the runner owns them.
 */
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { chat, conversation, conversationMember, conversationMessage, legacyArchive, project } from "../../../db/schema/index.ts";
import { addAliases } from "../../aliases.ts";
import type { MigrationJob } from "../registry.ts";

type Conv = { id: string; createdAt: Date };

/** The org's live DMs, grouped by who is in them; only groups of two or more. */
async function duplicateGroups(db: Parameters<MigrationJob["run"]>[0]["deps"]["db"], orgId: string): Promise<Conv[][]> {
	const rows = await db
		.select({ id: conversation.id, createdAt: conversation.createdAt, userId: conversationMember.userId })
		.from(conversation)
		.innerJoin(conversationMember, eq(conversationMember.conversationId, conversation.id))
		.where(and(eq(conversation.orgId, orgId), eq(conversation.kind, "dm"), isNull(conversation.archivedAt)));
	const byConv = new Map<string, { conv: Conv; users: string[] }>();
	for (const r of rows) {
		const entry = byConv.get(r.id) ?? { conv: { id: r.id, createdAt: r.createdAt }, users: [] };
		entry.users.push(r.userId);
		byConv.set(r.id, entry);
	}
	const groups = new Map<string, Conv[]>();
	for (const { conv, users } of byConv.values()) {
		const key = [...users].sort().join(",");
		groups.set(key, [...(groups.get(key) ?? []), conv]);
	}
	return [...groups.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)));
}

export const dmMergeJob: MigrationJob = {
	name: "dm-merge",
	scope: "org",
	async scopes({ db }) {
		const rows = await db.selectDistinct({ orgId: project.orgId }).from(project);
		return rows.map((r) => r.orgId);
	},
	async run({ deps, scopeId, progress }) {
		const orgId = scopeId!;
		const groups = await duplicateGroups(deps.db, orgId);
		let done = 0;
		for (const group of groups) {
			const [target, ...rest] = group as [Conv, ...Conv[]];
			const ids = group.map((c) => c.id);
			await deps.db.transaction(async (tx) => {
				const messages = await tx
					.select({ id: conversationMessage.id, conversationId: conversationMessage.conversationId, seq: conversationMessage.seq })
					.from(conversationMessage)
					.where(inArray(conversationMessage.conversationId, ids))
					.orderBy(asc(conversationMessage.createdAt), asc(conversationMessage.seq), asc(conversationMessage.id));
				const renumbered = messages.map((m, i) => ({ ...m, next: i + 1 }));
				// Where each message was, before it moves (keyed by message: a re-run adds none).
				const origins = renumbered.filter((m) => m.conversationId !== target.id || m.seq !== m.next);
				for (let i = 0; i < origins.length; i += 500) {
					await tx
						.insert(legacyArchive)
						.values(origins.slice(i, i + 500).map((m) => ({ orgId, projectId: null, tableName: "conversation_message.origin", rowId: m.id, reason: "leftover" as const, data: { conversationId: m.conversationId, seq: m.seq, mergedInto: target.id } })))
						.onConflictDoNothing();
				}
				// Through negative numbers, so the (conversation, seq) unique never sees two rows with the same seq.
				if (renumbered.length) {
					const values = sql.join(
						renumbered.map((m) => sql`(${m.id}, ${m.next}::int)`),
						sql`, `,
					);
					await tx.execute(sql`update "conversation_message" m set "conversation_id" = ${target.id}, "seq" = -v.next from (values ${values}) as v(id, next) where m."id" = v.id`);
					await tx.execute(sql`update "conversation_message" set "seq" = -"seq" where "conversation_id" = ${target.id} and "seq" < 0`);
				}
				// Each member's read mark, in the new numbering: the last message they had read, in any of the DMs.
				const members = await tx.select().from(conversationMember).where(inArray(conversationMember.conversationId, ids));
				const merged = new Map<string, { lastReadSeq: number; muted: boolean }>();
				for (const m of members) {
					const read = renumbered.filter((r) => r.conversationId === m.conversationId && r.seq <= m.lastReadSeq).reduce((max, r) => Math.max(max, r.next), 0);
					const was = merged.get(m.userId);
					merged.set(m.userId, { lastReadSeq: Math.max(was?.lastReadSeq ?? 0, read), muted: (was?.muted ?? false) || m.muted });
				}
				for (const [userId, v] of merged) {
					await tx
						.insert(conversationMember)
						.values({ conversationId: target.id, userId, ...v })
						.onConflictDoUpdate({ target: [conversationMember.conversationId, conversationMember.userId], set: v });
				}
				const others = rest.map((c) => c.id);
				await tx.update(chat).set({ conversationId: target.id }).where(inArray(chat.conversationId, others));
				await tx.update(conversation).set({ archivedAt: sql`now()` }).where(inArray(conversation.id, others));
				await addAliases(
					tx as never,
					others.map((id) => ({ orgId, kind: "conversation_id" as const, oldValue: id, targetKind: "conversation", targetId: target.id })),
				);
			});
			await progress(++done, groups.length);
		}
	},
};
