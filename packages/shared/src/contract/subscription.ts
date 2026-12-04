import { z } from "zod";

/** Why a person follows a thing: they made it, contribute to it (a project), were mentioned in it, or pressed Subscribe. */
export const SubscriptionReason = z.enum(["owner", "contributor", "mentioned", "subscribed"]).meta({ id: "SubscriptionReason" });
export type SubscriptionReason = z.infer<typeof SubscriptionReason>;

/** The kinds a person can follow: docs, tasks, cycles and projects. Conversations keep their own read state. */
export const SUBSCRIBABLE_KINDS = ["doc", "task", "cycle", "project"] as const;
export const isSubscribableKey = (key: string): boolean => (SUBSCRIBABLE_KINDS as readonly string[]).includes(key.slice(0, key.indexOf(":")));

/** One thing the caller follows, and whether something new is in it for them. */
export const UnreadItemDto = z
	.object({
		/** Its entity key: `doc:<id>`, `task:<id>`, `cycle:<id>`, `project:<containerId>`. */
		key: z.string(),
		/** Its name as search knows it ("T-12 Checkout copy", a doc's title); empty when it is not indexed yet. */
		title: z.string(),
		reason: SubscriptionReason,
		/** Changed by someone else (or by an agent) since the caller last opened it. */
		unread: z.boolean(),
		/** Mentions of the caller in it since they last opened it. */
		mentions: z.number().int(),
		/** When it last changed, if it ever did. */
		changedAt: z.string().nullable(),
	})
	.meta({ id: "UnreadItem" });
export type UnreadItemDto = z.infer<typeof UnreadItemDto>;

/** What the caller follows in a workspace (muted ones left out). */
export const UnreadDto = z.object({ items: z.array(UnreadItemDto) }).meta({ id: "Unread" });
export type UnreadDto = z.infer<typeof UnreadDto>;

/** A thing's subscription as the caller has it: Subscribe and Unsubscribe in its Linked panel. */
export const SubscriptionDto = z
	.object({
		key: z.string(),
		subscribed: z.boolean(),
		reason: SubscriptionReason.nullable(),
	})
	.meta({ id: "Subscription" });
export type SubscriptionDto = z.infer<typeof SubscriptionDto>;
