/**
 * Report broken (plan 04): from a failed run, an entity a mod made, or a webhook, Yard first reads what it can on its
 * own (`diagnoseRun`): which step failed and why, which key the call used, whether the service is rate limiting,
 * whether a webhook is being refused. It names the cause and the fixes, and gathers what the agent is given if the
 * person asks it to look further. A secret's value is never in it; only whether each is set.
 */
import { randomUUID } from "node:crypto";
import { RequestError } from "@yard/shared";
import type { ModReportDto } from "@yard/shared/contract";
import { diagnoseRun } from "@yard/shared/mod";
import { and, desc, eq } from "drizzle-orm";
import { entity } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { componentsOf, entityRow } from "../entities/store.ts";
import { getKv, type ModEntry, type ModPlace } from "./catalog.ts";
import { RATE_LIMIT_KEY, secretStatus } from "./outside.ts";
import { webhookEvents, webhooksOf } from "./webhooks.ts";

type RunLogValue = { steps: { type: string; id: string | null; ms: number; ok: boolean; note: string | null }[]; error: string | null; trigger: string | null };

async function runLogOf(db: AppDeps["db"], workspaceId: string, runId: string): Promise<{ id: string; title: string; log: RunLogValue } | null> {
	const row = await entityRow(db, runId);
	if (!row || row.workspaceId !== workspaceId || row.kind !== "mod.run") return null;
	const comps = (await componentsOf(db, [row.id])).get(row.id) ?? [];
	const log = comps.find((c) => c.type === "RunLog")?.data as RunLogValue | undefined;
	const title = (comps.find((c) => c.type === "Title")?.data as { text?: string } | undefined)?.text ?? row.id;
	return log ? { id: row.id, title, log } : null;
}

/** The mod's latest failed run here, when none was named. */
async function latestFailed(db: AppDeps["db"], workspaceId: string, modId: string): Promise<string | null> {
	const rows = await db
		.select({ id: entity.id })
		.from(entity)
		.where(and(eq(entity.workspaceId, workspaceId), eq(entity.kind, "mod.run")))
		.orderBy(desc(entity.createdAt))
		.limit(50);
	const comps = await componentsOf(
		db,
		rows.map((r) => r.id),
	);
	for (const row of rows) {
		const list = comps.get(row.id) ?? [];
		const tags = (list.find((c) => c.type === "Tags")?.data as { tags?: string[] } | undefined)?.tags ?? [];
		const state = (list.find((c) => c.type === "Status")?.data as { state?: string } | undefined)?.state;
		if (tags[0] === modId && state === "failed") return row.id;
	}
	return null;
}

export async function reportBroken(
	deps: Pick<AppDeps, "db" | "sealed" | "secrets">,
	place: ModPlace,
	entry: ModEntry,
	input: { run?: string; entity?: string; webhook?: string; note?: string },
): Promise<ModReportDto> {
	const runId = input.run ?? (input.webhook ? null : await latestFailed(deps.db, place.workspaceId, entry.id));
	const run = runId ? await runLogOf(deps.db, place.workspaceId, runId) : null;
	if (input.run && !run) throw new RequestError(404, "run_not_found", "No such run of this mod here");
	const secrets = await secretStatus(deps, place, entry);
	const hooks = await webhooksOf(deps.db, place.orgId, entry.id);
	const shownHooks = input.webhook ? hooks.filter((h) => h.id === input.webhook) : hooks;
	const waiting = await getKv(deps.db, { orgId: place.orgId, modId: entry.id, scope: "org", userId: place.userId }, RATE_LIMIT_KEY);
	const rateLimitedUntil = typeof waiting?.value === "string" ? waiting.value : null;
	const diagnosis = diagnoseRun({
		modId: entry.id,
		run: run ? { error: run.log.error, steps: run.log.steps } : null,
		secrets,
		setup: entry.checked.setup,
		webhooks: shownHooks.map((h) => ({ id: h.id, system: h.system, failCount: h.failCount, lastError: h.lastError })),
		rateLimitedUntil,
	});

	const parts: string[] = [`# Report: ${entry.id} ${entry.checked.manifest?.version ?? ""}`.trim(), "", `Yard's first read: **${diagnosis.title}**. ${diagnosis.detail}`];
	if (input.note) parts.push("", `What the person saw: ${input.note}`);
	if (input.entity) parts.push("", `About: [[${input.entity}]]`);
	if (run) {
		parts.push("", `## Run ${run.id}: ${run.title}${run.log.trigger ? ` (on ${run.log.trigger})` : ""}`, "", "| # | Step | | Time | Note |", "| --- | --- | --- | --- | --- |");
		run.log.steps.forEach((s, i) => parts.push(`| ${i + 1} | ${s.type}${s.id ? ` (${s.id})` : ""} | ${s.ok ? "ok" : "failed"} | ${s.ms} ms | ${(s.note ?? "").replace(/\|/g, "\\|").slice(0, 300)} |`));
		if (run.log.error) parts.push("", `Failed: ${run.log.error}`);
	}
	parts.push("", "## Secrets (set or not; never their values)", ...secrets.map((s) => `- ${s.name} (${s.scope}): ${s.ready ? "set" : "not set"}${s.setupStep ? `, setup step ${s.setupStep}` : ""}`));
	if (!secrets.length) parts.push("- none listed");
	for (const hook of shownHooks) {
		parts.push("", `## Webhook ${hook.id} → ${hook.system}`, `Verify: ${hook.verify}; refused ${hook.failCount} time(s) since the last good call${hook.lastError ? `; last: ${hook.lastError}` : ""}.`);
		for (const ev of (await webhookEvents(deps.db, hook.id, 5)).filter((e) => e.status !== "done")) parts.push(`- ${ev.at} ${ev.status} after ${ev.attempts} attempt(s): ${ev.error ?? ""}`);
	}
	if (rateLimitedUntil) parts.push("", `Rate limited until ${rateLimitedUntil}.`);
	parts.push("", "## Files", ...Object.keys(entry.files).sort().map((p) => `- ${p}`));
	const context = parts.join("\n");
	const prompt = `${entry.checked.manifest?.name ?? entry.id} is broken. Yard's first read: ${diagnosis.title}. Look at the report below, find the cause, and draft a fix to the mod if the fix is in its files (a draft, for an admin to approve). If the fix is a key or a setting, say which and where.\n\n${context}`;
	return { reportId: randomUUID(), diagnosis, context, prompt };
}
