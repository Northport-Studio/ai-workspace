/**
 * `requestedBy` for the runner calls local control looks at (`packages/shared/src/protocol/control.ts`): who started a
 * terminal, a turn, a sign-in or a test run, so a runner whose owner approves calls on the machine can tell them apart
 * and show a name. Names are cached briefly: a terminal reconnecting does not cost a query each time.
 */
import type { RequestedBy } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { user } from "../db/schema/index.ts";

const cache = new Map<string, { name: string; at: number }>();
const TTL_MS = 10 * 60_000;

export async function requestedBy(db: Db, userId: string): Promise<RequestedBy> {
	const hit = cache.get(userId);
	if (hit && Date.now() - hit.at < TTL_MS) return { userId, name: hit.name };
	const [row] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId)).catch(() => []);
	const name = (row?.name ?? "").slice(0, 120);
	cache.set(userId, { name, at: Date.now() });
	if (cache.size > 5000) cache.delete(cache.keys().next().value!);
	return { userId, name };
}
