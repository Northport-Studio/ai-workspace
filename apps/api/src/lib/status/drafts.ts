import { newId, RequestError } from "@yard/shared";
import type { AcceptIncidentDraftBody, DraftField, IncidentDraft, IncidentDraftContent, IncidentDraftDetail, IncidentDraftKind } from "@yard/shared/contract";
import { INCIDENT_STATUS } from "@yard/shared/status";
import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import {
	automation,
	cronExecution,
	cronMonitor,
	cronPing,
	flow,
	flowRun,
	flowStepResult,
	incident,
	incidentDraft,
	incidentEvidence,
	incidentPostmortem,
	incidentUpdate,
	monitorAlert,
	monitorEnvironment,
	monitorEnvVar,
	statusComponent,
	workspace,
} from "../../db/schema/index.ts";
import type { EvidenceItem } from "../../db/schema/status.ts";
import type { AppDeps } from "../../deps.ts";
import { envSecretName } from "../monitors/environments.ts";
import { askOnce, firstJsonObject } from "../one-shot.ts";
import { requireLive } from "../workspace-scope.ts";
import { draftPrompt, validateDraft } from "./draft.ts";
import { evidenceHash, type EvidenceInput, normalizeEvidence } from "./evidence.ts";
import { forRunner, requireOpener, type SealedForRunner } from "../vault.ts";
import type { IncidentRow, PageRow, Status } from "./service.ts";
import { contributingMonitorKeys } from "./timeline.ts";

/**
 * "Draft brief" and "Draft postmortem" (docs/public/features/status-pages.md → AI drafts): evidence from the
 * incident's time range, secrets masked, stored; then a one-shot turn on the requester's own agent account in the
 * workspace's box; its answer goes through `validateDraft`. pending → ready / error → reviewed → applied, and nothing
 * reaches the postmortem until a person applies the fields they chose.
 */

type DraftRow = typeof incidentDraft.$inferSelect;

/** Before the incident started (what led to it) and after it ended (the recovery). */
const LEAD_MS = 30 * 60_000;
const TAIL_MS = 15 * 60_000;
export const DRAFT_LIMIT = { max: 20, windowMs: 60 * 60_000 };

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

export class IncidentDrafts {
	/** Drafts still being written; tests wait on them. */
	private readonly running = new Set<Promise<void>>();

	constructor(
		private readonly deps: AppDeps,
		private readonly status: Status,
	) {}

	dto(row: DraftRow): IncidentDraft {
		return {
			id: row.id,
			incidentId: row.incidentId,
			evidenceId: row.evidenceId,
			kind: row.kind,
			status: row.status,
			draft: (row.draft as IncidentDraftContent | null) ?? null,
			dropped: row.dropped,
			error: row.error,
			agent: row.agent,
			model: row.model,
			requestedBy: row.requestedBy,
			reviewedBy: row.reviewedBy,
			reviewedAt: iso(row.reviewedAt),
			createdAt: row.createdAt.toISOString(),
		};
	}

	async detail(row: DraftRow): Promise<IncidentDraftDetail> {
		const [ev] = await this.deps.db.select().from(incidentEvidence).where(eq(incidentEvidence.id, row.evidenceId));
		return { ...this.dto(row), evidence: ev?.items ?? [] };
	}

	async list(incidentId: string): Promise<IncidentDraft[]> {
		const rows = await this.deps.db.select().from(incidentDraft).where(eq(incidentDraft.incidentId, incidentId)).orderBy(desc(incidentDraft.createdAt)).limit(50);
		return rows.map((r) => this.dto(r));
	}

	async get(id: string): Promise<DraftRow | null> {
		const [row] = await this.deps.db.select().from(incidentDraft).where(eq(incidentDraft.id, id));
		return row ?? null;
	}

