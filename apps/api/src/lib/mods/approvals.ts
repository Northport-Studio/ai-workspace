/**
 * Approvals of mod runs. An action that writes, and an `ask` step, run only with a yes the API issued: a `mod_approval`
 * row for one person, one action at one place (workspace and project) and the exact inputs, good for
 * `APPROVAL_TTL_MS` and used once. The request's own `approved` flag is not trusted. The web app's confirm dialog
 * (and `yard mod run --yes`) asks for one with the same inputs and runs with it; an agent's `yard mod run` in a box
 * cannot get one (box ops have no route to it), so its writes still stop with `needs_approval`.
 */
import { RequestError } from "@yard/shared";
import type { ModApproval } from "@yard/shared/contract";
import { and, eq, gt, isNull, lt, or } from "drizzle-orm";
import { createHash } from "node:crypto";
import { modApproval } from "../../db/schema/index.ts";
import type { Db } from "../../db/client.ts";

export const APPROVAL_TTL_MS = 5 * 60_000;

/** JSON with every object's keys sorted, so the same inputs always hash the same. */
export function canonicalJson(value: unknown): string {
	if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
	if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : canonicalJson(v))).join(",")}]`;
	const entries = Object.entries(value as Record<string, unknown>)
		.filter(([, v]) => v !== undefined)
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
	return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export const argsHash = (args: Record<string, unknown>): string => createHash("sha256").update(canonicalJson(args)).digest("hex");

export interface ApprovalPlace {
	orgId: string;
	workspaceId: string;
	projectId?: string | null;
}

/** Issues a yes for one run by `userId`. The caller has checked they may run the action here. */
export async function issueApproval(db: Db, place: ApprovalPlace, userId: string, action: string, args: Record<string, unknown>): Promise<ModApproval> {
	const now = new Date();
	// Spent and stale ones of this person go as new ones come.
	await db.delete(modApproval).where(and(eq(modApproval.userId, userId), or(lt(modApproval.expiresAt, now), lt(modApproval.usedAt, new Date(now.getTime() - APPROVAL_TTL_MS)))));
	const expiresAt = new Date(now.getTime() + APPROVAL_TTL_MS);
	const [row] = await db
		.insert(modApproval)
		.values({ orgId: place.orgId, workspaceId: place.workspaceId, projectId: place.projectId ?? "", userId, action, argsHash: argsHash(args), expiresAt })
		.returning({ id: modApproval.id });
	return { id: row!.id, action, expiresAt: expiresAt.toISOString() };
}

/**
 * Uses an approval: it must be this person's, for this action, place and inputs, not expired and not used. Marked
 * used in the same statement, so two runs racing with one approval cannot both pass. Refuses with 409
 * `approval_invalid` otherwise; a wrong one is not spent.
 */
export async function consumeApproval(db: Db, place: ApprovalPlace, userId: string, action: string, args: Record<string, unknown>, id: string): Promise<void> {
	const now = new Date();
	const used = await db
		.update(modApproval)
		.set({ usedAt: now })
		.where(
			and(
				eq(modApproval.id, id),
				eq(modApproval.userId, userId),
				eq(modApproval.workspaceId, place.workspaceId),
				eq(modApproval.projectId, place.projectId ?? ""),
				eq(modApproval.action, action),
				eq(modApproval.argsHash, argsHash(args)),
				isNull(modApproval.usedAt),
				gt(modApproval.expiresAt, now),
			),
		)
		.returning({ id: modApproval.id });
	if (used.length !== 1) throw new RequestError(409, "approval_invalid", "This approval is used, expired, or for another run (other inputs, action, place or person). Confirm again.");
}
