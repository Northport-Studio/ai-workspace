/**
 * Signing in again after a change of a mod (the prototype's `mod-change`, "Needs more access"): an approved draft that
 * asks each member for a key of their own it did not have, or a sign-in with more scopes, marks every member's keys
 * for that mod stale until they give it again ("Re-authorise mine"). Runs that need it wait and ask them.
 */
import { z } from "zod";

export const ModReauthAsk = z
	.object({
		/** The secret (`STRIPE_KEY`) or the OAuth provider (`atlassian`). */
		name: z.string(),
		kind: z.enum(["secret", "oauth"]),
		/** New OAuth scopes (`write:jira-work`); empty for a new key or a new sign-in. */
		scopes: z.array(z.string()),
		/** The setup step (1-based) that asks for a key; null for a sign-in (Connect on setup). */
		setupStep: z.number().int().nullable(),
	})
	.meta({ id: "ModReauthAsk" });
export type ModReauthAsk = z.infer<typeof ModReauthAsk>;

export const ModReauthDto = z
	.object({
		modId: z.string(),
		/** What the change asks members to give again; empty when nothing waits. */
		asks: z.array(ModReauthAsk),
		/** The asks the caller has not given yet: "Re-authorise mine" shows while this is not empty. */
		mine: z.array(z.string()),
		/** When the change was approved. */
		since: z.string().nullable(),
		/** Members who gave every ask, of the org's members. */
		done: z.number().int(),
		members: z.number().int(),
	})
	.meta({ id: "ModReauth" });
export type ModReauthDto = z.infer<typeof ModReauthDto>;

/** Home's Needs you: the mods on here waiting for the caller to sign in again. */
export const ModReauthList = z
	.object({ items: z.array(z.object({ modId: z.string(), name: z.string(), asks: z.array(z.string()), since: z.string() })) })
	.meta({ id: "ModReauthList" });
export type ModReauthList = z.infer<typeof ModReauthList>;
