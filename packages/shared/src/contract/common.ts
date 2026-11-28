import { z } from "zod";

export const Id = z.string().min(5).max(64);
export const Timestamp = z.string().datetime({ offset: true });
export const Ok = z.object({ ok: z.literal(true) }).meta({ id: "Ok" });

export const Health = z
	.object({
		ok: z.boolean(),
		version: z.string(),
		time: Timestamp,
		/** The web app of this instance (`PUBLIC_WEB_URL`): where the desktop app and the CLI send people. */
		webUrl: z.string().optional(),
	})
	.meta({ id: "Health" });
export type Health = z.infer<typeof Health>;
