import { createRoute, z } from "@hono/zod-openapi";
import { notFound, RequestError } from "@yard/shared";
import { CalendarDto, CalendarEntryDto, CalendarQuery, CreateCalendarEntryBody, Ok, UpdateCalendarEntryBody } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import type { App, AppEnv } from "@yard/api/app.ts";
import { calendarEntry } from "@yard/api/db/schema/index.ts";
import type { AppDeps } from "@yard/api/deps.ts";
import { canSeeEntry, computedDates, entriesBetween, entryDtos, entryRemoved, entryWritten, registerCalendarGuard, type EntryRow } from "@yard/api/lib/calendar.ts";
import { errorResponses, jsonBody, jsonRes } from "@yard/api/lib/openapi.ts";
import { requireAuth } from "@yard/api/middleware/auth.ts";
import { requireWorkspace } from "@yard/api/lib/workspace-scope.ts";

const tags = ["calendar"];
const WsParam = z.object({ ws: z.string() });
const IdParam = z.object({ id: z.string() });

const show = createRoute({ method: "get", path: "/workspaces/{ws}/calendar", tags, summary: "Between two days: my entries and shared ones, cycle key dates, my tasks' due dates, and days that docs and messages mention", request: { params: WsParam, query: CalendarQuery }, responses: { 200: jsonRes(CalendarDto), ...errorResponses } });
const create = createRoute({ method: "post", path: "/workspaces/{ws}/calendar/entries", tags, summary: "Add an entry to my calendar; private unless `visibility` is `workspace`", request: { params: WsParam, body: jsonBody(CreateCalendarEntryBody) }, responses: { 200: jsonRes(CalendarEntryDto), ...errorResponses } });
const get = createRoute({ method: "get", path: "/calendar-entries/{id}", tags, summary: "One entry: mine, or one shared with the workspace", request: { params: IdParam }, responses: { 200: jsonRes(CalendarEntryDto), ...errorResponses } });
const update = createRoute({ method: "patch", path: "/calendar-entries/{id}", tags, summary: "Change my entry, or share it with the workspace", request: { params: IdParam, body: jsonBody(UpdateCalendarEntryBody) }, responses: { 200: jsonRes(CalendarEntryDto), ...errorResponses } });
const remove = createRoute({ method: "delete", path: "/calendar-entries/{id}", tags, summary: "Delete my entry", request: { params: IdParam }, responses: { 200: jsonRes(Ok), ...errorResponses } });

export default function registerCalendarRoutes(v1: App, deps: AppDeps): void {
	const { db } = deps;
	registerCalendarGuard();

	/** An entry the caller may see; someone else's private entry is not found. Changing one is its owner's only. */
	async function open(c: Context<AppEnv>, id: string, mine = false): Promise<EntryRow> {
		const me = requireAuth(c).user.id;
		const [row] = await db.select().from(calendarEntry).where(eq(calendarEntry.id, id));
		if (!row || !canSeeEntry(row, me)) throw notFound("calendar_entry_not_found");
		await requireWorkspace(c, row.workspaceId).catch((err) => {
			if (err instanceof RequestError && err.status === 404) throw notFound("calendar_entry_not_found");
			throw err;
		});
		if (mine && row.ownerId !== me) throw new RequestError(403, "forbidden", "Only its owner changes a calendar entry.");
		return row;
	}
	function announce(row: EntryRow, wasShared = false): void {
		const payload = { entryId: row.id };
		if (row.visibility === "workspace" || wasShared) deps.broker.publish(`ws:${row.workspaceId}`, "calendar.changed", payload);
		else deps.broker.publish(`user:${row.ownerId}`, "calendar.changed", payload);
	}
	function checkTimes(startsAt: Date, endsAt: Date): void {
		if (endsAt < startsAt) throw new RequestError(400, "invalid_request", "An entry ends after it starts.");
	}

	v1.openapi(show, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const q = c.req.valid("query");
		if (q.to < q.from) throw new RequestError(400, "invalid_request", "`to` is on or after `from`.");
		if ((Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 > 62) throw new RequestError(400, "invalid_request", "At most two months at once.");
		const input = { workspaceId: scope.workspace.id, userId: scope.auth.user.id, from: q.from, to: q.to, scope: q.scope ?? "all" } as const;
		const [rows, dates] = await Promise.all([entriesBetween(db, input), computedDates(db, input)]);
		return c.json({ entries: await entryDtos(db, rows, input.userId), dates }, 200);
	});

	v1.openapi(create, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const body = c.req.valid("json");
		const startsAt = new Date(body.startsAt);
		const endsAt = new Date(body.endsAt);
		checkTimes(startsAt, endsAt);
		const [row] = await db
			.insert(calendarEntry)
			.values({ workspaceId: scope.workspace.id, ownerId: scope.auth.user.id, title: body.title, notes: body.notes ?? null, startsAt, endsAt, allDay: body.allDay ?? false, visibility: body.visibility ?? "private" })
			.returning();
		await entryWritten(db, row!);
		announce(row!);
		return c.json((await entryDtos(db, [row!], scope.auth.user.id))[0]!, 200);
	});

	v1.openapi(get, async (c) => {
		const row = await open(c, c.req.valid("param").id);
		return c.json((await entryDtos(db, [row], requireAuth(c).user.id))[0]!, 200);
	});

	v1.openapi(update, async (c) => {
		const before = await open(c, c.req.valid("param").id, true);
		const body = c.req.valid("json");
		const startsAt = body.startsAt ? new Date(body.startsAt) : before.startsAt;
		const endsAt = body.endsAt ? new Date(body.endsAt) : before.endsAt;
		checkTimes(startsAt, endsAt);
		const [row] = await db
			.update(calendarEntry)
			.set({ ...(body.title !== undefined ? { title: body.title } : {}), ...(body.notes !== undefined ? { notes: body.notes } : {}), ...(body.allDay !== undefined ? { allDay: body.allDay } : {}), ...(body.visibility ? { visibility: body.visibility } : {}), startsAt, endsAt })
			.where(eq(calendarEntry.id, before.id))
			.returning();
		await entryWritten(db, row!);
		announce(row!, before.visibility === "workspace");
		return c.json((await entryDtos(db, [row!], before.ownerId))[0]!, 200);
	});

	v1.openapi(remove, async (c) => {
		const row = await open(c, c.req.valid("param").id, true);
		await db.delete(calendarEntry).where(eq(calendarEntry.id, row.id));
		await entryRemoved(db, row);
		announce(row);
		return c.json({ ok: true as const }, 200);
	});
}
