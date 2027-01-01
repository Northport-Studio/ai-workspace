/**
 * A prototype's review (A47): Refine asks an agent for the next round from the open comments, Implement asks one to
 * build a round in the project's code, and pins become items. Comments themselves are object comments
 * (`/objects/{id}/comments`, anchors `time` and `frame` with `round`).
 */
import { z } from "zod";
import { AgentItemResult } from "./agent-work.ts";

/** Refine or Implement: which round (the latest when omitted), what to say besides the comments, and who works on it. */
export const PrototypeAgentBody = z
	.object({
		round: z.number().int().min(1).max(10_000).optional(),
		prompt: z.string().max(4000).optional(),
		agentAccountId: z.string().nullable().optional(),
		runOn: z.string().nullable().optional(),
	})
	.meta({ id: "PrototypeAgentBody" });
export type PrototypeAgentBody = z.infer<typeof PrototypeAgentBody>;

/** The item the agent works on, and how many open comments its instructions carry. */
export const PrototypeAgentResult = z
	.object({
		item: AgentItemResult,
		round: z.number().int(),
		comments: z.number().int(),
	})
	.meta({ id: "PrototypeAgentResult" });
export type PrototypeAgentResult = z.infer<typeof PrototypeAgentResult>;

/** Pins (and timecoded comments) to turn into items, by thread. */
export const PrototypePinsToItemsBody = z
	.object({ threadIds: z.array(z.string().min(1).max(100)).min(1).max(50) })
	.meta({ id: "PrototypePinsToItemsBody" });
export type PrototypePinsToItemsBody = z.infer<typeof PrototypePinsToItemsBody>;

/** One item made from a thread; a thread that already made one answers that item again (`existing`). */
export const PrototypePinItem = z
	.object({ threadId: z.string(), itemId: z.string(), key: z.string(), title: z.string(), existing: z.boolean() })
	.meta({ id: "PrototypePinItem" });
export type PrototypePinItem = z.infer<typeof PrototypePinItem>;

export const PrototypePinsToItemsResult = z.object({ items: z.array(PrototypePinItem) }).meta({ id: "PrototypePinsToItemsResult" });
export type PrototypePinsToItemsResult = z.infer<typeof PrototypePinsToItemsResult>;
