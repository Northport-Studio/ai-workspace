/**
 * DM27: named agents. Per org, one `agent` row per provider and model in use: the crew's (`workspace_agent`, which
 * makes it `is_crew`), the org's and its projects' default agent, and the agent accounts of its members (bound to
 * one of its projects or not). Each account whose `agent_id` is null is linked to its provider's agent with the
 * provider's default model. The org's and each project's default agent become `agent_default` rows (scope `org`,
 * `project`) unless that scope already has one.
 *
 * Idempotent: agents are found again by provider and model, a link already made is kept, a scope with a default is
 * skipped. Only `agent`, `agent_default` and `agent_account.agent_id` are written: the sealed credential rows
 * (`agent:<accountId>`) are never read or changed.
 */
import { newId } from "@yard/shared";
import { AGENT_CATALOG, modelFor } from "@yard/shared/contract";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { agent, agentAccount, agentAccountProject, agentDefault, org, orgMember, project, workspaceAgent } from "../../../db/schema/index.ts";
import type { MigrationJob } from "../registry.ts";

type Want = { provider: string; model: string; name: string | null; crew: boolean };

const keyOf = (provider: string, model: string) => `${provider}|${model}`;
const modelOf = (provider: string, model: string | null | undefined) => modelFor(provider, model) ?? "default";

/** "Claude Code", or "Codex GPT-6-Sol" for a model that is not the provider's default. */
function nameFor(provider: string, model: string): string {
	const entry = AGENT_CATALOG.find((a) => a.provider === provider);
	const base = entry?.name ?? provider;
	if (!entry || model === entry.defaultModel || model === "default") return base;
	return `${base} ${entry.models.find((m) => m.id === model)?.name ?? model}`;
}

export const agentsNamedJob: MigrationJob = {
	name: "agents-named",
	scope: "org",
	async scopes({ db }) {
		const rows = await db.selectDistinct({ orgId: project.orgId }).from(project);
		return rows.map((r) => r.orgId);
	},
	async run({ deps, scopeId, progress }) {
		const db = deps.db;
		const orgId = scopeId!;
		const projects = await db.select({ id: project.id, defaultAgent: project.defaultAgent, defaultModel: project.defaultModel }).from(project).where(eq(project.orgId, orgId));
		const projectIds = projects.map((p) => p.id);
		const [o] = await db.select({ defaultAgent: org.defaultAgent, defaultModel: org.defaultModel }).from(org).where(eq(org.id, orgId));
		const crew = projectIds.length
			? // The oldest project's crew names an agent first, so a rerun or another machine names it the same.
				await db
					.select({ provider: workspaceAgent.provider, model: workspaceAgent.model, name: workspaceAgent.name })
					.from(workspaceAgent)
					.innerJoin(project, eq(project.id, workspaceAgent.workspaceId))
					.where(inArray(workspaceAgent.workspaceId, projectIds))
					.orderBy(project.createdAt, project.id, workspaceAgent.position)
			: [];
		const members = await db.select({ userId: orgMember.userId }).from(orgMember).where(eq(orgMember.orgId, orgId));
		const boundIds = projectIds.length ? (await db.selectDistinct({ id: agentAccountProject.accountId }).from(agentAccountProject).where(inArray(agentAccountProject.workspaceId, projectIds))).map((r) => r.id) : [];
		const memberIds = members.map((m) => m.userId);
		const accounts =
			boundIds.length || memberIds.length
				? await db
						.select({ id: agentAccount.id, provider: agentAccount.provider, agentId: agentAccount.agentId })
						.from(agentAccount)
						.where(or(boundIds.length ? inArray(agentAccount.id, boundIds) : undefined, memberIds.length ? inArray(agentAccount.userId, memberIds) : undefined))
				: [];

		const wants = new Map<string, Want>();
		const want = (provider: string | null | undefined, model: string | null | undefined, name: string | null, isCrew: boolean) => {
			if (!provider) return;
			const m = modelOf(provider, model);
			const k = keyOf(provider, m);
			const had = wants.get(k);
			if (had) {
				had.crew ||= isCrew;
				had.name ??= name;
			} else wants.set(k, { provider, model: m, name, crew: isCrew });
		};
		for (const c of crew) want(c.provider, c.model, c.name, true);
		for (const p of projects) want(p.defaultAgent, p.defaultModel, null, false);
		want(o?.defaultAgent, o?.defaultModel, null, false);
		for (const a of accounts) want(a.provider, null, null, false);

		// Agents already there (a rerun, or made by people) are reused by provider and model.
		const existing = await db.select().from(agent).where(eq(agent.orgId, orgId));
		const byKey = new Map(existing.map((a) => [keyOf(a.provider, a.model), a]));
		const names = new Set(existing.map((a) => a.name));
		for (const [k, w] of wants) {
			const had = byKey.get(k);
			if (had) {
				if (w.crew && !had.isCrew) await db.update(agent).set({ isCrew: true }).where(eq(agent.id, had.id));
				continue;
			}
			const base = w.name ?? nameFor(w.provider, w.model);
			let name = base;
			for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
			names.add(name);
			const [row] = await db
				.insert(agent)
				.values({ id: newId("agn"), orgId, name, provider: w.provider as never, model: w.model, isCrew: w.crew })
				.onConflictDoNothing()
				.returning();
			if (row) byKey.set(k, row);
		}

		for (const a of accounts) {
			if (a.agentId) continue;
			const target = byKey.get(keyOf(a.provider, modelOf(a.provider, null)));
			if (target) await db.update(agentAccount).set({ agentId: target.id }).where(and(eq(agentAccount.id, a.id), isNull(agentAccount.agentId)));
		}

		const defaults = await db.select({ scopeKind: agentDefault.scopeKind, scopeId: agentDefault.scopeId }).from(agentDefault).where(eq(agentDefault.orgId, orgId));
		const hasDefault = new Set(defaults.map((d) => `${d.scopeKind}:${d.scopeId ?? ""}`));
		const setDefault = async (scopeKind: "org" | "project", scopeId: string | null, provider: string | null | undefined, model: string | null | undefined) => {
			if (!provider || hasDefault.has(`${scopeKind}:${scopeId ?? ""}`)) return;
			const target = byKey.get(keyOf(provider, modelOf(provider, model)));
			if (target) await db.insert(agentDefault).values({ orgId, scopeKind, scopeId, agentId: target.id }).onConflictDoNothing();
		};
		await setDefault("org", null, o?.defaultAgent, o?.defaultModel);
		for (const p of projects) await setDefault("project", p.id, p.defaultAgent, p.defaultModel);
		await progress(1, 1);
	},
};
