import { RequestError } from "@yard/shared";
import type { PrivateContentCheck } from "@yard/shared/contract";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { githubInstallation, org, orgMember, runner, storageBucket, workspace } from "../db/schema/index.ts";
import type { Storage } from "./storage.ts";

type RunnerRow = typeof runner.$inferSelect;

/**
 * Private content mode (docs/security.md → Private mode). The runner enforces it (`apps/runner/src/direct/policy.ts`);
 * the API only decides whether an org may turn it on, keeps new workspaces on runners that enforce it, and refuses the
 * content routes it would otherwise relay, so a browser is told why instead of getting the runner's refusal.
 */

/** Why this runner cannot hold a private workspace, or null when it can. */
export function runnerRefusal(row: Pick<RunnerRow, "privateContent" | "devicePublicKey" | "directUrl" | "directStatus">): PrivateContentCheck["reason"] {
	if (!row.privateContent) return "no_private_runner";
	if (!row.devicePublicKey) return "runner_unpinned";
	if (!row.directUrl || row.directStatus !== "ok") return "runner_no_direct";
	return null;
}

const MESSAGES: Record<NonNullable<PrivateContentCheck["reason"]>, string> = {
	no_private_runner: "None of this organization's runners is private. Run yard runner private on, on the machine, and restart it.",
	runner_unpinned: "The private runner is not pinned to its machine yet. Reconnect it with a current runner so it proves its device.",
	runner_no_direct: "The private runner has no verified https address, so browsers cannot reach it. Set one on the Runners page.",
	platform_bucket: "Workspace files would go to Yard's bucket. Add your own bucket and make it the default, or use none.",
	github_app_missing: "Install the Yard GitHub App on your GitHub account: in private mode Yard opens pull requests with it, not with people's tokens.",
	workspace_not_private: "Some workspaces are on runners that are not private. Move or archive them first.",
};

/** Whether `orgId` may turn private content on: the first thing in the way, and the runners that qualify. */
export async function checkPrivateContent(db: Db, storage: Storage, orgId: string): Promise<PrivateContentCheck> {
	const refuse = (reason: NonNullable<PrivateContentCheck["reason"]>, ready: string[] = []): PrivateContentCheck => ({ ok: false, reason, message: MESSAGES[reason], ready });
	const runners = await db.select().from(runner).where(and(eq(runner.scope, "org"), eq(runner.orgId, orgId)));
	const ready = runners.filter((r) => runnerRefusal(r) === null).map((r) => r.id);
	if (!ready.length) {
		// The refusal of the runner that got furthest: a private runner's missing pin says more than "none is private".
		const order: NonNullable<PrivateContentCheck["reason"]>[] = ["runner_no_direct", "runner_unpinned", "no_private_runner"];
		const reasons = new Set(runners.map((r) => runnerRefusal(r)));
		return refuse(order.find((r) => reasons.has(r)) ?? "no_private_runner");
	}

	const bucket = await storage.defaultBucketRow(orgId);
	if (bucket?.scope === "instance") return refuse("platform_bucket", ready);
	const active = await db.select({ id: workspace.id, runnerId: workspace.runnerId, bucketId: workspace.storageBucketId }).from(workspace).where(and(eq(workspace.orgId, orgId), ne(workspace.status, "archived")));
	const bucketIds = [...new Set(active.map((w) => w.bucketId).filter((id): id is string => !!id))];
	if (bucketIds.length) {
		const shared = await db.select({ id: storageBucket.id }).from(storageBucket).where(and(inArray(storageBucket.id, bucketIds), eq(storageBucket.scope, "instance")));
		if (shared.length) return refuse("platform_bucket", ready);
	}

	const [app] = await db.select({ id: githubInstallation.id }).from(githubInstallation).where(and(eq(githubInstallation.orgId, orgId), isNull(githubInstallation.suspendedAt)));
	if (!app) return refuse("github_app_missing", ready);

	if (active.some((w) => !w.runnerId || !ready.includes(w.runnerId))) return refuse("workspace_not_private", ready);
	return { ok: true, reason: null, message: null, ready };
}

/** Whether the org a workspace belongs to keeps its content private. */
export async function isPrivateOrg(db: Db, orgId: string): Promise<boolean> {
	const [row] = await db.select({ on: org.privateContent }).from(org).where(eq(org.id, orgId));
	return row?.on === true;
}

/** Refuses a route that would carry a private workspace's content through the API. */
export async function refusePrivateContent(db: Db, ws: { orgId: string }): Promise<void> {
	if (await isPrivateOrg(db, ws.orgId)) {
		throw new RequestError(409, "private_runner", "This workspace keeps its content on its runner: open it from a browser that can reach the runner's own address.");
	}
}

/** A new workspace of a private org goes only on a runner that qualifies. */
export async function assertPlacement(db: Db, orgId: string, runnerRow: Pick<RunnerRow, "privateContent" | "devicePublicKey" | "directUrl" | "directStatus" | "scope">): Promise<void> {
	if (!(await isPrivateOrg(db, orgId))) return;
	const reason = runnerRow.scope === "org" ? runnerRefusal(runnerRow) : "no_private_runner";
	if (reason) throw new RequestError(409, "runner_not_private", "This organization keeps content private: new workspaces go only on its own private runners.");
}

/**
 * Where a person's secrets are kept when they belong to a private org (Phase 4, docs/security.md → Private mode): that
 * org's private runner that is online (the first, when there are several). Null when they belong to none, or none of
 * those runners is online.
 */
export async function keepingRunner(db: Db, isOnline: (runnerId: string) => boolean, userId: string): Promise<string | null> {
	const rows = await db
		.select({ id: runner.id })
		.from(orgMember)
		.innerJoin(org, and(eq(org.id, orgMember.orgId), eq(org.privateContent, true)))
		.innerJoin(runner, and(eq(runner.orgId, org.id), eq(runner.scope, "org"), eq(runner.privateContent, true)))
		.where(eq(orgMember.userId, userId))
		.orderBy(runner.createdAt);
	return rows.find((r) => isOnline(r.id))?.id ?? null;
}

/** Whether this person belongs to an org that keeps content private (their secrets then belong on its runner). */
export async function inPrivateOrg(db: Db, userId: string): Promise<boolean> {
	const [row] = await db.select({ id: org.id }).from(orgMember).innerJoin(org, and(eq(org.id, orgMember.orgId), eq(org.privateContent, true))).where(eq(orgMember.userId, userId)).limit(1);
	return !!row;
}
