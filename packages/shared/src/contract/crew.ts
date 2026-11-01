import { z } from "zod";
import { AgentProvider } from "./agent-events.ts";

/** An agent as a workspace defines it. Every member reads these, so instructions must not hold secrets. */
export const WorkspaceAgent = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		provider: AgentProvider,
		name: z.string(),
		/** Null: the provider's default. */
		model: z.string().nullable(),
		effort: z.string().nullable(),
		instructions: z.string().nullable(),
		enabled: z.boolean(),
		position: z.number().int(),
	})
	.meta({ id: "WorkspaceAgent" });
export type WorkspaceAgent = z.infer<typeof WorkspaceAgent>;

const AgentName = z.string().trim().min(1).max(60);
const Instructions = z.string().max(20_000).nullable();

export const CreateWorkspaceAgentBody = z
	.object({ provider: AgentProvider, name: AgentName, model: z.string().max(80).nullable().optional(), effort: z.string().max(20).nullable().optional(), instructions: Instructions.optional(), enabled: z.boolean().optional() })
	.meta({ id: "CreateWorkspaceAgentBody" });
export const UpdateWorkspaceAgentBody = z
	.object({ name: AgentName, model: z.string().max(80).nullable(), effort: z.string().max(20).nullable(), instructions: Instructions, enabled: z.boolean() })
	.partial()
	.meta({ id: "UpdateWorkspaceAgentBody" });
export const OrderBody = z.object({ ids: z.array(z.string().max(60)).max(200) }).meta({ id: "OrderBody" });
export const WorkspaceAgentList = z.object({ agents: z.array(WorkspaceAgent) }).meta({ id: "WorkspaceAgentList" });

/** One of the caller's own accounts bound to a workspace. `allowedRules` null: it serves every rule. */
export const BoundAccount = z
	.object({ accountId: z.string(), provider: AgentProvider, label: z.string(), status: z.enum(["pending", "active", "expired"]), position: z.number().int(), allowedRules: z.array(z.string()).nullable() })
	.meta({ id: "BoundAccount" });
export type BoundAccount = z.infer<typeof BoundAccount>;
export const BoundAccountList = z.object({ accounts: z.array(BoundAccount) }).meta({ id: "BoundAccountList" });
/** The whole ordered list of the caller's accounts bound here: what is not listed is unbound. The order is per provider. */
export const BindAccountsBody = z
	.object({ accounts: z.array(z.object({ accountId: z.string().max(60), allowedRules: z.array(z.string().max(60)).max(100).nullable().optional() })).max(12) })
	.meta({ id: "BindAccountsBody" });

export const CrewRuleMode = z.enum(["in_order", "agent_picks"]);
export type CrewRuleMode = z.infer<typeof CrewRuleMode>;

/** A rule: when to use which agents. In a project's list, with what the project changed. */
export const CrewRule = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		name: z.string(),
		instructions: z.string().nullable(),
		/** Ordered ids of the workspace's agents. */
		agentIds: z.array(z.string()),
		mode: CrewRuleMode,
		isDefault: z.boolean(),
		position: z.number().int(),
		/** In a project's list: this project changed the rule (shown as "Changed for this project"). */
		changed: z.boolean().optional(),
	})
	.meta({ id: "CrewRule" });
export type CrewRule = z.infer<typeof CrewRule>;

const AgentIds = z.array(z.string().max(60)).min(1).max(20);
export const CreateCrewRuleBody = z
	.object({ name: AgentName, instructions: Instructions.optional(), agentIds: AgentIds, mode: CrewRuleMode.optional(), isDefault: z.boolean().optional() })
	.meta({ id: "CreateCrewRuleBody" });
export const UpdateCrewRuleBody = z
	.object({ name: AgentName, instructions: Instructions, agentIds: AgentIds, mode: CrewRuleMode, isDefault: z.boolean() })
	.partial()
	.meta({ id: "UpdateCrewRuleBody" });
/** A project's change to a rule. A null or absent field keeps the workspace's. */
export const CrewRuleOverrideBody = z.object({ agentIds: AgentIds.nullable().optional(), mode: CrewRuleMode.nullable().optional(), instructions: Instructions.optional() }).meta({ id: "CrewRuleOverrideBody" });

export const CrewSettings = z
	.object({
		/** At the end of a rule's list, with everyone out of usage: `ask` holds the message until a person chooses, `wait` starts it by itself at the reset. */
		crewNoOneLeft: z.enum(["ask", "wait"]),
		agentsMayMessage: z.boolean(),
		/** How many agent-to-agent messages a chat runs after a person's last message. */
		agentTurnLimit: z.number().int().min(0).max(50),
		/** Children at once per turn. */
		delegateMaxChildren: z.number().int().min(0).max(50),
		/** 1: a child cannot delegate. */
		delegateMaxDepth: z.number().int().min(0).max(5),
	})
	.meta({ id: "CrewSettings" });
export type CrewSettings = z.infer<typeof CrewSettings>;
export const UpdateCrewSettingsBody = CrewSettings.partial().meta({ id: "UpdateCrewSettingsBody" });

/** `GET /v1/workspaces/{ws}/crew` and `GET /v1/containers/{id}/crew`: the rules (a project's: with its changes), and the settings. */
export const CrewOverview = z.object({ rules: z.array(CrewRule), settings: CrewSettings }).meta({ id: "CrewOverview" });
export type CrewOverview = z.infer<typeof CrewOverview>;
