/**
 * Who may open a project's page (docs/public/features/pages.md). Decided from the rows, never from a request:
 *
 * - In the project (the Pages tab): anyone who can see the project's workspace, viewers included.
 * - By its link (`/p/<id>`): nobody while the page is "Only this project"; with `workspace`, anyone who can see the
 *   workspace; with `people`, them too and each `page_member` who is still in the page's organization.
 *
 * Whoever may open a page may also read and add comments on it, and only on it.
 */
import { canEditWorkspace } from "@yard/shared";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { org, orgMember, page, pageMember, user, workspace } from "../../db/schema/index.ts";
import { workspaceAccess } from "../workspace-scope.ts";

export type PageRow = typeof page.$inferSelect;

export interface PageStanding {
	/** `workspace`: they can see the workspace; `member`: only this page, as one of the people it was shared with. */
	via: "workspace" | "member";
	/** May they change it (restore a version, share it)? Only editors of the workspace. */
	canEdit: boolean;
}

/** A person's standing on a page in its project (the Pages tab): what they have on the workspace. */
export async function projectPageStanding(db: Db, userId: string, workspaceId: string): Promise<PageStanding | null> {
	const scope = await workspaceAccess(db, userId, workspaceId);
	if (!scope) return null;
	return { via: "workspace", canEdit: canEditWorkspace(scope.role) && !scope.seatLimited };
}

/** A person's standing on a page reached by its link; null when the link opens nothing for them. */
export async function linkPageStanding(db: Db, userId: string, row: PageRow): Promise<PageStanding | null> {
	if (row.visibility === "project") return null;
	const viaWorkspace = await projectPageStanding(db, userId, row.workspaceId);
	if (viaWorkspace) return viaWorkspace;
	if (row.visibility !== "people") return null;
	return (await isPageMember(db, userId, row)) ? { via: "member", canEdit: false } : null;
}

/** Whether a person was added to this page and is still an active member of its organization. */
export async function isPageMember(db: Db, userId: string, row: Pick<PageRow, "id" | "workspaceId">): Promise<boolean> {
	const [found] = await db
		.select({ userId: pageMember.userId })
		.from(pageMember)
		.innerJoin(workspace, eq(workspace.id, row.workspaceId))
		.innerJoin(org, eq(org.id, workspace.orgId))
		.innerJoin(orgMember, and(eq(orgMember.orgId, org.id), eq(orgMember.userId, pageMember.userId)))
		.innerJoin(user, and(eq(user.id, pageMember.userId), isNull(user.disabledAt)))
		.where(and(eq(pageMember.pageId, row.id), eq(pageMember.userId, userId)));
	return !!found;
}

/** A page's standing for anyone: through the project when they can see the workspace, else through its link. */
export async function pageStanding(db: Db, userId: string, row: PageRow): Promise<PageStanding | null> {
	return (await projectPageStanding(db, userId, row.workspaceId)) ?? (row.visibility === "people" && (await isPageMember(db, userId, row)) ? { via: "member", canEdit: false } : null);
}