	/**
	 * The workspace's sealed monitor secrets, for a runner to mask (`vault.redact`): envelopes the API cannot open
	 * (decision 22). Nothing here opens a secret: one stored before the vault was masked by the runner in the step
	 * results already (`secretNames`), and is sealed by the migration.
	 */
	async workspaceSecrets(orgId: string, workspaceId: string): Promise<SealedForRunner[]> {
		const vars = await this.deps.db
			.select({ id: monitorEnvVar.id })
			.from(monitorEnvVar)
			.innerJoin(monitorEnvironment, eq(monitorEnvironment.id, monitorEnvVar.environmentId))
			.where(and(eq(monitorEnvironment.workspaceId, workspaceId), eq(monitorEnvVar.secret, true)));
		const out: SealedForRunner[] = [];
		for (const v of vars) {
			const row = await this.deps.sealed.get("org", orgId, envSecretName(v.id));
			if (row) out.push(forRunner(row));
		}
		return out;
	}

	/**
	 * Evidence with every known secret masked. Results came masked from the runner already; on top, the patterns mask
	 * what looks like a credential, and a runner holding the org vault masks the sealed values wherever they still
	 * appear (`vault.redact`), so nothing a step leaked lands in the database. The API never sees those values.
	 */
	async redacted(events: EvidenceInput[], ctx: { orgId: string; workspaceId: string; runnerId: string }): Promise<{ items: EvidenceItem[]; contentHash: string }> {
		const sealed = await this.workspaceSecrets(ctx.orgId, ctx.workspaceId);
		const normalized = normalizeEvidence(events);
		if (!sealed.length) return normalized;
		await requireOpener(this.deps, ctx.orgId, ctx.runnerId);
		const { evidence } = await this.deps.links.call(ctx.runnerId, "vault.redact", { values: sealed, evidence: normalized.items });
		const items = evidence as EvidenceItem[];
		return { items, contentHash: evidenceHash(items) };
	}

