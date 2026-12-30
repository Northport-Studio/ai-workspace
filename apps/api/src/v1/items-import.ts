/**
 * Importing items from a pasted sheet (plan O59): plan's sprint-sheet import, now that plan is part of Items. One item
 * per row, made the way `POST /projects/{project}/items` makes one (`createItem`); a row that can't be read is skipped
 * and said why, never the whole import. With `cycle`, a cycle is made first and every item belongs to it.
 */
import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { ItemKind, ItemPriority, ItemsImport, ItemsImportResult, type ItemSummary, type ItemsImportSkip } from "@yard/shared/contract";
import { priorityValue } from "@yard/shared/item";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { cycle, orgMember, user } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { projectKeys, itemDto } from "../lib/items/query.ts";
import { createItem } from "../lib/items/write.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { splitLine } from "../lib/plan.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["items"];
const MAX_ROWS = 500;

const importRoute = createRoute({
	method: "post",
	path: "/projects/{project}/items/import",
	tags,
	summary: "Make items from a pasted sheet (CSV or TSV: title, kind, priority, due, assignee email), optionally in a new cycle",
	request: { params: z.object({ project: z.string() }), body: jsonBody(ItemsImport) },
	responses: { 200: jsonRes(ItemsImportResult), ...errorResponses },
});

type Column = "title" | "kind" | "priority" | "due" | "assignee";
const COLUMNS: Record<string, Column> = { title: "title", name: "title", summary: "title", item: "title", kind: "kind", type: "kind", priority: "priority", due: "due", "due date": "due", "due on": "due", assignee: "assignee", owner: "assignee", "assignee email": "assignee", email: "assignee" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The rows of a pasted sheet, keyed by column, with their line in the text. */
export function parseItemsSheet(text: string): { rows: { line: number; cells: Partial<Record<Column, string>> }[]; titled: boolean } {
	const lines = text.split(/\r?\n/).map((raw, i) => ({ raw, line: i + 1 })).filter((l) => l.raw.trim());
	if (!lines.length) return { rows: [], titled: false };
	const sep = lines[0]!.raw.includes("\t") ? "\t" : ",";
	const header = splitLine(lines[0]!.raw, sep).map((name) => COLUMNS[name.toLowerCase()] ?? null);
	const rows = lines.slice(1).map(({ raw, line }) => {
		const cells: Partial<Record<Column, string>> = {};
		splitLine(raw, sep).forEach((value, i) => {
			const key = header[i];
			if (key && value && cells[key] === undefined) cells[key] = value;
		});
		return { line, cells };
	});
	return { rows, titled: header.includes("title") };
}

export function registerItemImportRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;

	v1.openapi(importRoute, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").project, "edit");
		const body = c.req.valid("json");
		const { rows, titled } = parseItemsSheet(body.text);
		if (!titled) throw new RequestError(400, "no_title_column", "The first row names the columns: one of them must be title.");
		if (!rows.length) throw new RequestError(400, "nothing_to_import", "No rows under the header.");
		if (rows.length > MAX_ROWS) throw new RequestError(400, "too_many_rows", `At most ${MAX_ROWS} rows at a time.`);

		// Assignees by email: only people in the org.
		const emails = [...new Set(rows.flatMap((r) => (r.cells.assignee ? [r.cells.assignee.toLowerCase()] : [])))];
		const people = emails.length
			? await db
					.select({ id: user.id, email: user.email })
					.from(user)
					.innerJoin(orgMember, and(eq(orgMember.userId, user.id), eq(orgMember.orgId, scope.org.id)))
					.where(inArray(sql`lower(${user.email})`, emails))
			: [];
		const byEmail = new Map(people.map((p) => [p.email.toLowerCase(), p.id]));

		let cycleId: string | null = null;
		if (body.cycle) {
			const [made] = await db.insert(cycle).values({ workspaceId: scope.workspace.id, kind: "cycle", name: body.cycle.name, startsOn: body.cycle.startsOn, endsOn: body.cycle.endsOn, createdBy: scope.auth.user.id }).returning({ id: cycle.id });
			cycleId = made!.id;
		}

		const key = (await projectKeys(db, [scope.workspace.id])).get(scope.workspace.id) ?? null;
		const created: ItemSummary[] = [];
		const skipped: ItemsImportSkip[] = [];
		for (const { line, cells } of rows) {
			const title = cells.title?.trim();
			if (!title) {
				skipped.push({ line, reason: "no title" });
				continue;
			}
			if (title.length > 300) {
				skipped.push({ line, reason: "the title is longer than 300 characters" });
				continue;
			}
			const kind = cells.kind ? ItemKind.safeParse(cells.kind.toLowerCase()) : null;
			if (kind && !kind.success) {
				skipped.push({ line, reason: `unknown kind "${cells.kind}" (task, goal or investigation)` });
				continue;
			}
			const priority = cells.priority ? ItemPriority.safeParse(cells.priority.toLowerCase()) : null;
			if (priority && !priority.success) {
				skipped.push({ line, reason: `unknown priority "${cells.priority}" (none, low, medium, high or urgent)` });
				continue;
			}
			if (cells.due && !DATE.test(cells.due)) {
				skipped.push({ line, reason: `the due date "${cells.due}" is not YYYY-MM-DD` });
				continue;
			}
			const assignee = cells.assignee ? byEmail.get(cells.assignee.toLowerCase()) : undefined;
			if (cells.assignee && !assignee) {
				skipped.push({ line, reason: `${cells.assignee} is not in this org` });
				continue;
			}
			const { row } = await createItem(
				deps,
				{ orgId: scope.org.id, projectId: scope.workspace.id },
				{
					title,
					createdBy: scope.auth.user.id,
					...(kind?.success ? { kind: kind.data } : {}),
					...(priority?.success ? { priority: priorityValue(priority.data) } : {}),
					...(cells.due ? { dueOn: cells.due } : {}),
					...(assignee ? { assigneeUserId: assignee } : {}),
					...(cycleId ? { milestoneId: cycleId } : {}),
				},
				(r) => itemDto(r, key),
			);
			created.push(itemDto(row, key));
		}
		return c.json({ created, skipped, cycleId }, 200);
	});
}
