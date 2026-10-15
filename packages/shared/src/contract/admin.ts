import { z } from "zod";
import { Runner } from "./runner.ts";

export const AdminClaimState = z
	.object({
		/** No admin yet: a signed-in person can claim the instance. */
		open: z.boolean(),
		/** `code`: a code printed to the API's console; `button`: IGNORE_INITIAL_ADMIN lets the first person in. */
		method: z.enum(["code", "button"]),
		/** The caller is an instance admin. */
		isAdmin: z.boolean(),
		/** The caller is the instance owner. */
		isOwner: z.boolean(),
	})
	.meta({ id: "AdminClaimState" });

export const AdminOverview = z
	.object({
		users: z.number().int(),
		orgs: z.number().int(),
		workspaces: z.number().int(),
		runners: z.object({ online: z.number().int(), total: z.number().int(), pendingDevices: z.number().int() }),
		turnsLastDay: z.number().int(),
		openFeedback: z.number().int(),
		failedEmailsLastDay: z.number().int(),
	})
	.meta({ id: "AdminOverview" });

export const AdminOrg = z
	.object({
		id: z.string(),
		name: z.string(),
		slug: z.string(),
		members: z.number().int(),
		workspaces: z.number().int(),
		runners: z.number().int(),
		/** The plan's id and name, and the version the org bought. */
		plan: z.object({ id: z.string(), name: z.string(), version: z.number().int().nullable() }),
		/** On earlier terms of its plan: keeps its price and the better limits. */
		grandfathered: z.boolean(),
		createdAt: z.string(),
	})
	.meta({ id: "AdminOrg" });

export const AdminUser = z
	.object({
		id: z.string(),
		name: z.string(),
		email: z.string(),
		isAdmin: z.boolean(),
		/** The instance owner: always an admin, manages the other admins. */
		isOwner: z.boolean(),
		disabled: z.boolean(),
		/** Let in to early access (or never held back); false while the account waits for an admin. */
		approved: z.boolean(),
		sessions: z.number().int(),
		orgs: z.number().int(),
		createdAt: z.string(),
	})
	.meta({ id: "AdminUser" });

export const UpdateAdminUserBody = z
	.object({
		isAdmin: z.boolean().optional(),
		disabled: z.boolean().optional(),
		/** Let someone in to early access. Approval is not taken back; disable the account instead. */
		approved: z.literal(true).optional(),
	})
	.meta({ id: "UpdateAdminUserBody" });

export const AdminRunner = Runner.extend({ org: z.object({ id: z.string(), name: z.string() }).nullable() }).meta({ id: "AdminRunner" });

export const AiUsageGroup = z.enum(["org", "user", "provider", "model", "day"]);
export const AiUsageRow = z
	.object({ key: z.string(), label: z.string(), turns: z.number().int(), inputTokens: z.number(), outputTokens: z.number(), cacheReadTokens: z.number(), cacheWriteTokens: z.number(), costUsd: z.number().nullable(), errors: z.number().int() })
	.meta({ id: "AiUsageRow" });

export const EmailEventDto = z
	.object({ id: z.string(), to: z.string(), kind: z.string(), subject: z.string(), transport: z.string(), status: z.enum(["sent", "failed", "logged"]), error: z.string().nullable(), at: z.string() })
	.meta({ id: "EmailEvent" });

export const AuditEventDto = z
	.object({ id: z.string(), actor: z.object({ id: z.string(), name: z.string() }).nullable(), action: z.string(), targetKind: z.string().nullable(), targetId: z.string().nullable(), payload: z.record(z.string(), z.unknown()).nullable(), ip: z.string().nullable(), at: z.string() })
	.meta({ id: "AuditEvent" });

export const AdminSystem = z
	.object({
		version: z.string(),
		migrations: z.number().int(),
		email: z.object({ transport: z.string(), delivers: z.boolean() }),
		storage: z.object({ platformBucket: z.boolean() }),
		githubApp: z.boolean(),
		masterKey: z.enum(["env", "file"]),
		directTickets: z.boolean(),
		/** Early access: new accounts wait for an admin's approval (`signup.requiresApproval`). */
		signupRequiresApproval: z.boolean(),
		/** Plans limit organizations (`BILLING`, on unless `BILLING=0`); Stripe takes payments when its key is set, and the webhook secret lets it report them. */
		billing: z.object({ enabled: z.boolean(), stripeKey: z.boolean(), stripeWebhook: z.boolean() }),
	})
	.meta({ id: "AdminSystem" });

export const UpdateAdminSignupBody = z.object({ requiresApproval: z.boolean() }).meta({ id: "UpdateAdminSignupBody" });