	/** Runs, failed steps (status, code, error, assertions; never response bodies), pings, executions, alerts and updates. */
	async collect(row: IncidentRow, now = new Date()): Promise<EvidenceInput[]> {
		const { db } = this.deps;
		const from = new Date(row.startedAt.getTime() - LEAD_MS);
		const to = new Date((row.resolvedAt ?? now).getTime() + TAIL_MS);
		const comps = await db.select().from(statusComponent).where(eq(statusComponent.pageId, row.pageId));
		const chosen = row.componentIds.length ? comps.filter((c) => row.componentIds.includes(c.id)) : comps;
		const keys = contributingMonitorKeys(row);
		const flowIds = [...new Set([...chosen.flatMap((c) => c.flowIds), ...keys.filter((k) => k.startsWith("flow:")).map((k) => k.slice(5))])];
		const cronIds = [...new Set([...chosen.flatMap((c) => c.cronIds), ...keys.filter((k) => k.startsWith("cron:")).map((k) => k.slice(5))])];
		const events: EvidenceInput[] = [
			{ sourceType: "incident", sourceId: row.id, occurredAt: row.startedAt.toISOString(), title: `Incident opened: ${row.title}`, detail: { status: row.status, impact: row.impact, autoCreated: row.autoCreated, resolvedAt: iso(row.resolvedAt) } },
		];
		for (const u of await db.select().from(incidentUpdate).where(eq(incidentUpdate.incidentId, row.id)).orderBy(asc(incidentUpdate.createdAt))) {
			events.push({ sourceType: "incident_update", sourceId: u.id, occurredAt: u.createdAt.toISOString(), title: `Update: ${INCIDENT_STATUS[u.status].label}`, detail: { body: u.body } });
		}
		// The page's own workspace only.
		const flows = flowIds.length ? await db.select({ id: flow.id, name: flow.name }).from(flow).where(and(eq(flow.workspaceId, row.workspaceId), inArray(flow.id, flowIds))) : [];
		const flowName = new Map(flows.map((f) => [f.id, f.name]));
		if (flows.length) {
			const runs = await db
				.select()
				.from(flowRun)
				.where(and(inArray(flowRun.flowId, flows.map((f) => f.id)), gte(flowRun.startedAt, from), lte(flowRun.startedAt, to)))
				.orderBy(desc(flowRun.startedAt))
				.limit(200);
			for (const r of runs) {
				events.push({ sourceType: "flow_run", sourceId: r.id, occurredAt: r.startedAt.toISOString(), title: `${flowName.get(r.flowId)} run ${r.status}`, detail: { status: r.status, durationMs: r.durationMs, responseTimeMs: r.responseTimeMs, failedStep: r.failedStep, reason: r.reason, trigger: r.triggeredBy } });
			}
			const failed = runs.filter((r) => r.status === "failed" || r.status === "timeout" || r.status === "error").slice(0, 40);
			if (failed.length) {
				const steps = await db.select().from(flowStepResult).where(inArray(flowStepResult.runId, failed.map((r) => r.id)));
				const runOf = new Map(failed.map((r) => [r.id, r]));
				for (const s of steps) {
					const res = s.result;
					if (res.status === "passed" || res.status === "skipped") continue;
					const run = runOf.get(s.runId)!;
					events.push({
						sourceType: "step_result",
						sourceId: `${s.runId}:${s.index}`,
						occurredAt: run.startedAt.toISOString(),
						title: `${flowName.get(run.flowId)} step ${res.name ?? s.index + 1} ${res.status}`,
						detail: { status: res.status, method: res.method, statusCode: res.statusCode, responseTimeMs: res.responseTimeMs, error: res.error, assertions: res.assertionResults.filter((a) => !a.passed) },
					});
				}
			}
		}
		const crons = cronIds.length ? await db.select({ id: cronMonitor.id, name: cronMonitor.name }).from(cronMonitor).where(and(eq(cronMonitor.workspaceId, row.workspaceId), inArray(cronMonitor.id, cronIds))) : [];
		const cronName = new Map(crons.map((c) => [c.id, c.name]));
		if (crons.length) {
			const ids = crons.map((c) => c.id);
			for (const p of await db.select().from(cronPing).where(and(inArray(cronPing.monitorId, ids), gte(cronPing.receivedAt, from), lte(cronPing.receivedAt, to))).orderBy(desc(cronPing.receivedAt)).limit(200)) {
				events.push({ sourceType: "cron_ping", sourceId: p.id, occurredAt: p.receivedAt.toISOString(), title: `${cronName.get(p.monitorId)} ping: ${p.kind}`, detail: { kind: p.kind, durationMs: p.durationMs } });
			}
			for (const e of await db.select().from(cronExecution).where(and(inArray(cronExecution.monitorId, ids), gte(cronExecution.createdAt, from), lte(cronExecution.createdAt, to))).orderBy(desc(cronExecution.createdAt)).limit(200)) {
				events.push({ sourceType: "cron_execution", sourceId: e.id, occurredAt: (e.startedAt ?? e.createdAt).toISOString(), title: `${cronName.get(e.monitorId)} execution ${e.status}`, detail: { status: e.status, durationMs: e.durationMs, slow: e.slow, finishedAt: iso(e.finishedAt) } });
			}
		}
		const monitorIds = [...flows.map((f) => f.id), ...crons.map((c) => c.id)];
		if (monitorIds.length) {
			for (const a of await db.select().from(monitorAlert).where(and(eq(monitorAlert.workspaceId, row.workspaceId), inArray(monitorAlert.monitorId, monitorIds), gte(monitorAlert.createdAt, from), lte(monitorAlert.createdAt, to))).limit(200)) {
				events.push({ sourceType: "alert", sourceId: a.id, occurredAt: a.createdAt.toISOString(), title: `Alert: ${a.monitorName} ${a.event}`, detail: { event: a.event, message: a.message } });
			}
		}
		if (row.resolvedAt) events.push({ sourceType: "recovery", sourceId: row.id, occurredAt: row.resolvedAt.toISOString(), title: "Incident resolved", detail: {} });
		return events;
	}

