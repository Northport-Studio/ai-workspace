/**
 * The login vault (plan D, DM39): sign-ins a flow's browser or HTTP step uses (`logins: [lgn_…]` in `flow.yaml`).
 * The session (a cookie jar, and a password only when re-login needs one) is sealed to the org's vault as
 * `login:<lgn_id>`; the API keeps only what is listed here. A `.flow` bundle and its state name only `lgn_` ids.
 */
import { z } from "zod";
import { LoginId } from "../objects/flow.ts";

export const LOGIN_SEALED_PREFIX = "login:";
export const loginSealedName = (id: string): string => `${LOGIN_SEALED_PREFIX}${id}`;
export const LOGIN_RETAIN_DAYS = 90;

export const LoginState = z.enum(["ok", "expired", "needs_login"]).meta({ id: "LoginState" });
export type LoginState = z.infer<typeof LoginState>;

export const LoginDomain = z
	.string()
	.trim()
	.toLowerCase()
	.min(1)
	.max(253)
	.regex(/^(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/, "a host name, like app.example.com");

export const LoginVaultEntry = z
	.object({
		id: LoginId,
		projectId: z.string().nullable(),
		domain: z.string(),
		label: z.string().nullable(),
		state: LoginState,
		/** A session is stored (sealed); false until the first sign-in. */
		hasSession: z.boolean(),
		expiresAt: z.string().nullable(),
		lastLoginAt: z.string().nullable(),
		retainDays: z.number().int(),
		/** The automations (`obj_…`) whose flow uses it. */
		usedBy: z.array(z.string()),
		createdAt: z.string(),
	})
	.meta({ id: "LoginVaultEntry" });
export type LoginVaultEntry = z.infer<typeof LoginVaultEntry>;

export const LoginVaultList = z.object({ logins: z.array(LoginVaultEntry) }).meta({ id: "LoginVaultList" });

/** A sealed session as a client seals it to the vault (`{ id: <sealed id>, sealed: <envelope> }`). */
const SealedInput = z.object({ id: z.string().min(1).max(64), sealed: z.string().min(1).max(512 * 1024) });

export const CreateLoginBody = z
	.object({
		domain: LoginDomain,
		label: z.string().trim().max(120).optional(),
		/** A project's own login; org-wide when left out. */
		project: z.string().max(64).optional(),
		retainDays: z.number().int().min(1).max(3650).default(LOGIN_RETAIN_DAYS),
		/** The signed-in session, sealed by the client; without it the login waits for "Re-login". */
		sealed: SealedInput.optional(),
		expiresAt: z.iso.datetime().optional(),
	})
	.meta({ id: "CreateLoginBody" });
export type CreateLoginBody = z.infer<typeof CreateLoginBody>;

/** Re-login: a new signed-in session for a login, sealed by the client; it replaces the stored one. */
export const LoginSessionBody = z.object({ sealed: SealedInput, expiresAt: z.iso.datetime().optional() }).meta({ id: "LoginSessionBody" });
export type LoginSessionBody = z.infer<typeof LoginSessionBody>;
