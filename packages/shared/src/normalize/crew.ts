/**
 * Crew rules (`crew_rule.agent_ids` + `mode`, and a project's `crew_rule_override`) → versioned crew. Today's rule rows
 * hold a bare ordered `string[]` of workspace agent ids, with the mode in its own column; this reads that, the pair as
 * `{agentIds, mode}`, or `{v:1,…}`.
 */
import { z } from "zod";
import { NormalizeError, isRecord, parseWith, unwrap, type V1 } from "./version.ts";

const SHAPE = "crew";

export const CrewMode = z.enum(["in_order", "agent_picks"]);
export type CrewMode = z.infer<typeof CrewMode>;

const Body = z.object({ agentIds: z.array(z.string().min(1)), mode: CrewMode.nullish().transform((m) => m ?? "in_order") });

export type CrewV1 = V1<{ agentIds: string[]; mode: CrewMode }>;

/** A rule: it always has agents (null reads as none). `mode` is the column's value when the ids come bare. */
export function normalizeCrew(x: unknown, mode?: CrewMode | null): CrewV1 {
	const { version, body } = unwrap(SHAPE, x);
	if (version === 0 && (body === null || body === undefined)) return { v: 1, agentIds: [], mode: mode ?? "in_order" };
	if (version === 0 && Array.isArray(body)) return { v: 1, ...parseWith(SHAPE, Body, { agentIds: body, mode }) };
	if (!isRecord(body)) throw new NormalizeError(SHAPE, "not a list or object");
	return { v: 1, ...parseWith(SHAPE, Body, { mode, ...body }) };
}

/** An override: null agent ids keep the workspace rule's, so null stays null. */
export function normalizeCrewOverride(x: unknown, mode?: CrewMode | null): CrewV1 | null {
	const { body } = unwrap(SHAPE, x);
	if (body === null || body === undefined) return null;
	return normalizeCrew(x, mode);
}
