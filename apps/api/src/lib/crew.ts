import { fullSlug, RequestError } from "@yard/shared";
import { AGENT_CATALOG, type AgentChoice, type AgentProvider, capabilitiesOf, CREW_SKILLS, isModProvider, type CrewKind, type CrewOverview, type CrewRule as CrewRuleDto, type CrewSkill, type PutCrewKindBody, type WorkspaceAgent as WorkspaceAgentDto } from "@yard/shared/contract";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { agentAccount, agentAccountWorkspace, agentUsageLimit, crewRule, crewRuleOverride, crewSkill, crewSkillAgent, org, workspace, workspaceAgent } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { workspaceModAgents } from "./mods/agents.ts";

type AccountRow = typeof agentAccount.$inferSelect;
export type WorkspaceAgentRow = typeof workspaceAgent.$inferSelect;
export type CrewRuleRow = typeof crewRule.$inferSelect;
type Skip = { name: string; why: "disabled" | "signed_out" | "out_of_usage" | "no_account" };

/** What a project's change makes of a rule: the workspace's, with whatever the project set. */
const withOverride = (rule: CrewRuleRow, over: typeof crewRuleOverride.$inferSelect | undefined): CrewRuleRow & { changed: boolean; removed: boolean } => ({
	...rule,
	name: over?.name ?? rule.name,
	agentIds: over?.agentIds ?? rule.agentIds,
	mode: over?.mode ?? rule.mode,
	instructions: over?.instructions ?? rule.instructions,
	changed: !!over,
	removed: !!over?.removed,
});

/** What a turn's agent comes down to. `account` null: the scripted agent, which needs none. */
export interface CrewPick {
	provider: AgentProvider;
	model: string | null;
	effort: string | null;
	account: AccountRow | null;
	agent: WorkspaceAgentRow | null;
	rule: CrewRuleRow | null;
	/** Who was walked past, and why. */
	skipped: Skip[];
	/** Everyone was out of usage: `account` is the first of them, and this is what the workspace says to do then. */
	noOneLeft: "ask" | "wait" | null;
	/** Whether the account in use may change to this one: nothing else of its provider is signed in and in use. */
	replacesInUse: boolean;
}

/** What the choice falls back on: a project's own choice (`fromProject`), else the workspace's or organization's default. */
export interface CrewFallback {
	provider?: string | null;
	model?: string | null;
	effort?: string | null;
	workspaceId?: string | null;
	containerId?: string | null;
	fromProject?: boolean;
	/** The project's kind of work (`container.skill`): its model runs when nothing picked one and the turn names no skill. */
	skill?: CrewSkill | null;
}

/**
 * Whether a rule's model is for this CLI: the CLI whose catalog lists it, else (a model the catalog does not know, such
 * as one a CLI discovered) the CLI of the rule's first agent.
 */
export function modelFits(model: string, provider: string, firstAgentProvider: string | null | undefined): boolean {
	const listed = AGENT_CATALOG.filter((a) => a.models.some((m) => m.id === model)).map((a) => a.provider as string);
	return listed.length ? listed.includes(provider) : firstAgentProvider === provider;
}

/** A name as `--agent` and a mention say it: "Claude Code" is `claude-code`. */
export const agentSlug = fullSlug;

/** How a name is matched to a rule or an agent: its id, its slug, or its exact name. */
const named = (row: { id: string; name: string }, wanted: string) => row.id === wanted || row.name === wanted || agentSlug(row.name) === agentSlug(wanted);

export const agentDto = ({ fromRules: _fromRules, ...row }: WorkspaceAgentRow): WorkspaceAgentDto => row;
export const ruleDto = ({ changed, removed, ...row }: CrewRuleRow & { changed?: boolean; removed?: boolean }): CrewRuleDto => ({ ...row, ...(changed === undefined ? {} : { changed }), ...(removed ? { removed } : {}) });

/**
 * Who runs a turn, and on which account. `explicit choice > rule list (the project's change, then the workspace's) >
 * default rule`, walking past agents that are disabled or whose accounts are all signed out or out of usage. Only ever
 * looks at the accounts of the person whose turn it is (D3): nothing here can reach anybody else's.
 */
export class Crew {
	constructor(private readonly deps: AppDeps) {}

