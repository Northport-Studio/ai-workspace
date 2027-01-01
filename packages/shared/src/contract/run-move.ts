/** Moving a live run between machines (DM34, W46; `protocol/run-move.ts`): the moves of a chat, and where it runs. */
import { z } from "zod";

export const RunMoveStateEnum = z.enum(["requested", "checkpointing", "transferring", "resuming", "done", "cancelled", "failed"]);
export type RunMoveStateEnum = z.infer<typeof RunMoveStateEnum>;

/** One move of a chat's run from one machine to another. */
export const RunMove = z
	.object({
		id: z.string(),
		chatId: z.string(),
		containerId: z.string().nullable(),
		runId: z.string().nullable(),
		fromRunnerId: z.string().nullable(),
		toRunnerId: z.string().nullable(),
		/** The machines' names when it moved. */
		fromName: z.string(),
		toName: z.string(),
		state: RunMoveStateEnum,
		reason: z.enum(["manual", "failover"]),
		/** The checkouts that moved, with whether they carried uncommitted work. */
		repos: z.array(z.object({ repo: z.string(), branch: z.string().nullable(), dirty: z.boolean() })),
		/** Cancel was asked for; honoured until the move is `resuming`. */
		cancelRequested: z.boolean(),
		error: z.string().nullable(),
		createdAt: z.string(),
		finishedAt: z.string().nullable(),
	})
	.meta({ id: "RunMove" });
export type RunMove = z.infer<typeof RunMove>;

export const RunMoveList = z.object({ moves: z.array(RunMove) }).meta({ id: "RunMoveList" });
export type RunMoveList = z.infer<typeof RunMoveList>;

/** A machine a chat's run could move to, as the status bar's Move menu shows it. */
export const RunMoveTarget = z
	.object({
		runnerId: z.string(),
		name: z.string(),
		online: z.boolean(),
		/** The project's home machine (its own copy); the others keep a synced copy. */
		home: z.boolean(),
		/** Where the chat runs now. */
		current: z.boolean(),
		canMove: z.boolean(),
		/** Why Move to it is disabled: "Update Studio to move runs", "Studio is offline"; null when it is not. */
		disabledReason: z.string().nullable(),
	})
	.meta({ id: "RunMoveTarget" });
export type RunMoveTarget = z.infer<typeof RunMoveTarget>;

/** Where a chat's run is, for the status bar: the machine, the move under way, and where it could go. */
export const RunLocation = z
	.object({
		runnerId: z.string().nullable(),
		name: z.string().nullable(),
		online: z.boolean(),
		/** Whether it runs on the project's home machine (no move, or moved back). */
		home: z.boolean(),
		/** The move under way; null when none is. */
		moving: RunMove.nullable(),
		/** The last move that finished (done, cancelled or failed). */
		last: RunMove.nullable(),
		targets: z.array(RunMoveTarget),
		/** Whether Move can be offered at all; `disabledReason` says why not. */
		canMove: z.boolean(),
		disabledReason: z.string().nullable(),
	})
	.meta({ id: "RunLocation" });
export type RunLocation = z.infer<typeof RunLocation>;

export const StartRunMoveBody = z.object({ toRunnerId: z.string().max(64) }).meta({ id: "StartRunMoveBody" });
export type StartRunMoveBody = z.infer<typeof StartRunMoveBody>;
