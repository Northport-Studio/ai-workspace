import { z } from "zod";
import { AgentProvider, BuiltinProvider } from "./agent-events.ts";
import { AgentChoice, Chat, ChatStepRun, ChatSummary, CREW_SKILL_PATTERN, CrewSkill } from "./agent.ts";

import { AskBefore } from "./ask-before.ts";

/** A rule's kind of work, or none. Inline rather than a reference: the generated client drops `null` from a nullable reference. */
const RuleSkill = z.string().regex(CREW_SKILL_PATTERN).nullable();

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
		/** Its spec: how it works and what it is good at, added to its prompt. */
		instructions: z.string().nullable(),
		enabled: z.boolean(),
		position: z.number().int(),
		/** `3d`, `windows`, `frontend`. */
		tags: z.array(z.string()),
		/** Tasks it is given first, not exclusively. */
		firstFor: z.array(z.string()),
		/** For people; never in a prompt. */
		notes: z.string().nullable(),
		/** A computer it runs on: one's name, or what it needs (`windows`, `gpu`, `macos`). Null: the workspace's. */
		computer: z.string().nullable(),
		/** The agent that hands work out in a project. */
		lead: z.boolean(),
	})
	.meta({ id: "WorkspaceAgent" });
export type WorkspaceAgent = z.infer<typeof WorkspaceAgent>;

const AgentName = z.string().trim().min(1).max(60);
const Instructions = z.string().max(20_000).nullable();
const Words = z.array(z.string().trim().min(1).max(120)).max(30);
const AgentDetails = { tags: z.array(z.string().trim().min(1).max(40)).max(20), firstFor: Words, notes: z.string().max(5_000).nullable(), computer: z.string().trim().min(1).max(80).nullable(), lead: z.boolean() };

export const CreateWorkspaceAgentBody = z
	.object({ provider: AgentProvider, name: AgentName, model: z.string().max(80).nullable().optional(), effort: z.string().max(20).nullable().optional(), instructions: Instructions.optional(), enabled: z.boolean().optional(), ...z.object(AgentDetails).partial().shape })
	.meta({ id: "CreateWorkspaceAgentBody" });
export const UpdateWorkspaceAgentBody = z
	.object({ name: AgentName, model: z.string().max(80).nullable(), effort: z.string().max(20).nullable(), instructions: Instructions, enabled: z.boolean(), ...AgentDetails })
	.partial()
	.meta({ id: "UpdateWorkspaceAgentBody" });
export const OrderBody = z.object({ ids: z.array(z.string().max(60)).max(200) }).meta({ id: "OrderBody" });
export const WorkspaceAgentList = z.object({ agents: z.array(WorkspaceAgent) }).meta({ id: "WorkspaceAgentList" });

/** One of the caller's own accounts bound to a workspace. `allowedRules` null: it serves every rule. */
export const BoundAccount = z
	.object({ accountId: z.string(), provider: BuiltinProvider, label: z.string(), status: z.enum(["pending", "active", "expired"]), position: z.number().int(), allowedRules: z.array(z.string()).nullable() })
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
		/** The model its agents run, for the CLI it belongs to (`modelFits`); null: by skill, else each agent's own. */
		model: z.string().nullable(),
		/** The kind of work it is for: its turns take that skill's model when no model is picked. Null: none. */
		skill: RuleSkill,
		/** In a project's list: this project changed the rule (shown as "Changed for this project"). */
		changed: z.boolean().optional(),
		/** In a project's list: deleted in this project only. Its work goes to the default rule; Reset brings it back. */
		removed: z.boolean().optional(),
	})
	.meta({ id: "CrewRule" });
export type CrewRule = z.infer<typeof CrewRule>;

const AgentIds = z.array(z.string().max(60)).min(1).max(20);
const RuleModel = z.string().trim().min(1).max(80).nullable();
export const CreateCrewRuleBody = z
	.object({ name: AgentName, instructions: Instructions.optional(), agentIds: AgentIds, mode: CrewRuleMode.optional(), isDefault: z.boolean().optional(), model: RuleModel.optional(), skill: RuleSkill.optional() })
	.meta({ id: "CreateCrewRuleBody" });
export const UpdateCrewRuleBody = z
	.object({ name: AgentName, instructions: Instructions, agentIds: AgentIds, mode: CrewRuleMode, isDefault: z.boolean(), model: RuleModel, skill: RuleSkill })
	.partial()
	.meta({ id: "UpdateCrewRuleBody" });
/** A project's change to a rule. A null field goes back to the workspace's; an absent one keeps what the project set. `removed` deletes it in this project only. */
export const CrewRuleOverrideBody = z
	.object({ agentIds: AgentIds.nullable().optional(), mode: CrewRuleMode.nullable().optional(), instructions: Instructions.optional(), name: AgentName.nullable().optional(), removed: z.boolean().optional() })
	.meta({ id: "CrewRuleOverrideBody" });

