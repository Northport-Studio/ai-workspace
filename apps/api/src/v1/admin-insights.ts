import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { AGENT_CATALOG, AdminInsightsOverview, AdminOrgsInsights, AdminPeopleInsights, AdminUsageCompare, AdminUsageInsights, AiUsageGroup, AdminInsightQuery } from "@yard/shared/contract";
import { and, count, desc, eq, gte, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { App } from "../app.ts";
import { agentUsage, emailEvent, feedback, org, orgMember, runMinuteUsage, runner, runnerDeviceChange, runnerPromotion, user, workspace } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonRes } from "../lib/openapi.ts";

import { requireInstanceAdmin } from "../middleware/auth.ts";

const tags = ["admin"];
const HOUR = 3_600_000;
const DAY = 86_400_000;
const WEEK = 7 * DAY;

const overview = createRoute({ method: "get", path: "/admin/insights/overview", tags, summary: "Activity, cost and what needs a look, against the period before (instance admins)", request: { query: AdminInsightQuery }, responses: { 200: jsonRes(AdminInsightsOverview), ...errorResponses } });
const usage = createRoute({
	method: "get",
	path: "/admin/insights/usage",
	tags,
	summary: "Agent turns, tokens and cost per group and per day, against the period before (instance admins)",
	request: { query: AdminInsightQuery.extend({ groupBy: AiUsageGroup.default("model") }) },
	responses: { 200: jsonRes(AdminUsageInsights), ...errorResponses },
});
const compare = createRoute({
	method: "get",
	path: "/admin/insights/usage/compare",
	tags,
	summary: "Two models, agents, organizations or people side by side (instance admins)",
	request: { query: AdminInsightQuery.extend({ groupBy: z.enum(["org", "user", "provider", "model"]).default("model"), a: z.string().max(200), b: z.string().max(200) }) },
	responses: { 200: jsonRes(AdminUsageCompare), ...errorResponses },
});
const orgs = createRoute({ method: "get", path: "/admin/insights/orgs", tags, summary: "Every organization with its activity, growth and cost (instance admins)", request: { query: AdminInsightQuery }, responses: { 200: jsonRes(AdminOrgsInsights), ...errorResponses } });
const people = createRoute({ method: "get", path: "/admin/insights/people", tags, summary: "Sign-ups, activation and who comes back (instance admins)", request: { query: AdminInsightQuery }, responses: { 200: jsonRes(AdminPeopleInsights), ...errorResponses } });

export interface InsightWindow {
	from: Date;
	to: Date;
	previousFrom: Date;
	previousTo: Date;
	bucketMs: number;
	buckets: Date[];
}

/**
 * The period that ends now and the one it is read against. Days are UTC calendar days with today included; one day
 * is the last 24 hours by the hour. The comparison is cut to the length of the period so far.
 */
export function insightWindow(days: number, compare: "previous" | "year", now = new Date()): InsightWindow {
	const hourly = days === 1;
	const start = new Date(now);
	if (hourly) start.setUTCMinutes(0, 0, 0);
	else start.setUTCHours(0, 0, 0, 0);
	const bucketMs = hourly ? HOUR : DAY;
	const n = hourly ? 24 : days;
	const from = new Date(start.getTime() - (n - 1) * bucketMs);
	const shift = compare === "year" ? 365 * DAY : n * bucketMs;
	const previousFrom = new Date(from.getTime() - shift);
	return { from, to: now, previousFrom, previousTo: new Date(previousFrom.getTime() + (now.getTime() - from.getTime())), bucketMs, buckets: Array.from({ length: n }, (_, i) => new Date(from.getTime() + i * bucketMs)) };
}

const rangeDto = (w: InsightWindow) => ({
	from: w.from.toISOString(),
	to: w.to.toISOString(),
	previousFrom: w.previousFrom.toISOString(),
	previousTo: w.previousTo.toISOString(),
	bucket: w.bucketMs === HOUR ? ("hour" as const) : ("day" as const),
	buckets: w.buckets.map((b) => b.toISOString()),
});

