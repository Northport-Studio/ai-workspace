/**
 * Integrations (plan A §3.1): an org's `.yard/integrations/<name>/integration.yaml` (`yard/integration@1`), beside its
 * `script.ts` and `tests/`. An agent writes and tests it; automations call it by name. Secret values are never here,
 * only the names of the org's secrets it reads and the login it signs in with.
 */
import { z } from "zod";
import { ObjectOrigin } from "./bundle.ts";

export const INTEGRATION_SCHEMA = "yard/integration@1";

const Name = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "lower-case letters, digits and dashes");
const SecretName = z.string().regex(/^[A-Z_][A-Z0-9_]{0,127}$/, "upper-case letters, digits and _");

export const IntegrationBundle = z
	.object({
		schema: z.literal(INTEGRATION_SCHEMA),
		name: Name,
		title: z.string().trim().min(1).max(200),
		description: z.string().max(4000).optional(),
		version: z.number().int().min(1),
		/** The script, relative to the integration's folder. */
		entry: z
			.string()
			.max(200)
			.regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*\.(ts|js)$/)
			.refine((p) => !p.split("/").includes(".."), "inside the folder")
			.default("script.ts"),
		/** What it takes, by name: a short description each. */
		inputs: z.record(z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/), z.object({ type: z.enum(["string", "number", "boolean", "json"]), description: z.string().max(300).optional(), required: z.boolean().default(false) })).default({}),
		secrets: z.array(SecretName).max(32).default([]),
		/** A browser login of the vault (`vault_login` name). */
		login: z.string().max(120).nullable().optional(),
		/** The prompt it was built from. */
		prompt: z.string().max(8000).optional(),
		madeBy: ObjectOrigin.optional(),
	})
	.meta({ id: "yard/integration@1" });
export type IntegrationBundle = z.infer<typeof IntegrationBundle>;
