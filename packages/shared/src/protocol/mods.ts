/**
 * Link methods for mods step 3 (plan 16): a mod's `script` step, and the token side of its OAuth. Runners from
 * `MODS_STEP3_RUNNER_VERSION`. `mods.http` (step 2) stays in `methods.ts`.
 */
import { z } from "zod";
import { defineMethod } from "./link.ts";
import { SealedValue, SealTarget } from "./vault.ts";

/** The first runner version with `mods.script` and `mods.oauth`. */
export const MODS_STEP3_RUNNER_VERSION = "0.64.0";
/**
 * The first runner version whose script jobs reach the network only through its egress proxy (`allow`). The API runs
 * no script step with network access on an older one.
 */
export const MODS_EGRESS_RUNNER_VERSION = "0.66.0";
/**
 * The first runner version whose script jobs have only the mod's `cli:` tools on PATH (`clis`). The API runs no
 * script step of a mod that lists one on an older computer, which would give it the box's whole PATH.
 */
export const MODS_CLI_RUNNER_VERSION = "0.67.0";

const Secrets = {
	/** Secret values sealed to the org vault: opened on the computer, never written down. */
	sealedSecrets: z.record(z.string(), SealedValue),
	/** Values of secrets kept before the vault was sealed (still per call, never on disk). */
	plainSecrets: z.record(z.string(), z.string()),
};

/** A token the computer got: sealed for the vault the API named, or (an org without a vault) the value. */
export const ModOAuthTokenValue = z.union([z.object({ id: z.string(), sealed: z.string() }), z.object({ value: z.string() })]);
export type ModOAuthTokenValue = z.infer<typeof ModOAuthTokenValue>;

export const modsMethods = {
	/**
	 * A mod's `script` step: a fresh job in the workspace's box (`docker run --rm`, its own `/tmp`). The mod's files are
	 * written to a folder there, then `bun <run>` gets `input` on stdin and its stdout is the answer. `⟦yard-secret:NAME⟧`
	 * tokens in `input` are filled just before it starts, and masked in what comes back. Without `network` the job has
	 * none at all. With it, the job's way out is the computer's egress proxy (HTTP_PROXY, HTTPS_PROXY, ALL_PROXY), which
	 * lets through only the hosts in `allow` (the mod's `network:` needs); on Docker the job has no other way out.
	 */
	"mods.script": defineMethod(
		z.object({
			workspaceId: z.string(),
			modId: z.string(),
			files: z.record(z.string().max(200), z.string().max(256_000)),
			run: z.string().max(200),
			input: z.string().max(1_000_000),
			...Secrets,
			network: z.boolean(),
			/** The hosts the proxy lets through (`hostAllowed` patterns). Missing (an older API) with `network`: none. */
			allow: z.array(z.string().max(300)).max(100).optional(),
			/** Private addresses may be reached by a listed name (not an official computer). Never the metadata address. */
			allowPrivate: z.boolean().optional(),
			/**
			 * The command-line tools the mod lists (`cli: stripe`): the only commands on the script's PATH. Missing (an
			 * older API): none.
			 */
			clis: z.array(z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/)).max(50).optional(),
			timeoutMs: z.number().int().min(1000).max(120_000),
			maxBytes: z.number().int().min(1).max(5_000_000),
		}),
		z.object({ code: z.number().int(), stdout: z.string(), stderr: z.string(), truncated: z.boolean(), timedOut: z.boolean(), ms: z.number().int() }),
	),
	/**
	 * The computer's side of a mod's OAuth. `authorize` fills the client id (a mod secret) into the provider's address.
	 * `token` posts the form (a code, or a refresh token) to the token address, only to that host; the tokens in the
	 * answer are sealed for `sealTo` here, so the API never sees them, or come back as values for an org without a vault.
	 */
	"mods.oauth": defineMethod(
		z.discriminatedUnion("op", [
			z.object({ op: z.literal("authorize"), workspaceId: z.string(), modId: z.string(), url: z.string().max(4000), ...Secrets }),
			z.object({
				op: z.literal("token"),
				workspaceId: z.string(),
				modId: z.string(),
				url: z.string().max(2000),
				form: z.record(z.string(), z.string().max(8000)),
				...Secrets,
				allowPrivate: z.boolean(),
				sealTo: SealTarget.nullable(),
				timeoutMs: z.number().int().min(1000).max(60_000),
			}),
		]),
		z.object({
			url: z.string().optional(),
			access: ModOAuthTokenValue.nullable().optional(),
			refresh: ModOAuthTokenValue.nullable().optional(),
			expiresIn: z.number().nullable().optional(),
			/** The provider's error (`invalid_grant`) when it refused, with its description. */
			error: z.string().nullable().optional(),
		}),
	),
};