/** A time we computed, inlined so the same expression in SELECT and GROUP BY stays the same text. */
const at = (d: Date) => sql.raw(`'${d.toISOString()}'::timestamptz`);
const num = (v: unknown) => Number(v ?? 0);

/** Splits rows of a timestamp column into the period (1) and the comparison (0), and into buckets of each. */
function splitter(w: InsightWindow, col: PgColumn) {
	const inPeriod = sql<number>`case when ${col} >= ${at(w.from)} then 1 else 0 end`;
	const bucket = sql<number>`floor(extract(epoch from (${col} - case when ${col} >= ${at(w.from)} then ${at(w.from)} else ${at(w.previousFrom)} end)) * 1000 / ${sql.raw(String(w.bucketMs))})::int`;
	const where = or(and(gte(col, w.from), lt(col, w.to)), and(gte(col, w.previousFrom), lt(col, w.previousTo)))!;
	return { inPeriod, bucket, where };
}

/** Rows of `(period, bucket, …values)` laid out as a series per value. */
function seriesOf<K extends string>(w: InsightWindow, rows: ({ cur: number; bucket: number } & Record<K, unknown>)[], keys: K[]) {
	const out = Object.fromEntries(keys.map((k) => [k, { current: w.buckets.map(() => 0), previous: w.buckets.map(() => 0) }])) as Record<K, { current: number[]; previous: number[] }>;
	for (const r of rows) {
		const i = num(r.bucket);
		if (i < 0 || i >= w.buckets.length) continue;
		for (const k of keys) out[k][num(r.cur) ? "current" : "previous"][i] = num(r[k]);
	}
	return out;
}

const pairOf = (rows: { cur: number; n: unknown }[]) => ({ current: num(rows.find((r) => num(r.cur) === 1)?.n), previous: num(rows.find((r) => num(r.cur) === 0)?.n) });

const totalsFields = {
	turns: count(),
	inputTokens: sql<number>`coalesce(sum(${agentUsage.inputTokens}), 0)`,
	outputTokens: sql<number>`coalesce(sum(${agentUsage.outputTokens}), 0)`,
	cacheReadTokens: sql<number>`coalesce(sum(${agentUsage.cacheReadTokens}), 0)`,
	cacheWriteTokens: sql<number>`coalesce(sum(${agentUsage.cacheWriteTokens}), 0)`,
	costUsd: sql<number>`coalesce(sum(${agentUsage.costUsd}), 0)`,
	errors: sql<number>`count(*) filter (where ${agentUsage.ok} = 'error')`,
};
type Totals = { turns: number; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number; errors: number };
const ZERO: Totals = { turns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, errors: 0 };
const totalsOf = (r: Partial<Record<keyof Totals, unknown>> | undefined): Totals =>
	r ? { turns: num(r.turns), inputTokens: num(r.inputTokens), outputTokens: num(r.outputTokens), cacheReadTokens: num(r.cacheReadTokens), cacheWriteTokens: num(r.cacheWriteTokens), costUsd: num(r.costUsd), errors: num(r.errors) } : { ...ZERO };

const agentName = (provider: string) => AGENT_CATALOG.find((a) => a.provider === provider)?.name ?? provider;

/** Weeks start on Monday, UTC. */
function weekStart(d: Date): Date {
	const s = new Date(d);
	s.setUTCHours(0, 0, 0, 0);
	s.setUTCDate(s.getUTCDate() - ((s.getUTCDay() + 6) % 7));
	return s;
}
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Admin → Overview, AI usage, Organizations and People: numbers over a period
 * against the period before. Counts and sums only, never workspace content.
 */
