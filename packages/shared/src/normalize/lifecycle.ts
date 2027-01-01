/**
 * `item.lifecycle`: when the work started, was ready to merge, merged, closed or dropped. Built from a container's
 * timestamps (`readyToMergeAt`, `closedAt`) and a task's `doneAt` during the item backfill; each is an ISO time or null.
 */
import { z } from "zod";
import { parseWith, unwrap, type V1 } from "./version.ts";

const SHAPE = "lifecycle";

const At = z.string().min(1).nullish().transform((t) => t ?? null);
const Body = z.object({ startedAt: At, readyAt: At, mergedAt: At, closedAt: At, droppedAt: At });

export type ItemLifecycle = z.infer<typeof Body>;
export type ItemLifecycleV1 = V1<ItemLifecycle>;

/** Null reads as nothing happened yet. Legacy container names (`readyToMergeAt`) are read too. */
export function normalizeLifecycle(x: unknown): ItemLifecycleV1 {
	const { version, body } = unwrap(SHAPE, x);
	if (body === null || body === undefined) return { v: 1, startedAt: null, readyAt: null, mergedAt: null, closedAt: null, droppedAt: null };
	let input = body;
	if (version === 0 && typeof body === "object" && !Array.isArray(body)) {
		const { readyToMergeAt, ...rest } = body as Record<string, unknown>;
		input = { readyAt: readyToMergeAt, ...rest };
	}
	return { v: 1, ...parseWith(SHAPE, Body, input) };
}