export const CrewSettings = z
	.object({
		/** At the end of a rule's list, with everyone out of usage: `ask` holds the message until a person chooses, `wait` starts it by itself at the reset. */
		crewNoOneLeft: z.enum(["ask", "wait"]),
		agentsMayMessage: z.boolean(),
		/** Every agent edit to a doc waits for Accept. Off: edits asked for (in the doc's chat, or naming the doc) apply at once, with Undo. */
		askBeforeAgentDocEdits: z.boolean(),
		/** How many agent-to-agent messages a chat runs after a person's last message. */
		agentTurnLimit: z.number().int().min(0).max(50),
		/** Children at once per turn. */
		delegateMaxChildren: z.number().int().min(0).max(50),
		/** 1: a child cannot delegate. */
		delegateMaxDepth: z.number().int().min(0).max(5),
		/** "Ask before": what agents stop and ask about on every project. With `merge`, a finished project waits for a person's Merge. */
		askBefore: z.array(AskBefore).max(20),
		/** "Who reviews": the workspace's agent that reads each changed diff and comments on its lines. Null: nobody. */
		reviewerAgentId: z.string().max(60).nullable(),
	})
	.meta({ id: "CrewSettings" });
export type CrewSettings = z.infer<typeof CrewSettings>;
/** Owners change every setting; editors change `askBefore` and `reviewerAgentId`. */
export const UpdateCrewSettingsBody = CrewSettings.partial().meta({ id: "UpdateCrewSettingsBody" });

/** One entry of a kind of work's list: this agent, on this model (null: the agent's own). */
export const CrewKindAgent = z
	.object({ agentId: z.string().max(60), model: z.string().trim().min(1).max(80).nullable(), effort: z.string().max(20).nullable() })
	.meta({ id: "CrewKindAgent" });
export type CrewKindAgent = z.infer<typeof CrewKindAgent>;
/**
 * A kind of work of the workspace: a built-in one (`builtin`, which can be renamed and re-hinted, not removed) or one it
 * added. `agents`: who does it, in order; the first free one runs a sub-task given this kind with no rule or agent
 * named. Empty: whoever the rule picks, on their own model.
 */
export const CrewKind = z
	.object({ key: CrewSkill, label: z.string(), hint: z.string().nullable(), builtin: z.boolean(), agents: z.array(CrewKindAgent) })
	.meta({ id: "CrewKind" });
export type CrewKind = z.infer<typeof CrewKind>;
/** `PUT /v1/workspaces/{ws}/crew/kinds/{key}`: adds a kind or replaces one, with its whole list. */
export const PutCrewKindBody = z
	.object({ label: z.string().trim().min(1).max(60), hint: z.string().trim().max(200).nullable(), agents: z.array(CrewKindAgent).max(10) })
	.meta({ id: "PutCrewKindBody" });
export type PutCrewKindBody = z.infer<typeof PutCrewKindBody>;

/** `GET /v1/workspaces/{ws}/crew` and `GET /v1/containers/{id}/crew`: the rules (a project's: with its changes), the settings, and the kinds of work (the built-in ones first, then the workspace's). */
export const CrewOverview = z.object({ rules: z.array(CrewRule), settings: CrewSettings, kinds: z.array(CrewKind) }).meta({ id: "CrewOverview" });
export type CrewOverview = z.infer<typeof CrewOverview>;

/** `POST /v1/chats/{id}/second-opinions`: ask another agent, in a child chat the first agent does not see. `sourceSeq`: the message it branches from (default: the latest). */
export const AskSecondOpinionBody = z.object({ text: z.string().trim().min(1).max(20_000), sourceSeq: z.number().int().positive().optional(), ...AgentChoice.shape }).meta({ id: "AskSecondOpinionBody" });
export const SecondOpinionFollowUpBody = z.object({ text: z.string().trim().min(1).max(20_000) }).meta({ id: "SecondOpinionFollowUpBody" });
/** `POST /v1/chats/{id}/second-opinions/{child}/send`: `note` goes with the answer to the first agent. */
export const SendSecondOpinionBody = z.object({ note: z.string().trim().max(20_000).optional() }).meta({ id: "SendSecondOpinionBody" });
export const ChatChildren = z.object({ children: z.array(ChatSummary) }).meta({ id: "ChatChildren" });
export const SecondOpinionResult = z.object({ chat: Chat }).meta({ id: "SecondOpinionResult" });
/** `POST /v1/chats/{id}/steps/start`: run these of the message's proposed steps (edited or not); without `steps`, all of them. */
export const StartStepsBody = z
	.object({
		messageId: z.string().max(60),
		steps: z.array(z.object({ id: z.string().max(60), title: z.string().trim().min(1).max(200), task: z.string().trim().min(1).max(20_000), rule: z.string().max(80).optional(), agent: z.string().max(80).optional(), after: z.array(z.string().max(60)).max(20).optional() })).max(20).optional(),
	})
	.meta({ id: "StartStepsBody" });
export const StartStepsResult = z.object({ steps: z.array(ChatStepRun) }).meta({ id: "StartStepsResult" });
/** `POST /v1/chats/{id}/held/choose`: nobody was left on the list (`crew_no_one_left` ask); this agent takes the waiting messages. */
export const ChooseHeldBody = z.object({ agentId: z.string().max(60) }).meta({ id: "ChooseHeldBody" });