	async agents(workspaceId: string): Promise<WorkspaceAgentRow[]> {
		const rows = await this.deps.db.select().from(workspaceAgent).where(eq(workspaceAgent.workspaceId, workspaceId)).orderBy(asc(workspaceAgent.position), asc(workspaceAgent.id));
		return this.migrateRules(workspaceId, rows);
	}

	/**
	 * Crew rules become what agents say about themselves (plan 10): each agent on a rule gets the rule's name as a tag,
	 * and the rule's instructions (else its name) as a task it is given first. Once per rule and agent (`fromRules`), so
	 * a tag removed by hand stays removed. The rules themselves stay until `yard crew` goes.
	 */
	async migrateRules(workspaceId: string, rows: WorkspaceAgentRow[]): Promise<WorkspaceAgentRow[]> {
		const { db } = this.deps;
		const rules = await db.select().from(crewRule).where(eq(crewRule.workspaceId, workspaceId));
		if (!rules.length) return rows;
		const out: WorkspaceAgentRow[] = [];
		for (const row of rows) {
			const fresh = rules.filter((r) => r.agentIds.includes(row.id) && !row.fromRules.includes(r.id));
			if (!fresh.length) {
				out.push(row);
				continue;
			}
			const tags = [...row.tags];
			const firstFor = [...row.firstFor];
			for (const rule of fresh) {
				const tag = agentSlug(rule.name);
				if (tag && !tags.includes(tag)) tags.push(tag);
				const task = (rule.instructions?.trim().split("\n")[0] ?? "").slice(0, 120) || rule.name;
				if (!rule.isDefault && !firstFor.includes(task)) firstFor.push(task);
			}
			const fromRules = [...row.fromRules, ...fresh.map((r) => r.id)];
			const [updated] = await db.update(workspaceAgent).set({ tags: tags.slice(0, 20), firstFor: firstFor.slice(0, 30), fromRules }).where(eq(workspaceAgent.id, row.id)).returning();
			out.push(updated ?? row);
		}
		return out;
	}

	/** The workspace's lead: the one marked so, else the first agent that is on. */
	async lead(workspaceId: string): Promise<WorkspaceAgentRow | null> {
		const all = (await this.agents(workspaceId)).filter((a) => a.enabled);
		return all.find((a) => a.lead) ?? all[0] ?? null;
	}

	/** The rules a project works with: the workspace's, with its changes. Rules it deleted are left out unless `withRemoved`. */
	async rules(workspaceId: string, containerId?: string | null, options: { withRemoved?: boolean } = {}): Promise<(CrewRuleRow & { changed: boolean; removed: boolean })[]> {
		const { db } = this.deps;
		const rows = await db.select().from(crewRule).where(eq(crewRule.workspaceId, workspaceId)).orderBy(asc(crewRule.position), asc(crewRule.id));
		const overrides = containerId ? await db.select().from(crewRuleOverride).where(eq(crewRuleOverride.containerId, containerId)) : [];
		const all = rows.map((rule) => withOverride(rule, overrides.find((o) => o.ruleId === rule.id)));
		return options.withRemoved ? all : all.filter((rule) => !rule.removed);
	}

	/**
	 * A rule of the workspace by its id or name, with the project's change. One the project deleted gives the default
	 * rule: the work it would get goes there.
	 */
	async rule(workspaceId: string, wanted: string, containerId?: string | null): Promise<(CrewRuleRow & { changed: boolean; removed: boolean }) | null> {
		const all = await this.rules(workspaceId, containerId, { withRemoved: true });
		const found = all.find((r) => !r.removed && named(r, wanted)) ?? all.find((r) => named(r, wanted));
		if (found?.removed) return all.find((r) => r.isDefault && !r.removed) ?? null;
		return found ?? null;
	}

