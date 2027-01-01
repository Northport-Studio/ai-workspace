import { z } from "zod";

/** What a person can be told about (You → Notifications). */
export const NotificationEvent = z
	.enum(["mentioned", "assigned", "review_requested", "agent_input", "run_finished", "run_failed", "conflicts", "invite", "machine_offline", "low_space", "monitors", "billing", "security"])
	.meta({ id: "NotificationEvent" });
export type NotificationEvent = z.infer<typeof NotificationEvent>;

export const NotificationChannel = z.enum(["inbox", "email"]).meta({ id: "NotificationChannel" });
export type NotificationChannel = z.infer<typeof NotificationChannel>;

export const EmailDigest = z.enum(["off", "daily", "weekly"]).meta({ id: "EmailDigest" });
export type EmailDigest = z.infer<typeof EmailDigest>;

export const NotificationPrefRow = z
	.object({
		event: NotificationEvent,
		label: z.string(),
		/** Null: this event has no such channel (security notices always reach the Inbox). */
		inbox: z.boolean().nullable(),
		email: z.boolean().nullable(),
	})
	.meta({ id: "NotificationPrefRow" });
export type NotificationPrefRow = z.infer<typeof NotificationPrefRow>;

export const NotificationPrefs = z.object({ events: z.array(NotificationPrefRow), digest: EmailDigest }).meta({ id: "NotificationPrefs" });
export type NotificationPrefs = z.infer<typeof NotificationPrefs>;

export const UpdateNotificationPrefsBody = z
	.object({
		set: z.array(z.object({ event: NotificationEvent, channel: NotificationChannel, enabled: z.boolean() })).max(40),
		digest: EmailDigest,
		/** Every optional email off at once (the Inbox keeps them). */
		unsubscribeAll: z.literal(true),
	})
	.partial()
	.meta({ id: "UpdateNotificationPrefsBody" });
