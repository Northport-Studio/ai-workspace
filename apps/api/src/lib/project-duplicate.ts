/**
 * Duplicate project (plan O §2.1, "Duplicate "<project>" setup"): a new project made the way New project makes one
 * (`createProjectRows`, one transaction, then `finishProject` on the runner), from what the source has: its parts,
 * colour, repositories (cloned again, on the branch it reads them at), machines, the caller's own agent accounts on it,
 * its secrets (as rows over the same sealed values; no sealed row is read or written), its members, its settings and
 * its saved views (the shared ones and the caller's own). Items are copied only when asked: open ones, as planned, with
 * new numbers and their parents kept. Nothing on disk is copied; the runner sets the new home up from scratch.
 */
import type { CreateProjectInput, DuplicateProjectBody } from "@yard/shared/contract";
import { and, asc, eq, inArray, isNull, notInArray, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { agentAccountProject, item, project, projectMember, projectRepo, savedView, secretName, workspaceRunner } from "../db/schema/index.ts";
import { allocateItemNumber } from "./items/numbers.ts";
import { type CreatedProject, type CreateProjectDeps, createProjectRows } from "./project-templates.ts";

type ProjectRow = typeof project.$inferSelect;

/**
 * The settings a copy takes over. An allowlist: a column added later is copied only once someone says it should be.
 * Not here: identity and state (id, slug, key, status, head, counters, layout), the computer and the bucket, the
 * reviewer agent (a row of the source's crew), the history remote and the apps domain (each belongs to one project).
 */
export const DUPLICATED_SETTINGS = [
	"orgAccess",
	"defaultAgent",
	"defaultModel",
	"defaultEffort",
	"crewNoOneLeft",
	"agentsMayMessage",
	"askBeforeAgentDocEdits",
	"modAiChanges",
	"agentTurnLimit",
	"delegateMaxChildren",
	"delegateMaxDepth",
	"askBefore",
	"checkoutMode",
	"useGpu",
	"useDocker",
	"useKvm",
	"deleteWorktreesWhenDone",
	"closedProjectRetentionDays",
	"autoApproveSpec",
	"autoPush",
	"autoOpenPr",
	"editRequiresOwnAccess",
	"prProjectContext",
	"autoResume",
	"verificationDepth",
	"mergeQueueWaitForChecks",
	"limitCpus",
	"limitMemoryMb",
	"checkMemoryMb",
	"shmMb",
	"appsPreviewVisibility",
	"logo",
	"logoSource",
	"logoRef",
	"runs",
	"templateId",
] as const satisfies readonly (keyof ProjectRow)[];

export const settingsOf = (source: ProjectRow): Partial<ProjectRow> => Object.fromEntries(DUPLICATED_SETTINGS.map((k) => [k, source[k]])) as Partial<ProjectRow>;

export interface DuplicatedProject extends CreatedProject {
	views: number;
}

/** The New project input that makes the copy: its parts, repositories and grants as the source has them. */
async function inputFrom(db: Db, source: ProjectRow, userId: string, body: DuplicateProjectBody): Promise<CreateProjectInput> {
	const repos = await db.select().from(projectRepo).where(eq(projectRepo.workspaceId, source.id));
	const machines = await db
		.select({ runnerId: workspaceRunner.runnerId })
		.from(workspaceRunner)
		.where(and(eq(workspaceRunner.workspaceId, source.id), isNull(workspaceRunner.containerId)));
	const accounts = await db
		.select({ id: agentAccountProject.accountId })
		.from(agentAccountProject)
		.where(and(eq(agentAccountProject.workspaceId, source.id), eq(agentAccountProject.userId, userId)))
		.orderBy(asc(agentAccountProject.position));
	// The project's secrets are rows over the org's; the copy names the org rows they stand for.
	const own = await db.select().from(secretName).where(eq(secretName.projectId, source.id));
	const orgRows = own.length ? await db.select().from(secretName).where(and(eq(secretName.orgId, source.orgId), isNull(secretName.projectId))) : [];
	const secrets = own.flatMap((s) => orgRows.filter((o) => o.sealedScope === s.sealedScope && o.sealedOwner === s.sealedOwner && o.sealedName === s.sealedName && o.name === s.name).map((o) => o.id));
	return {
		name: body.name,
		...(body.key ? { key: body.key } : {}),
		colour: source.colour,
		runnerId: body.runnerId ?? source.runnerId ?? "",
		parts: source.parts.length ? (source.parts as CreateProjectInput["parts"]) : undefined,
		repos: repos.map((r) => ({ repoId: r.repoId, ...(r.branch ? { branch: r.branch } : {}), main: r.isMain })),
		grants: { machines: machines.map((m) => m.runnerId), agentAccounts: accounts.map((a) => a.id), secrets: [...new Set(secrets)] },
	};
}

/** Makes the copy in one transaction; the caller seeds its crew and mods and sets it up on its computer after. */
export async function duplicateProject(deps: Pick<CreateProjectDeps, "db" | "workspaces" | "storage">, source: ProjectRow, userId: string, body: DuplicateProjectBody): Promise<DuplicatedProject> {
	const { db } = deps;
	const input = await inputFrom(db, source, userId, body);
	let views = 0;
	let items = 0;
	const made = await createProjectRows(deps, source.orgId, userId, input, async (tx, row) => {
		await tx.update(project).set(settingsOf(source)).where(eq(project.id, row.id));

		// Members as they are; whoever duplicates it can always edit the copy.
		const members = await tx.select().from(projectMember).where(eq(projectMember.workspaceId, source.id));
		const rows = [...members.filter((m) => m.userId !== userId).map((m) => ({ workspaceId: row.id, userId: m.userId, role: m.role })), { workspaceId: row.id, userId, role: "editor" as const }];
		await tx.insert(projectMember).values(rows);

		// Shared views and the caller's own; other people's own views stay theirs.
		const saved = await tx
			.select()
			.from(savedView)
			.where(and(eq(savedView.projectId, source.id), or(inArray(savedView.ownerKind, ["project", "org"]), eq(savedView.userId, userId))));
		if (saved.length) {
			await tx.insert(savedView).values(
				saved.map((v) => ({ orgId: v.orgId, projectId: row.id, ownerKind: v.ownerKind, userId: v.userId, app: v.app, name: v.name, layout: v.layout, query: v.query, builtIn: v.builtIn, starred: v.starred, pinnedToSidebar: v.pinnedToSidebar, position: v.position, createdBy: userId })),
			);
		}
		views = saved.length;

		if (body.items) items = await copyItems(tx, source, row, userId);
	});
	return { ...made, result: { ...made.result, items: made.result.items + items }, views };
}

/** The source's open items, as planned, in number order, with new numbers; a parent that was copied stays the parent. */
async function copyItems(tx: Db, source: ProjectRow, row: ProjectRow, userId: string): Promise<number> {
	const open = await tx
		.select()
		.from(item)
		.where(and(eq(item.projectId, source.id), isNull(item.deletedAt), or(isNull(item.status), notInArray(item.status, ["done", "dropped"])), or(isNull(item.statusOverride), eq(item.statusOverride, "planned"))))
		.orderBy(asc(item.number));
	const ids = new Map<string, string>();
	for (const s of open) {
		const number = await allocateItemNumber(tx, row.id);
		const [copy] = await tx
			.insert(item)
			.values({ orgId: row.orgId, projectId: row.id, number, kind: s.kind, title: s.title, body: s.body, instructions: s.instructions, flow: s.flow, checkoutMode: s.checkoutMode, area: s.area, effort: s.effort, impact: s.impact, priority: s.priority, position: s.position, plannedOn: s.plannedOn, dueOn: s.dueOn, assigneeUserId: s.assigneeUserId, createdBy: userId })
			.returning({ id: item.id });
		ids.set(s.id, copy!.id);
	}
	for (const s of open) {
		const parent = s.parentId ? ids.get(s.parentId) : undefined;
		if (parent) await tx.update(item).set({ parentId: parent }).where(eq(item.id, ids.get(s.id)!));
	}
	return open.length;
}