export function registerAdminInsightRoutes(v1: App, deps: AppDeps): void {
	const { db, links } = deps;

	const keyColumn = (groupBy: z.infer<typeof AiUsageGroup>): SQL | PgColumn =>
		groupBy === "org" ? agentUsage.orgId : groupBy === "user" ? agentUsage.userId : groupBy === "provider" ? agentUsage.provider : groupBy === "model" ? agentUsage.model : sql`to_char(${agentUsage.at}, 'YYYY-MM-DD')`;

	async function labelsFor(groupBy: z.infer<typeof AiUsageGroup>, keys: string[]): Promise<Map<string, string>> {
		const labels = new Map<string, string>();
		const ids = keys.filter(Boolean);
		if (groupBy === "org" && ids.length) for (const o of await db.select({ id: org.id, name: org.name }).from(org).where(inArray(org.id, ids))) labels.set(o.id, o.name);
		if (groupBy === "user" && ids.length) for (const u of await db.select({ id: user.id, email: user.email }).from(user).where(inArray(user.id, ids))) labels.set(u.id, u.email);
		if (groupBy === "provider") for (const k of ids) labels.set(k, agentName(k));
		return labels;
	}
	const labelOf = (groupBy: string, labels: Map<string, string>, key: string) => (key ? (labels.get(key) ?? key) : groupBy === "model" ? "(not recorded)" : "(unknown)");

	v1.openapi(overview, async (c) => {
		requireInstanceAdmin(c);
		const { days, compare: against } = c.req.valid("query");
		const w = insightWindow(days, against);
		const u = splitter(w, agentUsage.at);
		const perBucket = await db
			.select({ cur: u.inPeriod, bucket: u.bucket, turns: count(), people: sql<number>`count(distinct ${agentUsage.userId})`, costUsd: sql<number>`coalesce(sum(${agentUsage.costUsd}), 0)`, failedTurns: sql<number>`count(*) filter (where ${agentUsage.ok} = 'error')` })
			.from(agentUsage)
			.where(u.where)
			.groupBy(sql`1, 2`);
		const series = seriesOf(w, perBucket, ["turns", "people", "costUsd", "failedTurns"]);
		const sum = (s: number[]) => s.reduce((a, b) => a + b, 0);
		const both = (k: keyof typeof series) => ({ current: sum(series[k].current), previous: sum(series[k].previous) });
		const active = await db.select({ cur: u.inPeriod, n: sql<number>`count(distinct ${agentUsage.userId})` }).from(agentUsage).where(u.where).groupBy(sql`1`);
		const o = splitter(w, org.createdAt);
		const newOrgs = await db.select({ cur: o.inPeriod, n: count() }).from(org).where(o.where).groupBy(sql`1`);

		const byOrg = await db.select({ orgId: agentUsage.orgId, cur: u.inPeriod, n: count() }).from(agentUsage).where(u.where).groupBy(sql`1, 2`);
		const moves = new Map<string, { turns: number; previousTurns: number }>();
		for (const r of byOrg) {
			const m = moves.get(r.orgId) ?? { turns: 0, previousTurns: 0 };
			m[num(r.cur) ? "turns" : "previousTurns"] = num(r.n);
			moves.set(r.orgId, m);
		}
		const biggest = [...moves].sort((a, b) => Math.abs(b[1].turns - b[1].previousTurns) - Math.abs(a[1].turns - a[1].previousTurns)).slice(0, 5);
		const names = biggest.length ? new Map((await db.select({ id: org.id, name: org.name }).from(org).where(inArray(org.id, biggest.map(([id]) => id)))).map((r) => [r.id, r.name])) : new Map<string, string>();

		const allRunners = await db.select({ id: runner.id, name: runner.name, lastSeenAt: runner.lastSeenAt }).from(runner);
		const offline = allRunners.filter((r) => !links.isOnline(r.id)).sort((a, b) => (b.lastSeenAt?.getTime() ?? 0) - (a.lastSeenAt?.getTime() ?? 0));
		const day = new Date(Date.now() - DAY);
		const [waiting] = await db
			.select({ n: count(), oldest: sql<string | null>`min(${user.createdAt})` })
			.from(user)
			.where(and(isNull(user.approvedAt), eq(user.isAdmin, false), eq(user.isOwner, false), isNull(user.disabledAt)));
		const [openFeedback] = await db
			.select({ n: count(), lastDay: sql<number>`count(*) filter (where ${feedback.createdAt} > ${at(day)})` })
			.from(feedback)
			.where(and(eq(feedback.status, "new"), isNull(feedback.archivedAt)));
		const failed = await db
			.select({ error: emailEvent.error, n: count() })
			.from(emailEvent)
			.where(and(eq(emailEvent.status, "failed"), gte(emailEvent.at, day)))
			.groupBy(emailEvent.error)
			.orderBy(desc(count()));
		const [pendingDevices] = await db.select({ n: count() }).from(runnerDeviceChange).where(isNull(runnerDeviceChange.decision));
		const [pendingPromotions] = await db.select({ n: count() }).from(runnerPromotion).where(isNull(runnerPromotion.decision));

		return c.json(
			{
				range: rangeDto(w),
				activePeople: pairOf(active),
				people: num((await db.select({ n: count() }).from(user))[0]?.n),
				turns: both("turns"),
				costUsd: both("costUsd"),
				failedTurns: both("failedTurns"),
				newOrgs: pairOf(newOrgs),
				orgs: num((await db.select({ n: count() }).from(org))[0]?.n),
				series,
				changes: biggest.map(([id, m]) => ({ id, name: names.get(id) ?? id, ...m })).sort((a, b) => b.turns - a.turns),
				needs: {
					runners: { offline: offline.map((r) => ({ id: r.id, name: r.name, lastSeenAt: r.lastSeenAt?.toISOString() ?? null })), total: allRunners.length, pendingDevices: num(pendingDevices?.n), pendingPromotions: num(pendingPromotions?.n) },
					waiting: { count: num(waiting?.n), oldestAt: waiting?.oldest ? new Date(waiting.oldest).toISOString() : null },
					feedback: { open: num(openFeedback?.n), lastDay: num(openFeedback?.lastDay) },
					failedEmails: { lastDay: failed.reduce((a, r) => a + num(r.n), 0), error: failed.find((r) => r.error)?.error?.slice(0, 200) ?? null },
				},
			},
			200,
		);
	});

	v1.openapi(usage, async (c) => {
		requireInstanceAdmin(c);
		const { days, compare: against, groupBy } = c.req.valid("query");
		const w = insightWindow(days, against);
		const u = splitter(w, agentUsage.at);
		const key = keyColumn(groupBy);
		// A day of the comparison stands next to the day it lines up with: `days` (or a year) later.
		const shiftKey = (k: string) => (groupBy === "day" && k ? isoDay(new Date(new Date(`${k}T00:00:00Z`).getTime() + (w.from.getTime() - w.previousFrom.getTime()))) : k);

		const grouped = await db
			.select({ key: sql<string | null>`${key}`, cur: u.inPeriod, ...totalsFields, uncosted: sql<number>`count(*) filter (where ${agentUsage.costUsd} is null)` })
			.from(agentUsage)
			.where(u.where)
			.groupBy(sql`1, 2`);
		const rows = new Map<string, { current: Totals; previous: Totals; uncostedTurns: number }>();
		for (const r of grouped) {
			const k = num(r.cur) ? (r.key ?? "") : shiftKey(r.key ?? "");
			const row = rows.get(k) ?? { current: { ...ZERO }, previous: { ...ZERO }, uncostedTurns: 0 };
			if (num(r.cur)) {
				row.current = totalsOf(r);
				row.uncostedTurns = num(r.uncosted);
			} else row.previous = totalsOf(r);
			rows.set(k, row);
		}
		const keys = [...rows.keys()];
		const labels = await labelsFor(groupBy, keys);
		const details = new Map<string, string>();
		if (groupBy === "model") {
			const byProvider = await db
				.select({ model: agentUsage.model, provider: agentUsage.provider, n: count() })
				.from(agentUsage)
				.where(and(gte(agentUsage.at, w.from), lt(agentUsage.at, w.to)))
				.groupBy(agentUsage.model, agentUsage.provider)
				.orderBy(desc(count()));
			for (const r of byProvider) if (!details.has(r.model ?? "")) details.set(r.model ?? "", agentName(r.provider));
		}
		// Rows of this period first; groups only the comparison had come after, so a group that stopped still shows.
		const list = [...rows]
			.map(([k, r]) => ({ key: k, label: labelOf(groupBy, labels, k), detail: details.get(k) ?? null, ...r }))
			.filter((r) => groupBy !== "day" || r.current.turns > 0)
			.sort((a, b) => (groupBy === "day" ? b.key.localeCompare(a.key) : b.current.costUsd - a.current.costUsd || b.current.turns - a.current.turns || b.previous.turns - a.previous.turns));

		const total = { current: { ...ZERO }, previous: { ...ZERO } };
		for (const r of grouped) {
			const t = total[num(r.cur) ? "current" : "previous"];
			for (const f of Object.keys(ZERO) as (keyof Totals)[]) t[f] += num(r[f]);
		}

		// The stacked chart: the four biggest groups of this period, the rest together.
		const top = groupBy === "day" ? [] : list.filter((r) => r.current.turns > 0).slice(0, 4);
		const topKeys = new Set(top.map((r) => r.key));
		const perBucket = await db
			.select({ key: sql<string | null>`${key}`, bucket: u.bucket, turns: count(), costUsd: totalsFields.costUsd, tokens: sql<number>`coalesce(sum(${agentUsage.inputTokens} + ${agentUsage.outputTokens}), 0)` })
			.from(agentUsage)
			.where(and(gte(agentUsage.at, w.from), lt(agentUsage.at, w.to)))
			.groupBy(sql`1, 2`);
		const stackKeys = [...top.map((r) => ({ key: r.key, label: r.label })), ...(perBucket.some((r) => !topKeys.has(r.key ?? "")) ? [{ key: "other", label: groupBy === "day" ? "All" : "Everything else" }] : [])];
		const grid = () => stackKeys.map(() => w.buckets.map(() => 0));
		const stacked = { costUsd: grid(), turns: grid(), tokens: grid() };
		for (const r of perBucket) {
			const i = num(r.bucket);
			const s = stackKeys.findIndex((k) => k.key === (topKeys.has(r.key ?? "") ? (r.key ?? "") : "other"));
			if (i < 0 || i >= w.buckets.length || s < 0) continue;
			stacked.costUsd[s]![i]! += num(r.costUsd);
			stacked.turns[s]![i]! += num(r.turns);
			stacked.tokens[s]![i]! += num(r.tokens);
		}
		const allRows = await db
			.select({
				cur: u.inPeriod,
				bucket: u.bucket,
				costUsd: totalsFields.costUsd,
				turns: count(),
				tokens: sql<number>`coalesce(sum(${agentUsage.inputTokens} + ${agentUsage.outputTokens}), 0)`,
				cacheHitRate: sql<number>`coalesce(sum(${agentUsage.cacheReadTokens})::float / nullif(sum(${agentUsage.cacheReadTokens} + ${agentUsage.inputTokens}), 0), 0)`,
			})
			.from(agentUsage)
			.where(u.where)
			.groupBy(sql`1, 2`);
		const uncosted = await db
			.select({ provider: agentUsage.provider, n: count() })
			.from(agentUsage)
			.where(and(gte(agentUsage.at, w.from), lt(agentUsage.at, w.to), isNull(agentUsage.costUsd)))
			.groupBy(agentUsage.provider)
			.orderBy(desc(count()));

		// Run minutes are metered per calendar month: this one (UTC) and the one before.
		const month = new Date().toISOString().slice(0, 7);
		const [y, m] = month.split("-").map(Number) as [number, number];
		const lastMonth = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
		const minuteRows = await db
			.select({ orgId: runMinuteUsage.orgId, name: org.name, period: runMinuteUsage.period, minutes: runMinuteUsage.minutes, boxMinutes: runMinuteUsage.boxMinutes })
			.from(runMinuteUsage)
			.innerJoin(org, eq(org.id, runMinuteUsage.orgId))
			.where(inArray(runMinuteUsage.period, [month, lastMonth]));
		const runMinutes = { period: month, minutes: 0, boxMinutes: 0, previous: { period: lastMonth, minutes: 0, boxMinutes: 0 }, orgs: [] as { id: string; name: string; minutes: number; boxMinutes: number; previousMinutes: number }[] };
		const byOrg = new Map<string, (typeof runMinutes.orgs)[number]>();
		for (const r of minuteRows) {
			const o = byOrg.get(r.orgId) ?? { id: r.orgId, name: r.name, minutes: 0, boxMinutes: 0, previousMinutes: 0 };
			if (r.period === month) {
				runMinutes.minutes += r.minutes;
				runMinutes.boxMinutes += r.boxMinutes;
				o.minutes += r.minutes;
				o.boxMinutes += r.boxMinutes;
			} else {
				runMinutes.previous.minutes += r.minutes;
				runMinutes.previous.boxMinutes += r.boxMinutes;
				o.previousMinutes += r.minutes;
			}
			byOrg.set(r.orgId, o);
		}
		runMinutes.orgs = [...byOrg.values()].sort((a, b) => b.minutes - a.minutes || b.previousMinutes - a.previousMinutes || a.name.localeCompare(b.name)).slice(0, 10);

		return c.json(
			{
				range: rangeDto(w),
				total,
				rows: list.map((r) => ({ key: r.key, label: r.label, detail: r.detail, current: r.current, previous: r.previous, uncostedTurns: r.uncostedTurns })),
				series: { keys: stackKeys, ...stacked, all: seriesOf(w, allRows, ["costUsd", "turns", "tokens", "cacheHitRate"]) },
				uncosted: uncosted.map((r) => ({ provider: r.provider, label: agentName(r.provider), turns: num(r.n) })),
				runMinutes,
			},
			200,
		);
	});

	v1.openapi(compare, async (c) => {
		requireInstanceAdmin(c);
		const { days, compare: against, groupBy, a, b } = c.req.valid("query");
		if (a === b) throw new RequestError(400, "same_key", "Pick two different ones to compare.");
		const w = insightWindow(days, against);
		const u = splitter(w, agentUsage.at);
		const col = keyColumn(groupBy) as PgColumn;
		const labels = await labelsFor(groupBy, [a, b]);
		// What one side reaches: the organizations using it, or the people in an organization.
		const reachCol = groupBy === "org" ? agentUsage.userId : agentUsage.orgId;
		const side = async (k: string) => {
			const match = k ? eq(col, k) : isNull(col);
			const totals = await db
				.select({ cur: u.inPeriod, ...totalsFields })
				.from(agentUsage)
				.where(and(u.where, match))
				.groupBy(sql`1`);
			const perBucket = await db
				.select({ cur: u.inPeriod, bucket: u.bucket, turns: count() })
				.from(agentUsage)
				.where(and(u.where, match))
				.groupBy(sql`1, 2`);
			const reach = await db
				.select({ id: reachCol, n: count() })
				.from(agentUsage)
				.where(and(gte(agentUsage.at, w.from), lt(agentUsage.at, w.to), match))
				.groupBy(reachCol)
				.orderBy(desc(count()));
			const current = totalsOf(totals.find((r) => num(r.cur) === 1));
			const top3 = reach.slice(0, 3).reduce((s, r) => s + num(r.n), 0);
			return {
				key: k,
				label: labelOf(groupBy, labels, k),
				current,
				previous: totalsOf(totals.find((r) => num(r.cur) === 0)),
				reach: reach.filter((r) => r.id).length,
				topShare: current.turns ? top3 / current.turns : 0,
				turns: seriesOf(w, perBucket, ["turns"]).turns,
			};
		};
		return c.json({ range: rangeDto(w), a: await side(a), b: await side(b) }, 200);
	});

	v1.openapi(orgs, async (c) => {
		requireInstanceAdmin(c);
		const { days, compare: against } = c.req.valid("query");
		const w = insightWindow(days, against);
		const u = splitter(w, agentUsage.at);
		const rows = await db.select().from(org).orderBy(desc(org.createdAt)).limit(500);
		const countBy = async (col: PgColumn, table: typeof orgMember | typeof workspace | typeof runner) => new Map((await db.select({ id: col, n: count() }).from(table).groupBy(col)).map((r) => [r.id as string, num(r.n)]));
		const members = await countBy(orgMember.orgId, orgMember);
		const workspaces = await countBy(workspace.orgId, workspace);
		const runners = await countBy(runner.orgId, runner);
		const turns = await db
			.select({ orgId: agentUsage.orgId, cur: u.inPeriod, n: count(), costUsd: totalsFields.costUsd, people: sql<number>`count(distinct ${agentUsage.userId})` })
			.from(agentUsage)
			.where(u.where)
			.groupBy(sql`1, 2`);
		const today = new Date();
		today.setUTCHours(0, 0, 0, 0);
		const since14 = new Date(today.getTime() - 13 * DAY);
		const daily = await db
			.select({ orgId: agentUsage.orgId, i: sql<number>`floor(extract(epoch from (${agentUsage.at} - ${at(since14)})) / 86400)::int`, n: count() })
			.from(agentUsage)
			.where(gte(agentUsage.at, since14))
			.groupBy(sql`1, 2`);
		const last = await db.select({ orgId: agentUsage.orgId, at: sql<string>`max(${agentUsage.at})` }).from(agentUsage).groupBy(agentUsage.orgId);
		const lastAt = new Map(last.map((r) => [r.orgId, new Date(r.at).toISOString()]));

		const isNew = (d: Date) => d >= w.from && d < w.to;
		const wasNew = (d: Date) => d >= w.previousFrom && d < w.previousTo;
		const result = rows.map((o) => {
			const mine = turns.filter((r) => r.orgId === o.id);
			const cur = mine.find((r) => num(r.cur) === 1);
			const days14 = Array.from({ length: 14 }, () => 0);
			for (const r of daily) if (r.orgId === o.id && num(r.i) >= 0 && num(r.i) < 14) days14[num(r.i)] = num(r.n);
			return {
				id: o.id,
				name: o.name,
				slug: o.slug,
				members: members.get(o.id) ?? 0,
				workspaces: workspaces.get(o.id) ?? 0,
				runners: runners.get(o.id) ?? 0,
				createdAt: o.createdAt.toISOString(),
				activePeople: num(cur?.people),
				turns: num(cur?.n),
				previousTurns: num(mine.find((r) => num(r.cur) === 0)?.n),
				costUsd: num(cur?.costUsd),
				daily: days14,
				lastActiveAt: lastAt.get(o.id) ?? null,
			};
		});

		return c.json(
			{
				range: rangeDto(w),
				orgs: result,
				newOrgs: { current: rows.filter((o) => isNew(o.createdAt)).length, previous: rows.filter((o) => wasNew(o.createdAt)).length },
				activeOrgs: { current: result.filter((o) => o.turns > 0).length, previous: result.filter((o) => o.previousTurns > 0).length },
			},
			200,
		);
	});

	v1.openapi(people, async (c) => {
		requireInstanceAdmin(c);
		const { days, compare: against } = c.req.valid("query");
		const w = insightWindow(days, against);
		const s = splitter(w, user.createdAt);
		const joined = await db.select({ cur: s.inPeriod, n: count() }).from(user).where(s.where).groupBy(sql`1`);

		const activeIn = async (to: Date) =>
			num((await db.select({ n: sql<number>`count(distinct ${agentUsage.userId})` }).from(agentUsage).where(and(gte(agentUsage.at, new Date(to.getTime() - WEEK)), lt(agentUsage.at, to))))[0]?.n);

		// Sign-up to the second week, for the people who joined in each period. Inside a subquery a bare column would
		// bind to the subquery's own table (every table here has an `id`), so the outer person is named in full.
		const who = sql.raw(`"user"."id"`);
		const joinedAt = sql.raw(`"user"."created_at"`);
		const turnBetween = (fromDays: number, toDays: number) =>
			sql`exists (select 1 from agent_usage u where u.user_id = ${who} and u.created_at >= ${joinedAt} + interval '${sql.raw(String(fromDays))} days' and u.created_at < ${joinedAt} + interval '${sql.raw(String(toDays))} days')`;
		const funnelRows = await db
			.select({
				cur: s.inPeriod,
				signedUp: count(),
				inWorkspace: sql<number>`count(*) filter (where exists (select 1 from project_member m where m.user_id = ${who}) or exists (select 1 from project w where w.created_by = ${who}))`,
				ranAgent: sql<number>`count(*) filter (where ${turnBetween(0, 14)})`,
				ranWeek1: sql<number>`count(*) filter (where ${turnBetween(0, 7)})`,
				cameBack: sql<number>`count(*) filter (where ${turnBetween(7, 14)})`,
			})
			.from(user)
			.where(s.where)
			.groupBy(sql`1`);
		const funnelOf = (cur: number) => {
			const r = funnelRows.find((f) => num(f.cur) === cur);
			return { signedUp: num(r?.signedUp), inWorkspace: num(r?.inWorkspace), ranAgent: num(r?.ranAgent), cameBack: num(r?.cameBack) };
		};
		const week1 = (cur: number) => {
			const r = funnelRows.find((f) => num(f.cur) === cur);
			return r && num(r.signedUp) ? num(r.ranWeek1) / num(r.signedUp) : null;
		};

		const thisWeek = weekStart(new Date());
		const weeks = Array.from({ length: 12 }, (_, i) => new Date(thisWeek.getTime() - (11 - i) * WEEK));
		const since = new Date(thisWeek.getTime() - 23 * WEEK);
		const perWeek = await db
			.select({ week: sql<string>`to_char(date_trunc('week', ${user.createdAt} at time zone 'UTC'), 'YYYY-MM-DD')`, n: count() })
			.from(user)
			.where(gte(user.createdAt, since))
			.groupBy(sql`1`);
		const signups = new Map(perWeek.map((r) => [r.week, num(r.n)]));

		const cohortStart = new Date(thisWeek.getTime() - 6 * WEEK);
		const cohortSize = await db
			.select({ week: sql<string>`to_char(date_trunc('week', ${user.createdAt} at time zone 'UTC'), 'YYYY-MM-DD')`, n: count() })
			.from(user)
			.where(gte(user.createdAt, cohortStart))
			.groupBy(sql`1`);
		const cohortActive = await db
			.select({
				week: sql<string>`to_char(date_trunc('week', ${user.createdAt} at time zone 'UTC'), 'YYYY-MM-DD')`,
				offset: sql<number>`floor(extract(epoch from (date_trunc('week', ${agentUsage.at} at time zone 'UTC') - date_trunc('week', ${user.createdAt} at time zone 'UTC'))) / 604800)::int`,
				n: sql<number>`count(distinct ${user.id})`,
			})
			.from(user)
			.innerJoin(agentUsage, eq(agentUsage.userId, user.id))
			.where(and(gte(user.createdAt, cohortStart), gte(agentUsage.at, cohortStart)))
			.groupBy(sql`1, 2`);
		const cohorts = Array.from({ length: 7 }, (_, i) => {
			const start = new Date(cohortStart.getTime() + i * WEEK);
			const week = isoDay(start);
			const active = Array.from({ length: 7 - i }, (_, k) => num(cohortActive.find((r) => r.week === week && num(r.offset) === k)?.n));
			return { week, people: cohortSize.find((r) => r.week === week)?.n ?? 0, active };
		});

		const [waiting] = await db
			.select({ n: count() })
			.from(user)
			.where(and(isNull(user.approvedAt), eq(user.isAdmin, false), eq(user.isOwner, false), isNull(user.disabledAt)));

		return c.json(
			{
				range: rangeDto(w),
				people: num((await db.select({ n: count() }).from(user))[0]?.n),
				newAccounts: pairOf(joined),
				weeklyActive: { current: await activeIn(w.to), previous: await activeIn(w.previousTo) },
				ranAgentWeek1: { current: week1(1), previous: week1(0) },
				waiting: num(waiting?.n),
				signupsPerWeek: {
					weeks: weeks.map(isoDay),
					current: weeks.map((d) => signups.get(isoDay(d)) ?? 0),
					previous: weeks.map((d) => signups.get(isoDay(new Date(d.getTime() - 12 * WEEK))) ?? 0),
				},
				funnel: { current: funnelOf(1), previous: funnelOf(0) },
				cohorts: cohorts.map((c) => ({ ...c, people: num(c.people) })),
			},
			200,
		);
	});
}
