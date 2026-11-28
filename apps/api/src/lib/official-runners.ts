import type { runner } from "../db/schema/index.ts";

type RunnerRow = typeof runner.$inferSelect;


/** An official runner that runs customers' apps: hosting on, and not the public edge (which only forwards). */
export const officialHoster = (r: Pick<RunnerRow, "scope" | "hostingEnabled" | "hostingEdge">): boolean => r.scope === "official" && r.hostingEnabled && !r.hostingEdge;
