/** Commands of older `yard` tools that are gone, and what to say to a runner that still sends them. */
const REMOVED_OPS: [RegExp, string][] = [[/^goal\.(phase|plan|design|stage(\..*)?)$/, "A goal has no phases, plans of stages or design rounds any more: it is a list of projects, added with `yard goal project add`."]];

/** What an older runner's `yard` gets for a command that is gone; null for anything else. */
export function removedBoxCall(params: unknown): { ok: false; code: "runner_too_old"; error: string } | null {
	const op = (params as { request?: { op?: unknown } } | null)?.request?.op;
	if (typeof op !== "string") return null;
	const found = REMOVED_OPS.find(([pattern]) => pattern.test(op));
	return found ? { ok: false, code: "runner_too_old", error: `${found[1]} This runner's yard command is older than Yard: update the runner (Update on the Runners page, or yard update on its machine).` } : null;
}