	/**
	 * The workspace's kinds of work: the built-in ones (as it renamed them), then those it added, each with who does it in
	 * order. A workspace that set nothing has the built-in kinds with empty lists, and runs each agent's own model.
	 */
	async kinds(workspaceId: string): Promise<CrewKind[]> {
		const { db } = this.deps;
		const rows = await db.select().from(crewSkill).where(eq(crewSkill.workspaceId, workspaceId)).orderBy(asc(crewSkill.position), asc(crewSkill.key));
		const entries = await db.select().from(crewSkillAgent).where(eq(crewSkillAgent.workspaceId, workspaceId)).orderBy(asc(crewSkillAgent.position));
		const agentsOf = (key: string) => entries.filter((e) => e.skill === key).map(({ agentId, model, effort }) => ({ agentId, model, effort }));
		// A built-in kind the workspace never touched sits where the catalog puts it, before every saved one.
		const builtins = CREW_SKILLS.map((b, i) => {
			const own = rows.find((r) => r.key === b.skill);
			return { at: own?.position ?? i - CREW_SKILLS.length, kind: { key: b.skill, label: own?.label ?? b.label, hint: own ? own.hint : b.hint, builtin: true, agents: agentsOf(b.skill) } };
		});
		const added = rows.filter((r) => !CREW_SKILLS.some((b) => b.skill === r.key)).map((r) => ({ at: r.position, kind: { key: r.key, label: r.label, hint: r.hint, builtin: false, agents: agentsOf(r.key) } }));
		return [...builtins, ...added].sort((a, b) => a.at - b.at).map((one) => one.kind);
	}

	/** Puts the kinds of work in this order (the order the prompt and settings show them); keys left out keep their place after. */
	async orderKinds(workspaceId: string, keys: string[]): Promise<void> {
		const all = await this.kinds(workspaceId);
		const unknown = keys.find((key) => !all.some((k) => k.key === key));
		if (unknown) await this.kind(workspaceId, unknown);
		const order = [...new Set(keys)];
		const ordered = [...order.map((key) => all.find((k) => k.key === key)!), ...all.filter((k) => !order.includes(k.key))];
		await this.deps.db.transaction(async (tx) => {
			for (const [position, kind] of ordered.entries()) {
				await tx
					.insert(crewSkill)
					.values({ workspaceId, key: kind.key, label: kind.label, hint: kind.hint, position })
					.onConflictDoUpdate({ target: [crewSkill.workspaceId, crewSkill.key], set: { position } });
			}
		});
	}

	/** The kind of work `key` names, or 400 `unknown_skill` that lists the workspace's kinds. */
	async kind(workspaceId: string, key: string): Promise<CrewKind> {
		const all = await this.kinds(workspaceId);
		const found = all.find((k) => k.key === key);
		if (!found) throw new RequestError(400, "unknown_skill", `“${key}” is not a kind of work of this workspace. Its kinds: ${all.map((k) => k.key).join(", ")}.`);
		return found;
	}

	/** Adds a kind of work or replaces one, with its whole list. Agents must be the workspace's; the same agent twice keeps the first. */
	async putKind(workspaceId: string, key: CrewSkill, body: PutCrewKindBody): Promise<void> {
		await this.requireAgents(workspaceId, body.agents.map((a) => a.agentId));
		const list = body.agents.filter((a, i) => body.agents.findIndex((b) => b.agentId === a.agentId) === i);
		// A built-in kind keeps its place among the others; a new one goes last.
		const builtin = CREW_SKILLS.findIndex((b) => b.skill === key);
		await this.deps.db.transaction(async (tx) => {
			const [last] = await tx.select({ position: crewSkill.position }).from(crewSkill).where(eq(crewSkill.workspaceId, workspaceId)).orderBy(desc(crewSkill.position)).limit(1);
			await tx
				.insert(crewSkill)
				.values({ workspaceId, key, label: body.label, hint: body.hint || null, position: builtin >= 0 ? builtin - CREW_SKILLS.length : Math.max(last?.position ?? -1, -1) + 1 })
				.onConflictDoUpdate({ target: [crewSkill.workspaceId, crewSkill.key], set: { label: body.label, hint: body.hint || null } });
			await tx.delete(crewSkillAgent).where(and(eq(crewSkillAgent.workspaceId, workspaceId), eq(crewSkillAgent.skill, key)));
			if (list.length) await tx.insert(crewSkillAgent).values(list.map((a, position) => ({ workspaceId, skill: key, position, agentId: a.agentId, model: a.model, effort: a.effort })));
		});
	}

