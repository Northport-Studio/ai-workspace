import { z } from "zod";
import { AgentLimitWindow, AgentProvider, BuiltinProvider } from "./agent-events.ts";

/**
 * How much one of the caller's agent accounts has left: the plan-limit windows its CLI last reported during a turn
 * (Claude Code's 5-hour and weekly ones; none for an account on a key or a CLI that does not report them), and whether
 * Yard holds its turns because it ran out. `key` is the account id, or `<userId>:<provider>` for an agent run without one.
 */
export const AgentAccountUsage = z
	.object({
		key: z.string(),
		accountId: z.string().nullable(),
		provider: BuiltinProvider,
		windows: z.array(AgentLimitWindow),
		/** When the windows were reported; null when none were. */
		observedAt: z.string().nullable(),
		/** Out of usage: its turns wait. */
		limited: z.boolean(),
		/** When the provider said usage comes back; null when it did not say (or the account is not limited). */
		limitedUntil: z.string().nullable(),
		/** What it cost this calendar month (UTC), in cents, over every project; 0 for a key-less agent (plan D, DM28). */
		monthSpentCents: z.number().int().default(0),
		/** Of that, in this project. */
		projectSpentCents: z.number().int().default(0),
		/** Its monthly cap in cents; null: none. */
		monthlyCapCents: z.number().int().nullable().default(null),
		/** At the cap: its turns wait for the month to turn (`pause`), or the next account takes over (`fallback`). */
		capAction: z.enum(["pause", "fallback"]).nullable().default(null),
		/** Percent of the cap spent (may pass 100); null without a cap. */
		capPercent: z.number().int().nullable().default(null),
		/** At or past its cap this month. */
		overCap: z.boolean().default(false),
	})
	.meta({ id: "AgentAccountUsage" });
export type AgentAccountUsage = z.infer<typeof AgentAccountUsage>;

/** A chat of the workspace whose messages (the caller's) wait for an account's usage to come back. */
export const AgentUsageWaiting = z
	.object({
		chatId: z.string(),
		/** The project's title, the block's name, or null for a workspace chat. */
		title: z.string().nullable(),
		/** The project's slug, for its address; null outside a project. */
		projectSlug: z.string().nullable(),
		key: z.string(),
		accountId: z.string().nullable(),
		provider: AgentProvider,
		/** When it carries on by itself; null: a person resumes it. */
		resetsAt: z.string().nullable(),
		/** Messages that wait in it. */
		messages: z.number().int(),
		/** Held for a person's choice: nobody else on the list was free. */
		ask: z.boolean(),
		/** The workspace's agents that could take its messages instead (`POST /chats/{id}/held/choose`). */
		moveTo: z.array(z.object({ agentId: z.string(), name: z.string(), provider: AgentProvider })),
	})
	.meta({ id: "AgentUsageWaiting" });
export type AgentUsageWaiting = z.infer<typeof AgentUsageWaiting>;

/** An agent account's monthly spend cap (cents; null: none) and what happens when it is reached. */
export const SetAgentCapBody = z
	.object({ monthlyCapCents: z.number().int().min(0).max(100_000_000).nullable(), capAction: z.enum(["pause", "fallback"]).default("pause") })
	.meta({ id: "SetAgentCapBody" });
export type SetAgentCapBody = z.infer<typeof SetAgentCapBody>;

export const AgentUsageView = z.object({ accounts: z.array(AgentAccountUsage), waiting: z.array(AgentUsageWaiting) }).meta({ id: "AgentUsageView" });
export type AgentUsageView = z.infer<typeof AgentUsageView>;
