/** A mod's secrets, OAuth accounts and webhooks (plan 04, step 2). */
import { z } from "zod";
import { SealedSecret } from "./vault.ts";
import { MOD_SCOPES, ModProblem, ModSetupAnswer, ModSetupStep, WEBHOOK_VERIFY } from "./mod-manifest.ts";

// --- step 2 (plan 04): secrets, webhooks, sync, Report broken, packages on GitHub --------------------------------

export const MOD_SECRET_SCOPES = ["org", "person", "member-optional"] as const;
export type ModSecretScope = (typeof MOD_SECRET_SCOPES)[number];

/** A secret a mod lists under `needs`, and whether it is set: for the org, for the caller. Never its value. */
export const ModSecretStatus = z
	.object({
		name: z.string(),
		scope: z.enum(MOD_SECRET_SCOPES),
		forOrg: z.boolean(),
		forMe: z.boolean(),
		/** Whether a run by the caller has a value: their own, or (org, member-optional) the org's. */
		ready: z.boolean(),
		/** The setup step (1-based) that asks for it. */
		setupStep: z.number().int().nullable(),
	})
	.meta({ id: "ModSecretStatus" });
export type ModSecretStatus = z.infer<typeof ModSecretStatus>;

export const ModOAuthStatus = z
	.object({
		provider: z.string(),
		label: z.string(),
		scope: z.enum(["person", "org"]),
		/** Connected for the org (org scope) or the caller (person scope). */
		connected: z.boolean(),
		/** When the token runs out (it is refreshed then, when the provider gave a refresh token). */
		expiresAt: z.string().nullable(),
		/** The caller may connect it (an org token needs an admin). */
		canConnect: z.boolean(),
	})
	.meta({ id: "ModOAuthStatus" });
export type ModOAuthStatus = z.infer<typeof ModOAuthStatus>;
/** `next`: the web path to come back to (the mod's setup page when absent); `project`: the project of a `.yard/mods` mod. */
export const StartModOAuth = z.object({ next: z.string().max(500).optional(), project: z.string().max(80).optional() });
export const ModOAuthStart = z.object({ url: z.string() }).meta({ id: "ModOAuthStart" });

export const ModSetupDto = z
	.object({
		steps: z.array(ModSetupStep),
		secrets: z.array(ModSecretStatus),
		networks: z.array(z.string()),
		/** `waiting, rate limited until …`: an ISO time, or null. */
		rateLimitedUntil: z.string().nullable(),
		problems: z.array(ModProblem),
		/** Its OAuth providers and whether the caller's runs have a token. */
		oauth: z.array(ModOAuthStatus).default([]),
		/** What the field and mapping steps keep, by their `key` (absent when not answered yet). */
		answers: z.record(z.string(), ModSetupAnswer).optional(),
		/**
		 * Its guarded needs (`isGuardedNeed`) and those an org admin allowed; null for Yard's own mods and mods that ask
		 * for none. Until allowed, the mod runs as if it had not asked for them.
		 */
		consent: z.object({ needs: z.array(z.string()), allowed: z.array(z.string()) }).nullable().optional(),
	})
	.meta({ id: "ModSetup" });

export const PutModConsent = z.object({ allow: z.boolean() }).meta({ id: "PutModConsent" });
export type ModSetupDto = z.infer<typeof ModSetupDto>;

export const PutModSecret = z.object({ scope: z.enum(["org", "person"]), sealed: SealedSecret.optional(), value: z.string().max(10_000).optional() });

export const ModWebhookDto = z
	.object({
		id: z.string(),
		system: z.string(),
		/** The address to paste into the service. */
		url: z.string(),
		verify: z.enum(WEBHOOK_VERIFY),
		header: z.string().nullable(),
		hasSecret: z.boolean(),
		/** Where it delivers: the install it belongs to. */
		scope: z.enum(MOD_SCOPES),
		lastAt: z.string().nullable(),
		failCount: z.number().int(),
		lastError: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "ModWebhook" });
export type ModWebhookDto = z.infer<typeof ModWebhookDto>;

export const CreateModWebhook = z.object({
	system: z.string().max(120),
	scope: z.enum(["org", "workspace", "user"]).default("workspace"),
	/** A signing secret the service made (Stripe's `whsec_…`); Yard makes one when none is given. */
	secret: z.string().min(8).max(500).optional(),
});
/** A new webhook, or one with a new secret: the secret is shown this once. */
export const ModWebhookCreated = z.object({ webhook: ModWebhookDto, secret: z.string().nullable() }).meta({ id: "ModWebhookCreated" });
export type ModWebhookCreated = z.infer<typeof ModWebhookCreated>;

export const ModWebhookEvent = z
	.object({
		id: z.string(),
		at: z.string(),
		status: z.enum(["pending", "done", "failed", "dead"]),
		attempts: z.number().int(),
		error: z.string().nullable(),
		size: z.number().int(),
		/** The first 2 kB, for the Webhooks tab. */
		preview: z.string(),
		runId: z.string().nullable(),
	})
	.meta({ id: "ModWebhookEvent" });
export type ModWebhookEvent = z.infer<typeof ModWebhookEvent>;
export const ModWebhookList = z.object({ webhooks: z.array(ModWebhookDto) }).meta({ id: "ModWebhookList" });
export const RotateModWebhook = z.object({ secret: z.string().min(8).max(500).optional() });
export const ModWebhookEvents = z.object({ events: z.array(ModWebhookEvent) }).meta({ id: "ModWebhookEvents" });
