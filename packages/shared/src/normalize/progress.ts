/** `container.progress` → `item.progress`: the agent's `.yard/progress.md` as the runner parsed it (`ProjectProgress`). */
import { ProjectProgress } from "../contract/agent.ts";
import { parseWith, unwrap, type V1 } from "./version.ts";

const SHAPE = "progress";

export type ItemProgressV1 = V1<ProjectProgress>;

/** Null stays null: no progress file read yet. Rows from runners before `nextStep` read without it. */
export function normalizeProgress(x: unknown): ItemProgressV1 | null {
	const { body } = unwrap(SHAPE, x);
	if (body === null || body === undefined) return null;
	return { v: 1, ...parseWith(SHAPE, ProjectProgress, body) };
}