	/**
	 * The health blocks' states now, for an `update` draft: each affected component's state, and what each of its
	 * automations' `health` block said on its last run (the page's own project only).
	 */
	async health(row: IncidentRow, page: PageRow, now = new Date()): Promise<EvidenceInput[]> {
		const { db } = this.deps;
		const comps = await db.select().from(statusComponent).where(eq(statusComponent.pageId, row.pageId));
		const chosen = row.componentIds.length ? comps.filter((c) => row.componentIds.includes(c.id)) : comps;
		const states = await this.status.componentStates(page, chosen, now);
		const ids = [...new Set(chosen.flatMap((c) => c.automationIds))];
		const autos = ids.length
			? await db.select({ id: automation.objectId, slug: automation.slug, lastHealth: automation.lastHealth, lastRunAt: automation.lastRunAt, enabled: automation.enabled }).from(automation).where(and(eq(automation.projectId, page.workspaceId), inArray(automation.objectId, ids)))
			: [];
		const auto = new Map(autos.map((a) => [a.id, a]));
		return chosen.map((c) => ({
			sourceType: "health",
			sourceId: c.id,
			occurredAt: now.toISOString(),
			title: `${c.name} is ${states.get(c.id) ?? "unknown"} now`,
			detail: {
				state: states.get(c.id) ?? "unknown",
				healthBlocks: c.automationIds.flatMap((id) => {
					const a = auto.get(id);
					return a ? [{ automation: a.slug, health: a.lastHealth ?? "unknown", lastRunAt: iso(a.lastRunAt), enabled: a.enabled }] : [];
				}),
			},
		}));
	}

	/**
	 * Collects and stores the evidence, then answers with the pending draft while the agent writes it. Refused up
	 * front when the workspace's runner is offline.
	 */
	async request(row: IncidentRow, page: PageRow, kind: IncidentDraftKind, userId: string): Promise<DraftRow> {
		const { db, limiter } = this.deps;
		const [ws] = await db.select().from(workspace).where(eq(workspace.id, row.workspaceId));
		if (!ws) throw new RequestError(404, "incident_not_found");
		const runnerId = requireLive({ workspace: ws }, (id) => this.deps.links.isOnline(id));
		await limiter.hit(`incident-draft:${userId}`, DRAFT_LIMIT);
		const events = await this.collect(row);
		if (kind === "update") events.push(...(await this.health(row, page)));
		const { items, contentHash } = await this.redacted(events, { orgId: page.orgId, workspaceId: row.workspaceId, runnerId });
		const [ev] = await db.insert(incidentEvidence).values({ id: newId("iev"), incidentId: row.id, contentHash, items }).returning();
		const [draft] = await db.insert(incidentDraft).values({ id: newId("idrf"), incidentId: row.id, evidenceId: ev!.id, kind, status: "pending", requestedBy: userId }).returning();
		const job = this.write(draft!, row, items, { runnerId, workspaceId: row.workspaceId, userId }).finally(() => this.running.delete(job));
		this.running.add(job);
		return draft!;
	}

	private async write(draft: DraftRow, row: IncidentRow, evidence: EvidenceItem[], ctx: { runnerId: string; workspaceId: string; userId: string }): Promise<void> {
		const { db } = this.deps;
		// A draft discarded while it was being written stays discarded.
		const stillPending = and(eq(incidentDraft.id, draft.id), eq(incidentDraft.status, "pending"));
		try {
			const prompt = draftPrompt(draft.kind, { title: row.title, status: row.status, impact: row.impact, startedAt: row.startedAt.toISOString(), resolvedAt: iso(row.resolvedAt) }, evidence);
			const answer = await askOnce(this.deps, { ...ctx, prompt, timeoutMs: 120_000 });
			const parsed = firstJsonObject(answer.text);
			if (!parsed) {
				await db.update(incidentDraft).set({ status: "error", error: "The agent's answer was not a JSON object.", agent: answer.provider, model: answer.model }).where(stillPending);
				return;
			}
			const { draft: content, dropped } = validateDraft(parsed, evidence);
			await db.update(incidentDraft).set({ status: "ready", draft: content, dropped, agent: answer.provider, model: answer.model }).where(stillPending);
		} catch (err) {
			await db
				.update(incidentDraft)
				.set({ status: "error", error: (err instanceof Error ? err.message : String(err)).slice(0, 500) })
				.where(stillPending)
				.catch(() => {});
		}
	}

	/** Waits for drafts being written (tests). */
	async settle(): Promise<void> {
		while (this.running.size) await Promise.allSettled([...this.running]);
	}

