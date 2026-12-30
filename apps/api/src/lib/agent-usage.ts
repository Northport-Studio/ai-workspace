/**
 * Spend and caps of agent accounts (plan D, DM28). A turn's cost lands in `agent_usage` with the account it ran on;
 * a month's spend is summed from there, per account and per project. An account at its `monthly_cap_cents` either
 * pauses (its turns wait until the month turns, through the same hold as a provider's usage limit) or falls back to
 * the next account by `agent_account_project.position` (`Crew.pick` walks past it). A turn under way is never cut
 * short: the cap is checked when the next turn picks its account.
 */
import { and, eq, gte, inArray, isNotNull, or, sql } from "drizzle-orm";
import { agentAccount, agentLimitSnapshot, agentUsage, agentUsageLimit, chatQueue } from "../db/schema/index.ts";
import type { Db } from "../db/client.ts";

type AccountRow = typeof agentAccount.$inferSelect;

/** The first moment of the month `at` is in, in UTC: caps are per calendar month. */
export const monthStart = (at = new Date()): Date => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
/** When the next month starts: a paused account carries on then. */
export const nextMonthStart = (at = new Date()): Date => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));

const cents = (usd: number | null | undefined) => Math.round((usd ?? 0) * 100);

/** This month's spend in cents of each account, by id (accounts with none are absent). */
export async function monthSpend(db: Db, accountIds: string[], at = new Date()): Promise<Map<string, number>> {
	if (!accountIds.length) return new Map();
	const rows = await db
		.select({ accountId: agentUsage.accountId, usd: sql<number | null>`sum(${agentUsage.costUsd})::float8` })
		.from(agentUsage)
		.where(and(inArray(agentUsage.accountId, accountIds), gte(agentUsage.at, monthStart(at))))
		.groupBy(agentUsage.accountId);
	return new Map(rows.map((r) => [r.accountId!, cents(r.usd)]));
}

/** This month's spend in cents of each account in one project (`workspace_id`), by account id. */
export async function projectMonthSpend(db: Db, projectId: string, accountIds: string[], at = new Date()): Promise<Map<string, number>> {
	if (!accountIds.length) return new Map();
	const rows = await db
		.select({ accountId: agentUsage.accountId, usd: sql<number | null>`sum(${agentUsage.costUsd})::float8` })
		.from(agentUsage)
		.where(and(eq(agentUsage.workspaceId, projectId), inArray(agentUsage.accountId, accountIds), gte(agentUsage.at, monthStart(at))))
		.groupBy(agentUsage.accountId);
	return new Map(rows.map((r) => [r.accountId!, cents(r.usd)]));
}

/** At or past its cap this month. An account without a cap never is. */
export const overCap = (account: Pick<AccountRow, "monthlyCapCents">, spentCents: number): boolean => account.monthlyCapCents != null && spentCents >= account.monthlyCapCents;

/** Percent of its cap spent (may pass 100); null without a cap. */
export const capPercent = (account: Pick<AccountRow, "monthlyCapCents">, spentCents: number): number | null =>
	account.monthlyCapCents == null ? null : account.monthlyCapCents === 0 ? 100 : Math.round((spentCents / account.monthlyCapCents) * 100);

/**
 * After a turn or a cap change: an account set to pause that is over its cap is held until the month turns (an
 * `agent_usage_limit` row resetting then, so its waiting turns carry on by themselves); one that is no longer over it
 * (cap raised, removed, or set to fall back) loses that hold. A provider's own limit (another reset time) is left alone.
 */
export async function enforceCap(db: Db, accountId: string, at = new Date()): Promise<"paused" | "fallback" | null> {
	const [account] = await db.select().from(agentAccount).where(eq(agentAccount.id, accountId));
	if (!account) return null;
	const spent = (await monthSpend(db, [accountId], at)).get(accountId) ?? 0;
	const over = overCap(account, spent);
	const resetsAt = nextMonthStart(at);
	if (over && account.capAction !== "fallback") {
		await db.insert(agentUsageLimit).values({ key: accountId, userId: account.userId, provider: account.provider, resetsAt }).onConflictDoNothing();
		return "paused";
	}
	await db.delete(agentUsageLimit).where(and(eq(agentUsageLimit.key, accountId), eq(agentUsageLimit.resetsAt, resetsAt)));
	return over ? "fallback" : null;
}

/**
 * Before an account is removed: what waits for it goes back to the queue unheld, so it runs with the default (the
 * queue's `account_id` is cleared by its foreign key), and its limit and snapshot rows go with it.
 */
export async function releaseAccount(db: Db, accountId: string): Promise<number> {
	const released = await db
		.update(chatQueue)
		.set({ heldBy: null })
		.where(and(isNotNull(chatQueue.heldBy), or(eq(chatQueue.heldBy, accountId), eq(chatQueue.heldBy, `ask:${accountId}`))))
		.returning({ id: chatQueue.id });
	await db.delete(agentUsageLimit).where(eq(agentUsageLimit.key, accountId));
	await db.delete(agentLimitSnapshot).where(eq(agentLimitSnapshot.key, accountId));
	return released.length;
}
