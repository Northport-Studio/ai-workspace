/**
 * Work an agent does from an object (A32, A60): a doc turned into a plan and items, a prototype made from a doc, an
 * issue from a doc's selection, and an automation drafted from a sentence. Each becomes an item (so it is on the
 * board and in the queue like any other work) with the agent started on it.
 */
import { z } from "zod";
import { FlowBundle } from "../objects/flow.ts";
import { WorkResult } from "./item-work.ts";

/** Start work on a doc: `plan` turns it into a plan and items, `prototype` makes a `.yproto` from it. */
export const DocStartWorkBody = z
	.object({
		kind: z.enum(["plan", "prototype"]).default("plan"),
		/** The doc's title, when the index has none yet (a layout v1 doc). */
		title: z.string().max(300).optional(),
		/** Null or absent: the project's default account. */
		agentAccountId: z.string().nullable().optional(),
		/** Only for `plan`: the agent writes a plan to approve before it makes the items. */
		planFirst: z.boolean().default(true),
		runOn: z.string().nullable().optional(),
	})
	.meta({ id: "DocStartWorkBody" });
export type DocStartWorkBody = z.infer<typeof DocStartWorkBody>;

/** An issue from a doc's selection: the quote is its body, its title the first line unless one is given. */
export const DocIssueBody = z
	.object({
		quote: z.string().min(1).max(20_000),
		title: z.string().max(300).optional(),
	})
	.meta({ id: "DocIssueBody" });
export type DocIssueBody = z.infer<typeof DocIssueBody>;

/** The item made, by its id and `KEY-n`, and the agent's start (null when nothing was started, as for an issue). */
export const AgentItemResult = z
	.object({
		itemId: z.string(),
		key: z.string(),
		title: z.string(),
		work: WorkResult.nullable(),
		/** Why the work did not start (the computer is offline, say): the item is kept, started from its page later. */
		notStarted: z.object({ code: z.string(), message: z.string() }).nullable().default(null),
	})
	.meta({ id: "AgentItemResult" });
export type AgentItemResult = z.infer<typeof AgentItemResult>;

/** Draft an automation (A60): a new one, or changes to `automationId`, written by an agent; nothing runs until it is on. */
export const DraftAutomationBody = z
	.object({
		prompt: z.string().min(1).max(4000),
		automationId: z.string().nullable().optional(),
		agentAccountId: z.string().nullable().optional(),
	})
	.meta({ id: "DraftAutomationBody" });
export type DraftAutomationBody = z.infer<typeof DraftAutomationBody>;

/** The automation (an empty draft when it is new) and the chat that builds it, attached to it. */
export const DraftAutomationResult = z.object({ automationId: z.string(), title: z.string(), chatId: z.string() }).meta({ id: "DraftAutomationResult" });
export type DraftAutomationResult = z.infer<typeof DraftAutomationResult>;

/** One file an agent changed in an automation's bundle, as a diff chip: "flow.yaml +6 −1". */
export const AutomationFileChange = z
	.object({
		path: z.string(),
		added: z.number().int(),
		removed: z.number().int(),
	})
	.meta({ id: "AutomationFileChange" });
export type AutomationFileChange = z.infer<typeof AutomationFileChange>;

/**
 * What the bundle on disk has that the saved version does not (an agent's edits): the changed files, the flow the
 * bundle's `flow.yaml` holds when it is valid (what Keep changes saves), and why it is not when it is not.
 */
export const AutomationChanges = z
	.object({
		files: z.array(AutomationFileChange),
		flowYaml: z.string().nullable(),
		flow: FlowBundle.nullable(),
		problems: z.array(z.string()),
		/** The version Keep changes saves over. */
		version: z.number().int(),
	})
	.meta({ id: "AutomationChanges" });
export type AutomationChanges = z.infer<typeof AutomationChanges>;
