/**
 * DM42: mods' data keyed by the new model. A mod switched on or a value kept for an old project (a container, scope
 * `project` in `mod_install` and `mod_kv`) gets the id of the item that container became (`item.container_id`). The
 * workspace-keyed rows need nothing: their `project_id` is a generated column. Only empty `item_id`s are written, so a
 * re-run writes nothing. It is registered after the item backfill (DM11) so the items exist; rows written since carry
 * their item already (`modItemId` in `lib/mods/catalog.ts`).
 *
 * No secret is near: mod webhooks' signing secrets (`instance` scope, `mod-hook:<id>`) are not read or written.
 */
import { sql } from "drizzle-orm";
import { project } from "../../../db/schema/index.ts";
import type { MigrationJob } from "../registry.ts";

const TABLES = ["mod_install", "mod_kv"] as const;

export const modsRekeyJob: MigrationJob = {
	name: "mods-rekey",
	scope: "org",
	async scopes({ db }) {
		const rows = await db.selectDistinct({ orgId: project.orgId }).from(project);
		return rows.map((r) => r.orgId);
	},
	async run({ deps, scopeId, done, progress }) {
		for (let i = done; i < TABLES.length; i++) {
			const table = sql.identifier(TABLES[i]!);
			await deps.db.execute(
				sql`update ${table} m set "item_id" = i."id" from "item" i
					where m."org_id" = ${scopeId} and m."scope" = 'project' and m."item_id" is null and i."container_id" = m."scope_id"`,
			);
			await progress(i + 1, TABLES.length);
		}
	},
};
