/**
 * DM16: comments on any object. Every thread from before gets its `object_id` from what it was anchored to (an
 * entity's object, a doc passage's doc, a project's canvas, spec or diff line its item); the anchor and the thread are
 * otherwise left as they are. Threads on the workspace canvas have no object and keep none. Runs per project after
 * `object-backfill` of its org, whose objects it points at; a re-run only looks at threads still without one.
 */
import { and, asc, eq, exists, gt, isNull } from "drizzle-orm";
import { commentThread, dataMigration, project } from "../../../db/schema/index.ts";
import { objectOfThread } from "../../comments.ts";
import type { MigrationJob } from "../registry.ts";

const BATCH = 500;

export const commentObjectsJob: MigrationJob = {
	name: "comment-objects",
	scope: "project",
	async scopes({ db }) {
		const backfilled = db
			.select({ one: dataMigration.id })
			.from(dataMigration)
			.where(and(eq(dataMigration.name, "object-backfill"), eq(dataMigration.scopeKind, "org"), eq(dataMigration.scopeId, project.orgId), eq(dataMigration.state, "done")));
		return (await db.select({ id: project.id }).from(project).where(exists(backfilled))).map((r) => r.id);
	},
	async run({ deps, scopeId, progress }) {
		const db = deps.db;
		let after = "";
		let done = 0;
		for (;;) {
			const rows = await db
				.select()
				.from(commentThread)
				.where(and(eq(commentThread.workspaceId, scopeId!), isNull(commentThread.objectId), gt(commentThread.id, after)))
				.orderBy(asc(commentThread.id))
				.limit(BATCH);
			for (const r of rows) {
				const objectId = await objectOfThread(db, r);
				if (objectId) await db.update(commentThread).set({ objectId }).where(and(eq(commentThread.id, r.id), isNull(commentThread.objectId)));
			}
			done += rows.length;
			await progress(done, done);
			if (rows.length < BATCH) break;
			after = rows[rows.length - 1]!.id;
		}
	},
};
