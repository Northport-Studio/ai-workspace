/** `task.agent` → `item.agent_pref`: who works it (a workspace agent or a crew rule, never both) and how it starts. */
import { TaskAgent } from "../contract/plan.ts";
import { parseWith, unwrap, type V1 } from "./version.ts";

const SHAPE = "task-agent";

export type ItemAgentPrefV1 = V1<TaskAgent>;

/** Null (and `{}`) stay null: nobody picked. */
export function normalizeTaskAgent(x: unknown): ItemAgentPrefV1 | null {
	const { body } = unwrap(SHAPE, x);
	if (body === null || body === undefined) return null;
	const agent = parseWith(SHAPE, TaskAgent, body);
	if (Object.values(agent).every((value) => value === undefined)) return null;
	return { v: 1, ...agent };
}
