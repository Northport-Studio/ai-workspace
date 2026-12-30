/**
 * Starting, queueing, stopping and handing over work on an item (sub-plan W 3.3, contracts for step W4). A start runs
 * on the requester's own agent account or an org account they may use; with `queue` it waits for another item or for
 * the next free slot instead of starting now.
 */
import { z } from "zod";

export const WorkMode = z.enum(["work", "research", "prototype", "refine"]).meta({ id: "WorkMode" });
export type WorkMode = z.infer<typeof WorkMode>;

export const StartWork = z
	.object({
		/** Null or absent: the project's default account at start time. */
		agentAccountId: z.string().nullable().optional(),
		/** A preset of the project's agents (A12). */
		workspaceAgentId: z.string().nullable().optional(),
		planFirst: z.boolean().default(true),
		mode: WorkMode.default("work"),
		/** A machine to run on; null: the project's default. */
		runOn: z.string().nullable().optional(),
		/** Start now (absent), after another item, or at the next free slot. */
		queue: z.union([z.object({ after: z.string() }), z.literal("next_free")]).optional(),
	})
	.meta({ id: "StartWork" });
export type StartWork = z.infer<typeof StartWork>;

export const StopWork = z.object({ reason: z.string().max(500).optional() }).meta({ id: "StopWork" });
export type StopWork = z.infer<typeof StopWork>;

/** Hand the item to another agent: a new turn with the handover history. */
export const HandTo = z
	.object({ agentAccountId: z.string().nullable().optional(), workspaceAgentId: z.string().nullable().optional(), note: z.string().max(4000).optional() })
	.meta({ id: "HandTo" });
export type HandTo = z.infer<typeof HandTo>;

export const ApprovePlan = z.object({ note: z.string().max(4000).optional() }).meta({ id: "ApprovePlan" });
export type ApprovePlan = z.infer<typeof ApprovePlan>;

export const QueueEntryState = z.enum(["pending", "started", "cancelled"]).meta({ id: "QueueEntryState" });

/** An item waiting for an agent. */
export const QueueEntry = z
	.object({
		id: z.string(),
		itemId: z.string(),
		itemKey: z.string(),
		projectId: z.string(),
		agentAccountId: z.string().nullable(),
		workspaceAgentId: z.string().nullable(),
		planFirst: z.boolean(),
		mode: WorkMode,
		runOnMachineId: z.string().nullable(),
		afterItemId: z.string().nullable(),
		/** Held by a usage limit until then. */
		heldUntil: z.string().nullable(),
		position: z.number().int(),
		requestedBy: z.string(),
		state: QueueEntryState,
		createdAt: z.string(),
	})
	.meta({ id: "QueueEntry" });
export type QueueEntry = z.infer<typeof QueueEntry>;
