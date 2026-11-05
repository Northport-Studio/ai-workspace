import { eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { org, type runner } from "../db/schema/index.ts";

type RunnerRow = typeof runner.$inferSelect;

/**
 * Whether an org's plan includes an official runner: `pro` ones are for paid plans only. The one rule for placing a
 * workspace on an official runner and for running its apps there (official hosting, docs/hosting.md).
 */
export async function planIncludes(db: Db, orgId: string, r: Pick<RunnerRow, "scope" | "tier">): Promise<boolean> {
	if (r.scope !== "official" || r.tier !== "pro") return true;
	const [o] = await db.select({ plan: org.plan }).from(org).where(eq(org.id, orgId));
	return !!o && o.plan !== "free";
}

/** An official runner that runs customers' apps: hosting on, and not the public edge (which only forwards). */
export const officialHoster = (r: Pick<RunnerRow, "scope" | "hostingEnabled" | "hostingEdge">): boolean => r.scope === "official" && r.hostingEnabled && !r.hostingEdge;
