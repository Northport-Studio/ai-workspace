/**
 * Proposal cards (`agent_proposal`): what an agent wants to do from a conversation, as each viewer sees it. The asker
 * confirms a project (Start project / Edit / Cancel); only the project's owner approves or declines a suggested change.
 */
import { projectHref } from "@yard/shared";
import type { AgentProposalDto } from "@yard/shared/contract";
import { eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { agentProposal, container, org, user, workspace } from "../db/schema/index.ts";

export type ProposalRow = typeof agentProposal.$inferSelect;

/** The project a proposal is about: the one it made (`project`, once confirmed) or the one a change is for. */
export const projectOfProposal = (row: Pick<ProposalRow, "kind" | "payload" | "targetKey">): string | null => {
	if (row.targetKey?.startsWith("project:")) return row.targetKey.slice("project:".length);
	if (row.kind === "change" && typeof row.payload.containerId === "string") return row.payload.containerId;
	return null;
};

/** The cards of these messages, as `viewer` sees them, by message id. */
export async function proposalsOfMessages(db: Db, messageIds: string[], viewer: string): Promise<Map<string, AgentProposalDto>> {
	const out = new Map<string, AgentProposalDto>();
	if (!messageIds.length) return out;
	const rows = await db.select().from(agentProposal).where(inArray(agentProposal.messageId, messageIds));
	if (!rows.length) return out;
	const people = [...new Set(rows.flatMap((row) => [row.askedBy, ...(row.decidedByRequired ? [row.decidedByRequired] : [])]))];
	const names = new Map((await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, people))).map((u) => [u.id, u.name]));
	const projectIds = [...new Set(rows.flatMap((row) => projectOfProposal(row) ?? []))];
	const projects = projectIds.length
		? await db
				.select({ id: container.id, slug: container.slug, title: container.title, status: container.status, agentState: container.agentState, closedAt: container.closedAt, org: org.slug, ws: workspace.slug })
				.from(container)
				.innerJoin(workspace, eq(workspace.id, container.workspaceId))
				.innerJoin(org, eq(org.id, workspace.orgId))
				.where(inArray(container.id, projectIds))
		: [];
	const projectOf = new Map(projects.map((p) => [p.id, p]));
	const person = (id: string) => ({ id, name: names.get(id) ?? "Someone", image: null });
	for (const row of rows) {
		const pid = projectOfProposal(row);
		const p = pid ? projectOf.get(pid) : undefined;
		const open = row.state === "proposed";
		out.set(row.messageId, {
			id: row.id,
			kind: row.kind,
			state: row.state,
			payload: row.payload,
			previous: row.history.at(-1) ?? null,
			askedBy: person(row.askedBy),
			owner: row.decidedByRequired ? person(row.decidedByRequired) : null,
			mayConfirm: open && row.kind !== "change" && row.askedBy === viewer,
			mayDecide: open && row.kind === "change" && row.decidedByRequired === viewer,
			mayUndo: row.state === "applied" && row.kind === "change" && row.decidedByRequired === viewer,
			byRule: row.state === "applied" && !!(row.payload as { byRule?: boolean }).byRule,
			project: p ? { id: p.id, slug: p.slug, title: p.title, state: p.closedAt ? "closed" : p.agentState === "idle" ? p.status : p.agentState, branch: `ctr/${p.slug}`, href: projectHref(p.org, p.ws, p.slug) } : null,
			createdAt: row.createdAt.toISOString(),
			decidedAt: row.decidedAt?.toISOString() ?? null,
		});
	}
	return out;
}
