/**
 * Monitor alert channels (email, webhook, Slack, Discord) and the alert log (docs/public/features/monitors.md).
 * Re-exported by `monitors.ts`.
 */
import { z } from "zod";
import { SealedSecret } from "./vault.ts";

export const AlertChannelKind = z.enum(["email", "webhook", "slack", "discord"]).meta({ id: "AlertChannelKind" });
export type AlertChannelKind = z.infer<typeof AlertChannelKind>;

export const AlertChannel = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		kind: AlertChannelKind,
		name: z.string(),
		/** Host of the webhook, or the email address; a webhook's URL is sealed. */
		target: z.string().nullable(),
		enabled: z.boolean(),
		createdAt: z.string(),
	})
	.meta({ id: "AlertChannel" });
export type AlertChannel = z.infer<typeof AlertChannel>;
export const AlertChannelList = z.object({ channels: z.array(AlertChannel) }).meta({ id: "AlertChannelList" });

/** Slack and Discord get their own payload; anything else gets Yard's JSON. */
export function detectChannelKind(url: string): AlertChannelKind {
	try {
		const host = new URL(url).hostname.toLowerCase();
		if (host === "hooks.slack.com" || host.endsWith(".slack.com")) return "slack";
		if (host === "discord.com" || host.endsWith(".discord.com") || host === "discordapp.com" || host.endsWith(".discordapp.com")) return "discord";
	} catch {
		// not a URL: the route refuses it
	}
	return "webhook";
}

export const CreateAlertChannelBody = z
	.object({
		name: z.string().trim().min(1).max(100),
		kind: AlertChannelKind.optional(),
		/** For webhook, Slack and Discord, from a client older than the vault; the kind is detected from the URL when not given. */
		url: z.string().url().max(2000).optional(),
		/** The webhook URL sealed in the browser to the org vault (decision 22), with `kind` and its `host` beside it. */
		sealedUrl: SealedSecret.optional(),
		/** The webhook's host (what the channel shows); a runner refuses a sealed URL that points elsewhere. */
		host: z.string().trim().min(1).max(300).optional(),
		/** For email: one address that gets every alert (people with access get them in-app and by email anyway). */
		address: z.string().email().max(320).optional(),
	})
	.meta({ id: "CreateAlertChannelBody" });
export const PatchAlertChannelBody = z.object({ name: z.string().trim().min(1).max(100).optional(), enabled: z.boolean().optional() }).meta({ id: "PatchAlertChannelBody" });

export const MonitorAlertEvent = z
	.enum(["failing", "recovered", "late", "failed", "stuck", "slow", "runner_offline", "runner_online"])
	.meta({ id: "MonitorAlertEvent" });
export type MonitorAlertEvent = z.infer<typeof MonitorAlertEvent>;

export const MonitorAlert = z
	.object({
		id: z.string(),
		workspaceId: z.string(),
		monitorKind: z.enum(["flow", "cron", "runner"]),
		monitorId: z.string(),
		monitorName: z.string(),
		event: MonitorAlertEvent,
		message: z.string(),
		createdAt: z.string(),
	})
	.meta({ id: "MonitorAlert" });
export type MonitorAlert = z.infer<typeof MonitorAlert>;
export const MonitorAlertList = z.object({ alerts: z.array(MonitorAlert) }).meta({ id: "MonitorAlertList" });
