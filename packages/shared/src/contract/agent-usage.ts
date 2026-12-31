import { z } from "zod";

/** An agent account's monthly spend cap (cents; null: none) and what happens when it is reached. */
export const SetAgentCapBody = z
	.object({ monthlyCapCents: z.number().int().min(0).max(100_000_000).nullable(), capAction: z.enum(["pause", "fallback"]).default("pause") })
	.meta({ id: "SetAgentCapBody" });
export type SetAgentCapBody = z.infer<typeof SetAgentCapBody>;