	async review(row: DraftRow, userId: string): Promise<DraftRow> {
		if (row.status !== "ready") throw new RequestError(409, "draft_not_ready", row.status === "pending" ? "The draft is still being written." : "Only a ready draft can be marked reviewed.");
		const [updated] = await this.deps.db.update(incidentDraft).set({ status: "reviewed", reviewedBy: userId, reviewedAt: new Date() }).where(and(eq(incidentDraft.id, row.id), eq(incidentDraft.status, "ready"))).returning();
		if (!updated) throw new RequestError(409, "draft_not_ready");
		return updated;
	}

	/** A person applies the fields they chose to the postmortem. The postmortem's published flag is left as it was. */
	async apply(row: DraftRow, incidentRow: IncidentRow, fields: DraftField[], userId: string): Promise<DraftRow> {
		if (row.status !== "ready" && row.status !== "reviewed") throw new RequestError(409, "draft_not_ready", row.status === "applied" ? "This draft was applied already." : "Only a ready or reviewed draft can be applied.");
		const content = (row.draft ?? {}) as IncidentDraftContent;
		const values: Record<string, unknown> = {};
		for (const field of new Set(fields)) {
			const value = content[field];
			if (value === undefined || (Array.isArray(value) && !value.length)) continue;
			values[field] = value;
		}
		if (!Object.keys(values).length) throw new RequestError(400, "nothing_to_apply", "The draft has nothing for the fields you chose.");
		await this.status.putPostmortem(incidentRow, values, userId);
		const [updated] = await this.deps.db
			.update(incidentDraft)
			.set({ status: "applied", reviewedBy: row.reviewedBy ?? userId, reviewedAt: row.reviewedAt ?? new Date() })
			.where(eq(incidentDraft.id, row.id))
			.returning();
		return updated!;
	}

	/**
	 * Accept an `update` draft: posts it as the incident's next update, with the person's edits when they made any
	 * (the text and the status), and marks the draft applied.
	 */
	async accept(row: DraftRow, incidentRow: IncidentRow, page: PageRow, edits: AcceptIncidentDraftBody, userId: string) {
		if (row.kind !== "update") throw new RequestError(409, "draft_not_update", "Only an update draft can be accepted; apply a brief or postmortem instead.");
		if (row.status !== "ready" && row.status !== "reviewed") throw new RequestError(409, "draft_not_ready", row.status === "applied" ? "This draft was posted already." : row.status === "pending" ? "The draft is still being written." : "Only a ready draft can be accepted.");
		const content = (row.draft ?? {}) as IncidentDraftContent;
		const body = (edits.body ?? content.update ?? "").trim();
		if (!body) throw new RequestError(400, "nothing_to_apply", "The draft has no update text; write one before posting.");
		const update = await this.status.addUpdate(incidentRow, page, { status: edits.status ?? content.nextStatus ?? incidentRow.status, body }, userId);
		const [updated] = await this.deps.db
			.update(incidentDraft)
			.set({ status: "applied", reviewedBy: row.reviewedBy ?? userId, reviewedAt: row.reviewedAt ?? new Date() })
			.where(eq(incidentDraft.id, row.id))
			.returning();
		return { draft: updated!, update };
	}

	/** Throw a draft away: it stays listed as discarded, and nothing is posted or applied. */
	async discard(row: DraftRow, userId: string): Promise<DraftRow> {
		if (row.status === "applied") throw new RequestError(409, "draft_applied", "This draft was applied already.");
		const [updated] = await this.deps.db.update(incidentDraft).set({ status: "discarded", reviewedBy: userId, reviewedAt: new Date() }).where(eq(incidentDraft.id, row.id)).returning();
		return updated!;
	}

	/** The postmortem row, for tests that check nothing was written before apply. */
	async postmortemExists(incidentId: string): Promise<boolean> {
		const [pm] = await this.deps.db.select({ id: incidentPostmortem.id }).from(incidentPostmortem).where(eq(incidentPostmortem.incidentId, incidentId));
		return !!pm;
	}

	/** The incident a draft belongs to (routes resolve the workspace from it). */
	async incidentOf(row: DraftRow): Promise<IncidentRow | null> {
		const [r] = await this.deps.db.select().from(incident).where(eq(incident.id, row.incidentId));
		return r ?? null;
	}
}
