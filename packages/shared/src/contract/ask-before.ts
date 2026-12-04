import { z } from "zod";

/**
 * One thing agents stop and ask about before doing it: a workspace's "Ask before" (workspace settings → Agents),
 * honoured on every project. With `merge` on it, a finished project waits for a person's Merge. `amount`: the monthly
 * spend for `spend`.
 */
export const AskBefore = z
	.object({
		kind: z.enum(["apps", "secrets", "delete-data", "spend", "merge", "custom"]),
		label: z.string().trim().min(1).max(80),
		amount: z.number().int().positive().max(1_000_000).optional(),
	})
	.meta({ id: "AskBefore" });
export type AskBefore = z.infer<typeof AskBefore>;

/** A new workspace's "Ask before". */
export const DEFAULT_ASK_BEFORE: AskBefore[] = [
	{ kind: "delete-data", label: "Deleting data" },
	{ kind: "secrets", label: "New secrets" },
	{ kind: "merge", label: "Merging to main" },
];

/** Two lists together, each kind or custom label once, the first list's first. */
export function joinAsks(first: readonly AskBefore[], second: readonly AskBefore[] = []): AskBefore[] {
	const out: AskBefore[] = [];
	for (const item of [...first, ...second]) {
		const same = out.some((one) => (item.kind === "custom" ? one.kind === "custom" && one.label.toLowerCase() === item.label.toLowerCase() : one.kind === item.kind));
		if (!same) out.push(item);
	}
	return out;
}
