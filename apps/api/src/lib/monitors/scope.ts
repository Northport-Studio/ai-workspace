import { canEditWorkspace, notFound } from "@yard/shared";
import { eq } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { Context } from "hono";
import type { AppEnv } from "../../app.ts";
import { type Need, requireWorkspace, type WorkspaceScope } from "../workspace-scope.ts";

/**
 * Authorise a request on one monitor row: the row's workspace decides (never a request field), and a row the
 * caller cannot see is a 404 like one that does not exist.
 */
export async function requireMonitorRow<T extends PgTable & { id: PgColumn; workspaceId: PgColumn }>(
	c: Context<AppEnv>,
	table: T,
	id: string,
	need: Need,
	missing: string,
): Promise<{ row: T["$inferSelect"]; scope: WorkspaceScope; canEdit: boolean }> {
	const db = c.get("deps").db;
	// biome-ignore lint/suspicious/noExplicitAny: drizzle's select over a generic table
	const [row] = (await db.select().from(table as any).where(eq(table.id, id))) as T["$inferSelect"][];
	if (!row) throw notFound(missing);
	try {
		const scope = await requireWorkspace(c, (row as { workspaceId: string }).workspaceId, need);
		return { row, scope, canEdit: canEditWorkspace(scope.role) };
	} catch (err) {
		// A workspace the caller cannot see hides the row; a 403 (view-only) stays a 403.
		if ((err as { status?: number }).status === 404) throw notFound(missing);
		throw err;
	}
}
