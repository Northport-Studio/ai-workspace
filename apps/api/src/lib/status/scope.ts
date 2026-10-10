import { canEditWorkspace, notFound } from "@yard/shared";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../../app.ts";
import { incident, incidentDraft, maintenanceWindow, statusComponent, statusPage, statusSubscriber } from "../../db/schema/index.ts";
import { requireAuth } from "../../middleware/auth.ts";
import { type Need, requireWorkspace, type WorkspaceScope } from "../workspace-scope.ts";
import type { ComponentRow, IncidentRow, MaintenanceRow, PageRow } from "./service.ts";

/**
 * Authorising a request on a status row: the page's workspace decides, read from the row (never from a request
 * field). A row the caller cannot see answers like one that does not exist; view-only access to an edit is a 403.
 */

interface Scoped {
	scope: WorkspaceScope;
	canEdit: boolean;
}

async function through(c: Context<AppEnv>, workspaceId: string, need: Need, missing: string): Promise<Scoped> {
	try {
		const scope = await requireWorkspace(c, workspaceId, need);
		return { scope, canEdit: canEditWorkspace(scope.role) };
	} catch (err) {
		if ((err as { status?: number }).status === 404) throw notFound(missing);
		throw err;
	}
}

const db = (c: Context<AppEnv>) => c.get("deps").db;

export async function requirePage(c: Context<AppEnv>, id: string, need: Need = "view"): Promise<Scoped & { page: PageRow }> {
	requireAuth(c);
	const [page] = await db(c).select().from(statusPage).where(eq(statusPage.id, id));
	if (!page) throw notFound("status_page_not_found");
	return { page, ...(await through(c, page.workspaceId, need, "status_page_not_found")) };
}

export async function requireComponent(c: Context<AppEnv>, id: string, need: Need): Promise<Scoped & { component: ComponentRow; page: PageRow }> {
	requireAuth(c);
	const [row] = await db(c).select({ component: statusComponent, page: statusPage }).from(statusComponent).innerJoin(statusPage, eq(statusPage.id, statusComponent.pageId)).where(eq(statusComponent.id, id));
	if (!row) throw notFound("component_not_found");
	return { ...row, ...(await through(c, row.page.workspaceId, need, "component_not_found")) };
}

export async function requireIncident(c: Context<AppEnv>, id: string, need: Need = "view"): Promise<Scoped & { incident: IncidentRow; page: PageRow }> {
	requireAuth(c);
	const [row] = await db(c).select({ incident, page: statusPage }).from(incident).innerJoin(statusPage, eq(statusPage.id, incident.pageId)).where(eq(incident.id, id));
	if (!row) throw notFound("incident_not_found");
	return { ...row, ...(await through(c, row.page.workspaceId, need, "incident_not_found")) };
}

export async function requireMaintenance(c: Context<AppEnv>, id: string, need: Need): Promise<Scoped & { maintenance: MaintenanceRow; page: PageRow }> {
	requireAuth(c);
	const [row] = await db(c).select({ maintenance: maintenanceWindow, page: statusPage }).from(maintenanceWindow).innerJoin(statusPage, eq(statusPage.id, maintenanceWindow.pageId)).where(eq(maintenanceWindow.id, id));
	if (!row) throw notFound("maintenance_not_found");
	return { ...row, ...(await through(c, row.page.workspaceId, need, "maintenance_not_found")) };
}

export async function requireSubscriber(c: Context<AppEnv>, id: string, need: Need): Promise<Scoped & { subscriber: typeof statusSubscriber.$inferSelect; page: PageRow }> {
	requireAuth(c);
	const [row] = await db(c).select({ subscriber: statusSubscriber, page: statusPage }).from(statusSubscriber).innerJoin(statusPage, eq(statusPage.id, statusSubscriber.pageId)).where(eq(statusSubscriber.id, id));
	if (!row) throw notFound("status_page_not_found");
	return { ...row, ...(await through(c, row.page.workspaceId, need, "status_page_not_found")) };
}

export async function requireDraft(c: Context<AppEnv>, id: string, need: Need): Promise<Scoped & { draft: typeof incidentDraft.$inferSelect; incident: IncidentRow; page: PageRow }> {
	requireAuth(c);
	const [row] = await db(c)
		.select({ draft: incidentDraft, incident, page: statusPage })
		.from(incidentDraft)
		.innerJoin(incident, eq(incident.id, incidentDraft.incidentId))
		.innerJoin(statusPage, eq(statusPage.id, incident.pageId))
		.where(eq(incidentDraft.id, id));
	if (!row) throw notFound("draft_not_found");
	return { ...row, ...(await through(c, row.page.workspaceId, need, "draft_not_found")) };
}
