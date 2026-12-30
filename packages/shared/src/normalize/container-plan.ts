/** `container.plan` → `item.plan`: the agent's todo list. Today's rows are a bare `AgentTodo[]`. */
import { z } from "zod";
import { AgentTodo } from "../contract/agent-events.ts";
import { parseWith, unwrap, type V1 } from "./version.ts";

const SHAPE = "container-plan";

export type ItemPlanV1 = V1<{ todos: AgentTodo[] }>;

const Body = z.object({ todos: z.array(AgentTodo) });

/** Null reads as an empty plan, as the column's default `[]` does. */
export function normalizeContainerPlan(x: unknown): ItemPlanV1 {
	const { version, body } = unwrap(SHAPE, x);
	if (version === 0) {
		if (body === null || body === undefined) return { v: 1, todos: [] };
		return { v: 1, todos: parseWith(SHAPE, z.array(AgentTodo), body) };
	}
	return { v: 1, ...parseWith(SHAPE, Body, body) };
}