	/** Removes a kind the workspace added; a built-in one goes back to its name, hint and an empty list. 404 for an unknown key. */
	async deleteKind(workspaceId: string, key: string): Promise<void> {
		await this.kind(workspaceId, key).catch(() => {
			throw new RequestError(404, "crew_skill_not_found", "That kind of work is not in this workspace.");
		});
		await this.deps.db.transaction(async (tx) => {
			await tx.delete(crewSkillAgent).where(and(eq(crewSkillAgent.workspaceId, workspaceId), eq(crewSkillAgent.skill, key)));
			await tx.delete(crewSkill).where(and(eq(crewSkill.workspaceId, workspaceId), eq(crewSkill.key, key)));
		});
	}

	async overview(workspaceId: string, containerId?: string | null): Promise<CrewOverview> {
		const [ws] = await this.deps.db.select().from(workspace).where(eq(workspace.id, workspaceId));
		if (!ws) throw new RequestError(404, "workspace_not_found");
		const { crewNoOneLeft, agentsMayMessage, askBeforeAgentDocEdits, agentTurnLimit, delegateMaxChildren, delegateMaxDepth, askBefore, reviewerAgentId } = ws;
		// A project's list keeps the rules it deleted, marked, so they are counted and Reset brings them back.
		const rules = await this.rules(workspaceId, containerId, { withRemoved: true });
		return { rules: rules.map((r) => ruleDto(containerId ? r : { ...r, changed: undefined, removed: undefined })), settings: { crewNoOneLeft, agentsMayMessage, askBeforeAgentDocEdits, agentTurnLimit, delegateMaxChildren, delegateMaxDepth, askBefore, reviewerAgentId }, kinds: await this.kinds(workspaceId) };
	}

	/** That these ids are agents of the workspace: a rule cannot name another workspace's. */
	async requireAgents(workspaceId: string, ids: string[]): Promise<void> {
		const found = ids.length ? await this.deps.db.select({ id: workspaceAgent.id }).from(workspaceAgent).where(and(eq(workspaceAgent.workspaceId, workspaceId), inArray(workspaceAgent.id, ids))) : [];
		if (new Set(found.map((r) => r.id)).size !== new Set(ids).size) throw new RequestError(404, "workspace_agent_not_found", "One of those agents is not in this workspace.");
	}

	/**
	 * What a new workspace starts with: one agent per provider and a default rule, seeded from the organization's
	 * defaults. The default agent goes first, and only it takes the default model and effort, as they name its CLI.
	 */
	async seed(workspaceId: string, orgId: string): Promise<void> {
		const { db, env } = this.deps;
		const [o] = await db.select({ provider: org.defaultAgent, model: org.defaultModel, effort: org.defaultEffort }).from(org).where(eq(org.id, orgId));
		const known = AGENT_CATALOG.filter((a) => a.provider !== "fake" || env.YARD_ENABLE_FAKE_AGENT);
		const ordered = [...known.filter((a) => a.provider === o?.provider), ...known.filter((a) => a.provider !== o?.provider)];
		await db.transaction(async (tx) => {
			const made = await tx
				.insert(workspaceAgent)
				.values(ordered.map((a, position) => ({ workspaceId, provider: a.provider, name: a.name, position, ...(a.provider === o?.provider ? { model: o.model, effort: o.effort } : {}) })))
				.returning({ id: workspaceAgent.id });
			await tx.insert(crewRule).values({ workspaceId, name: "Default", agentIds: made.map((a) => a.id), mode: "in_order", isDefault: true, position: 0 });
		});
	}

	/**
	 * The workspace's default model was changed where it is still set (workspace settings): its agent of that provider
	 * takes it, and goes first in the default rule. The default stays the same thing until that setting moves to the Agents tab.
	 */
	async followDefaults(workspaceId: string, next: { provider: string | null; model: string | null; effort: string | null }): Promise<void> {
		if (!next.provider) return;
		const { db } = this.deps;
		const agent = (await this.agents(workspaceId)).find((a) => a.provider === next.provider);
		const [rule] = await db.select().from(crewRule).where(and(eq(crewRule.workspaceId, workspaceId), eq(crewRule.isDefault, true))).limit(1);
		if (!agent || !rule) return;
		await db.update(workspaceAgent).set({ model: next.model, effort: next.effort }).where(eq(workspaceAgent.id, agent.id));
		await db.update(crewRule).set({ agentIds: [agent.id, ...rule.agentIds.filter((id) => id !== agent.id)] }).where(eq(crewRule.id, rule.id));
	}

