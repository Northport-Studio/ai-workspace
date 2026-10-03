import { z } from "zod";

export const ApiKeyScope = z.enum(["read", "write", "runners", "admin"]);
export type ApiKeyScope = z.infer<typeof ApiKeyScope>;

export const ApiKey = z
	.object({
		id: z.string(),
		kind: z.enum(["user", "org"]),
		name: z.string(),
		/** The start of the secret, e.g. `yard_pk_3f9a1c`, to recognise a key by. */
		prefix: z.string(),
		scopes: z.array(ApiKeyScope),
		/** Org keys: the highest org role the key acts with. */
		role: z.enum(["admin", "member"]).nullable(),
		createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		createdAt: z.string(),
		expiresAt: z.string().nullable(),
		lastUsedAt: z.string().nullable(),
		lastUsedIp: z.string().nullable(),
		/** After a rotation, until when the previous secret still works. */
		previousExpiresAt: z.string().nullable(),
	})
	.meta({ id: "ApiKey" });
export type ApiKey = z.infer<typeof ApiKey>;

export const CreateApiKeyBody = z
	.object({
		name: z.string().trim().min(1).max(80),
		scopes: z.array(ApiKeyScope).min(1),
		/** Days until the key stops working; none means it does not expire. */
		expiresInDays: z.number().int().min(1).max(3650).optional(),
		/** Org keys only. */
		role: z.enum(["admin", "member"]).default("member"),
	})
	.meta({ id: "CreateApiKeyBody" });
export type CreateApiKeyBody = z.input<typeof CreateApiKeyBody>;

/** The secret is in this answer and nowhere else, ever. */
export const CreatedApiKey = z.object({ key: ApiKey, secret: z.string() }).meta({ id: "CreatedApiKey" });
export type CreatedApiKey = z.infer<typeof CreatedApiKey>;

export const RotateApiKeyBody = z
	.object({
		/** How long the replaced secret keeps working, so whatever uses it can be updated. */
		graceHours: z.number().int().min(0).max(24 * 30).default(24),
	})
	.meta({ id: "RotateApiKeyBody" });

export const CliLoginStartBody = z
	.object({
		hostname: z.string().trim().min(1).max(120),
		scopes: z.array(ApiKeyScope).min(1).default(["read", "write"]),
	})
	.meta({ id: "CliLoginStartBody" });

export const CliLoginStart = z
	.object({
		/** Shown in the terminal and typed (or confirmed) in the browser: `XXXX-XXXX`. */
		code: z.string(),
		/** Kept by the CLI to poll with. */
		deviceToken: z.string(),
		verifyUrl: z.string(),
		/** Seconds between polls. */
		interval: z.number().int(),
		expiresAt: z.string(),
	})
	.meta({ id: "CliLoginStart" });

export const CliLoginPoll = z
	.object({
		status: z.enum(["pending", "approved", "denied", "expired"]),
		/** Only in the first answer after approval. */
		key: z.string().optional(),
		keyId: z.string().optional(),
	})
	.meta({ id: "CliLoginPoll" });

export const CliLoginRequest = z
	.object({ code: z.string(), hostname: z.string(), scopes: z.array(ApiKeyScope), status: z.enum(["pending", "approved", "denied", "expired"]), expiresAt: z.string() })
	.meta({ id: "CliLoginRequest" });
