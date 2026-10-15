/**
 * The order of Read first, riskiest first, by a score anyone can recompute:
 *
 *   score = weight(kind) × (1 + log2(1 + callers)) + 3 if the path is under auth, middleware, security or migrations
 *
 * The kind weights: breaking or a new public surface 10, auth-adjacent route changes 9, behaviour changed 6,
 * extracted 5, reads env 4, anything read as lines 4, imports only 1. Ties go by lines changed, then path.
 */
import type { ReviewReach } from "@yard/shared/contract";

const WEIGHTS: [RegExp, number, string][] = [
	[/^Breaking/, 10, "breaks what callers rely on"],
	[/^New public surface/, 10, "new public surface"],
	[/^Route changed/, 9, "a route changed"],
	[/^Removed/, 7, "removes code"],
	[/^Behaviour changed/, 6, "behaviour changed"],
	[/^Similar, not identical/, 6, "like a repeated edit, but not identical"],
	[/^Moved, \d+/, 5, "moved with edits"],
	[/^Extracted/, 5, "extracted"],
	[/^(Block|Statement|Value) changed/, 4, "configuration changed"],
	[/^Reads env/, 4, "reads env"],
	[/^Lines/, 4, "read as lines"],
	[/^Top level changed/, 3, "top-level code changed"],
	[/^Imports changed/, 1, "imports only"],
];
const SENSITIVE = /(^|\/)(auth|authn|authz|middlewares?|security|migrations?|permissions?|session|crypto)(\/|\.|$)/i;

export function riskOf(kind: string, path: string, reach: ReviewReach | null): { score: number; reason: string } {
	const [, weight, label] = WEIGHTS.find(([re]) => re.test(kind)) ?? [null, 3, kind.toLowerCase()];
	const callers = reach?.callers ?? 0;
	const factor = 1 + Math.log2(1 + callers);
	const sensitive = SENSITIVE.test(path);
	const score = Math.round((weight * factor + (sensitive ? 3 : 0)) * 100) / 100;
	const parts = [label, callers ? `${callers} ${callers === 1 ? "caller" : "callers"}` : "no callers found", sensitive ? "a sensitive path" : null].filter(Boolean);
	return { score, reason: `${parts.join(", ")} (${weight} × ${factor.toFixed(2)}${sensitive ? " + 3" : ""})` };
}
