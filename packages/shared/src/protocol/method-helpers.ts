/** Small schemas the runner method tables share. Internal to the protocol: not re-exported. */
import { z } from "zod";

export const Empty = z.object({});
export const OkResult = z.object({ ok: z.literal(true) });

/** A sheet id as it travels on the link (see `SheetId` in the canvas model): it becomes a directory name, `~/sheets/<id>/`. */
export const SheetRef = z.string().regex(/^sht_[0-9a-z]{26}$/);

/** A path from the workspace home, as a plan names it; a directory ends in `/`. Checked again by the runner's jail. */
export const PlanPath = z
	.string()
	.min(1)
	.max(500)
	.refine((p) => !p.startsWith("/") && !p.includes("\0") && !p.includes("\\") && p.replace(/\/$/, "").split("/").every((part) => part !== "" && part !== "." && part !== ".."), "must be a relative path inside the workspace");