	/**
	 * Resolves a turn for `userId`. Throws 412 `agent_not_connected` when they have nobody to run it with, and 404s for
	 * an agent, a rule or an account that is not this workspace's or theirs. `except`: accounts just found unusable.
	 *
	 * A kind of work asked for (`choice.skill`) with no agent, provider, account or rule named chooses who does it: the
	 * kind's list in order, the first free one, else (everyone out of usage) the first. A named rule or agent keeps
	 * choosing, and the kind only supplies the model.
	 *
	 * The model, for whichever agent it lands on: `a picked model (the message's, the project's) > the rule's model (for
	 * its CLI) > that agent's entry on the kind's list (kind: the message's, else the rule's, else the project's) > the
	 * agent's own`. With no rule model and no lists, that is the agent's own, as before.
	 */
	async pick(userId: string, choice: AgentChoice, fallback: CrewFallback = {}, except: ReadonlySet<string> = new Set()): Promise<CrewPick> {
		const { db, env } = this.deps;
		const workspaceId = fallback.workspaceId ?? null;
		const all = await db.select().from(agentAccount).where(eq(agentAccount.userId, userId)).orderBy(desc(agentAccount.lastUsedAt));
		const links = await db.select().from(agentAccountWorkspace).where(eq(agentAccountWorkspace.userId, userId));
		const pinned = new Set(links.map((l) => l.accountId));
		const here = links.filter((l) => l.workspaceId === workspaceId).sort((a, b) => a.position - b.position);
		const limits = await db.select().from(agentUsageLimit).where(eq(agentUsageLimit.userId, userId));
		const limited = (key: string) => limits.some((l) => l.key === key && (!l.resetsAt || l.resetsAt.getTime() > Date.now()));

		const [ws] = workspaceId ? await db.select({ noOneLeft: workspace.crewNoOneLeft, orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, workspaceId)) : [];
		// The mods' agents here (their mod on, the agent allowed): they need no account, the mod holds their key.
		const modAgentsHere = ws && workspaceId ? await workspaceModAgents(this.deps, { orgId: ws.orgId, workspaceId, userId }) : [];
		const agents = workspaceId ? await this.agents(workspaceId) : [];
		const rules = workspaceId ? await this.rules(workspaceId, fallback.containerId) : [];
		const kinds = workspaceId ? await this.kinds(workspaceId) : [];
		// A kind asked for by name must be one of the workspace's; a rule's or a project's that was removed since is ignored.
		if (choice.skill && workspaceId && !kinds.some((k) => k.key === choice.skill)) throw new RequestError(400, "unknown_skill", `“${choice.skill}” is not a kind of work of this workspace. Its kinds: ${kinds.map((k) => k.key).join(", ")}.`);
		const askedKind = choice.skill ? kinds.find((k) => k.key === choice.skill) : undefined;

		/** The person's accounts for a provider here, in the order they are tried. Bound ones run only where they are bound. */
		const accountsFor = (provider: string, rule: CrewRuleRow | null): { list: AccountRow[]; bound: boolean } => {
			if (choice.accountId) {
				const own = all.find((a) => a.id === choice.accountId);
				if (!own) throw new RequestError(404, "agent_account_not_found");
				const bound = pinned.has(own.id);
				if (bound && !here.some((l) => l.accountId === own.id)) throw new RequestError(404, "agent_account_not_found", "That account is bound to other workspaces.");
				return { list: own.provider === provider ? [own] : [], bound };
			}
			const bound = here.filter((l) => l.provider === provider);
			if (bound.length) return { list: bound.filter((l) => !rule || !l.allowedRules || l.allowedRules.includes(rule.id)).flatMap((l) => all.find((a) => a.id === l.accountId) ?? []), bound: true };
			const free = all.filter((a) => a.provider === provider && !pinned.has(a.id));
			return { list: [...free.filter((a) => a.isActive), ...free.filter((a) => !a.isActive)], bound: false };
		};

		// Who may do the work, in order. An explicit agent or provider is that one only: it never falls to another CLI.
		const wanted = (choice.provider ?? fallback.provider ?? undefined) as AgentProvider | undefined;
		const chosenAccount = choice.accountId ? all.find((a) => a.id === choice.accountId) : undefined;
		if (choice.accountId && !chosenAccount) throw new RequestError(404, "agent_account_not_found");
		const asked = choice.ruleId ? rules.find((r) => r.id === choice.ruleId) : undefined;
		if (choice.ruleId && !asked && workspaceId) throw new RequestError(404, "crew_rule_not_found", "That rule is not in this workspace.");
		const defaultRule = rules.find((r) => r.isDefault && r.agentIds.length);

		/** `model` and `effort`: what was picked; the rest is filled in by `filled`. */
		interface Candidate {
			provider: AgentProvider;
			agent: WorkspaceAgentRow | null;
			model: string | null | undefined;
			effort: string | null | undefined;
		}
		let rule: CrewRuleRow | null = asked ?? null;
		let candidates: Candidate[];
		const ofProvider = (provider: AgentProvider, model: string | null | undefined, effort: string | null | undefined): Candidate => {
			const agent = agents.find((a) => a.provider === provider && a.enabled) ?? null;
			return { provider, agent, model, effort };
		};
		const projectProvider = fallback.fromProject ? (fallback.provider as AgentProvider | null | undefined) : null;
		if (choice.agentId) {
			const agent = agents.find((a) => a.id === choice.agentId);
			if (!agent) throw new RequestError(404, "workspace_agent_not_found", "That agent is not in this workspace.");
			candidates = [{ provider: agent.provider, agent, model: choice.model, effort: choice.effort }];
		} else if (choice.provider || chosenAccount) {
			candidates = [ofProvider((choice.provider ?? chosenAccount!.provider) as AgentProvider, choice.model, choice.effort)];
		} else if (askedKind?.agents.length && !asked) {
			// A kind of work with no rule named: its list in order, each on its entry's model (filled below).
			candidates = askedKind.agents.flatMap((entry) => {
				const agent = agents.find((a) => a.id === entry.agentId);
				return agent ? [{ provider: agent.provider, agent, model: choice.model, effort: choice.effort }] : [];
			});
		} else if (projectProvider) {
			candidates = [ofProvider(projectProvider, choice.model ?? fallback.model, choice.effort ?? fallback.effort)];
		} else if (asked ?? defaultRule) {
			rule = (asked ?? defaultRule)!;
			candidates = rule.agentIds.flatMap((id) => {
				const agent = agents.find((a) => a.id === id);
				return agent ? [{ provider: agent.provider, agent, model: choice.model, effort: choice.effort }] : [];
			});
		} else {
			// A workspace with no rule (none was seeded for it): the default, else whichever account the person used last.
			const anyInUse = here.flatMap((l) => all.find((a) => a.id === l.accountId && a.status === "active") ?? [])[0] ?? all.find((a) => a.status === "active" && a.isActive && !pinned.has(a.id)) ?? all.find((a) => a.status === "active" && !pinned.has(a.id));
			const same = wanted && wanted === fallback.provider;
			candidates = [...(wanted ? [{ provider: wanted, agent: null, model: choice.model ?? (same ? fallback.model : null), effort: choice.effort ?? (same ? fallback.effort : null) }] : []), ...(anyInUse && anyInUse.provider !== wanted ? [{ provider: anyInUse.provider, agent: null, model: choice.model ?? null, effort: choice.effort ?? null }] : [])];
			// An account bound here and signed out is not stepped over: usage would land on one the person did not choose.
			if (wanted && here.some((l) => l.provider === wanted)) candidates = candidates.slice(0, 1);
		}

		// Nothing picked a model: the rule's (for its CLI), else this agent's entry on the kind's list, else the agent's own.
		const skill = choice.skill ?? rule?.skill ?? fallback.skill ?? null;
		const kindList = (skill ? kinds.find((k) => k.key === skill)?.agents : undefined) ?? [];
		const firstOfRule = rule ? agents.find((a) => a.id === rule!.agentIds[0])?.provider : undefined;
		const entryFor = (c: Candidate) => (c.agent ? kindList.find((e) => e.agentId === c.agent!.id) : kindList.find((e) => agents.find((a) => a.id === e.agentId)?.provider === c.provider));
		const filled = (c: Candidate): Candidate => {
			if (c.model) return { ...c, effort: c.effort ?? c.agent?.effort };
			if (rule?.model && modelFits(rule.model, c.provider, firstOfRule)) return { ...c, model: rule.model, effort: c.effort ?? c.agent?.effort };
			const entry = entryFor(c);
			if (entry?.model) return { ...c, model: entry.model, effort: c.effort ?? entry.effort ?? c.agent?.effort };
			return { ...c, model: c.agent?.model, effort: c.effort ?? entry?.effort ?? c.agent?.effort };
		};
		candidates = candidates.map(filled);

		const skipped: Skip[] = [];
		const nameOf = (c: Candidate) => c.agent?.name ?? AGENT_CATALOG.find((a) => a.provider === c.provider)?.name ?? modAgentsHere.find((a) => a.provider === c.provider)?.label ?? c.provider;
		const made = (c: Candidate, account: AccountRow | null, noOneLeft: CrewPick["noOneLeft"]): CrewPick => ({
			provider: c.provider,
			model: c.model ?? null,
			effort: capabilitiesOf(c.provider).effort ? (c.effort ?? null) : null,
			account,
			agent: c.agent,
			rule,
			skipped,
			noOneLeft,
			replacesInUse: !!account && !account.isActive && !pinned.has(account.id) && !all.some((a) => a.provider === account.provider && a.isActive && a.status === "active"),
		});
		let firstLimited: { candidate: Candidate; account: AccountRow } | null = null;
		let signedOutBound: AccountRow | null = null;
		for (const c of candidates) {
			if (c.agent && !c.agent.enabled) {
				skipped.push({ name: nameOf(c), why: "disabled" });
				continue;
			}
			if (isModProvider(c.provider)) {
				// A mod's agent: there while its mod is on and allowed to add it.
				if (modAgentsHere.some((a) => a.provider === c.provider)) return made(c, null, null);
				skipped.push({ name: nameOf(c), why: "disabled" });
				continue;
			}
			const { list, bound } = accountsFor(c.provider, rule);
			if (!list.length && !limited(`${userId}:${c.provider}`) && c.provider === "fake" && env.YARD_ENABLE_FAKE_AGENT) return made(c, null, null);
			if (!list.length) {
				skipped.push({ name: nameOf(c), why: "no_account" });
				continue;
			}
			let why: Skip["why"] = "signed_out";
			for (const account of list) {
				if (except.has(account.id) || account.status !== "active") {
					if (bound && !except.has(account.id)) signedOutBound ??= account;
					continue;
				}
				if (limited(account.id)) {
					firstLimited ??= { candidate: c, account };
					why = "out_of_usage";
					continue;
				}
				return made(c, account, null);
			}
			skipped.push({ name: nameOf(c), why });
		}
		if (firstLimited) return made(firstLimited.candidate, firstLimited.account, ws?.noOneLeft ?? "wait");
		// Tests and demos: a scripted agent that needs no account.
		if (env.YARD_ENABLE_FAKE_AGENT && (!wanted || wanted === "fake") && (!choice.agentId || agents.find((a) => a.id === choice.agentId)?.provider === "fake") && !choice.accountId && !except.size) return made({ provider: "fake", agent: agents.find((a) => a.provider === "fake" && a.enabled) ?? null, model: null, effort: null }, null, null);
		if (signedOutBound) throw new RequestError(412, "agent_not_connected", `The ${signedOutBound.label} account pinned to this workspace needs signing in again (Account → Agents).`);
		if (except.size) throw new RequestError(412, "agent_not_connected", "That agent account needs signing in again (Account → Agents).");
		const wantedMod = [wanted, choice.agentId ? agents.find((a) => a.id === choice.agentId)?.provider : undefined].find(isModProvider);
		if (wantedMod) throw new RequestError(412, "agent_not_connected", `${wantedMod} is a mod's agent, and its mod is not on here (or its agent is not allowed): turn it on under Mods.`);
		throw new RequestError(412, "agent_not_connected", wanted || choice.agentId ? "Sign in to that agent first (Account → Agents)." : "Connect an agent account first (Account → Agents).");
	}
}
