import { z } from "zod";
import { SealedSecret, SealedSecretCopy } from "./vault.ts";

/**
 * Outside services a person or an organization connects with a key of their
 * own. Mistral is the first (speech to text for dictation); the list is meant
 * to grow (see docs/roadmap.md → Integrations). Keys are sealed at rest and
 * never returned.
 */
export const IntegrationProvider = z.enum(["mistral"]).meta({ id: "IntegrationProvider" });
export type IntegrationProvider = z.infer<typeof IntegrationProvider>;

/** What an integration is used for in Yard. */
export const IntegrationUse = z.enum(["dictation"]).meta({ id: "IntegrationUse" });
export type IntegrationUse = z.infer<typeof IntegrationUse>;

export interface IntegrationInfo {
	id: IntegrationProvider;
	name: string;
	description: string;
	uses: IntegrationUse[];
	/** Where to get a key. */
	keyUrl: string;
	keyHint: string;
}

export const INTEGRATIONS: readonly IntegrationInfo[] = [
	{
		id: "mistral",
		name: "Mistral",
		description: "Speech to text with Voxtral: dictation in the chat and in Create spec, in every browser.",
		uses: ["dictation"],
		keyUrl: "https://console.mistral.ai/api-keys",
		keyHint: "An API key from La Plateforme",
	},
];

export const Integration = z
	.object({
		provider: IntegrationProvider,
		connected: z.boolean(),
		/** The last characters of the key, to recognise it; null when not connected. */
		hint: z.string().nullable(),
		connectedAt: z.string().nullable(),
		/** The key is stored but cannot be read (the master key changed): connect it again. */
		unreadable: z.boolean(),
	})
	.meta({ id: "Integration" });
export type Integration = z.infer<typeof Integration>;

export const IntegrationList = z.object({ integrations: z.array(Integration) }).meta({ id: "IntegrationList" });

export const ConnectIntegrationBody = z
	.object({
		/** From a client older than the vault. */
		apiKey: z.string().trim().min(8).max(400).optional(),
		/** An organization's key, sealed in the browser to its vault (decision 22). */
		sealed: SealedSecret.optional(),
		/** A person's own key, sealed for each vault of their organizations (`GET /v1/me/vaults`). */
		sealedCopies: z.array(SealedSecretCopy).min(1).max(50).optional(),
	})
	.meta({ id: "ConnectIntegrationBody" });

export const SttStatus = z
	.object({
		/** Server speech to text can be used: a Mistral key of the caller's, or of the organization given. */
		available: z.boolean(),
		source: z.enum(["account", "org"]).nullable(),
	})
	.meta({ id: "SttStatus" });
export type SttStatus = z.infer<typeof SttStatus>;

/** About 10 MB of audio: a few minutes of speech. */
export const STT_MAX_BASE64 = 14_000_000;

export const TranscribeBody = z
	.object({
		/** The recording, base64. */
		audio: z.string().min(1).max(STT_MAX_BASE64),
		/** What the browser recorded, e.g. `audio/webm;codecs=opus`. */
		mimeType: z.string().max(100).default("audio/webm"),
		/** An organization the caller belongs to: its key is used when the caller has none. */
		org: z.string().max(100).optional(),
	})
	.meta({ id: "TranscribeBody" });

export const Transcription = z.object({ text: z.string() }).meta({ id: "Transcription" });

// ---------------------------------------------------------------------------
// Integrations built by agents (plan A, A64): `.yard/integrations/<name>/` folders an agent writes and tests in a box.
// ---------------------------------------------------------------------------

/** How an integration's tests did: `writing` until a build left one, `flaky` when a retry passed what failed first. */
export const BuiltIntegrationTests = z.enum(["passing", "failing", "flaky", "writing", "untested"]).meta({ id: "BuiltIntegrationTests" });
export type BuiltIntegrationTests = z.infer<typeof BuiltIntegrationTests>;

export const BuiltIntegration = z
	.object({
		id: z.string(),
		name: z.string(),
		title: z.string(),
		projectId: z.string(),
		/** `.yard/integrations/<name>`, in the project's home. */
		path: z.string(),
		version: z.number().int(),
		prompt: z.string(),
		buildState: z.enum(["idle", "building", "failed"]),
		buildError: z.string().nullable(),
		tests: z.object({ state: BuiltIntegrationTests, total: z.number().int(), passed: z.number().int(), flaky: z.number().int(), testedAt: z.string().nullable() }),
		/** Secret names its manifest reads (never their values) and the vault login it signs in with. */
		secrets: z.array(z.string()),
		loginId: z.string().nullable(),
		createdBy: z.string().nullable(),
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "BuiltIntegration" });
export type BuiltIntegration = z.infer<typeof BuiltIntegration>;

export const BuiltIntegrationList = z.object({ integrations: z.array(BuiltIntegration) }).meta({ id: "BuiltIntegrationList" });
export type BuiltIntegrationList = z.infer<typeof BuiltIntegrationList>;

export const BuiltIntegrationDetail = BuiltIntegration.extend({ testsLog: z.string().nullable(), chatId: z.string().nullable() }).meta({ id: "BuiltIntegrationDetail" });
export type BuiltIntegrationDetail = z.infer<typeof BuiltIntegrationDetail>;

export const CreateBuiltIntegrationBody = z
	.object({
		/** The project whose box builds it and whose home keeps the folder. */
		project: z.string().min(1).max(100),
		name: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/, "lower-case letters, digits and dashes, starting with a letter"),
		title: z.string().trim().min(1).max(200),
		/** What it should do: the agent builds it from this. */
		prompt: z.string().trim().min(1).max(8000),
		agentId: z.string().max(64).optional(),
	})
	.meta({ id: "CreateBuiltIntegrationBody" });
export type CreateBuiltIntegrationBody = z.infer<typeof CreateBuiltIntegrationBody>;

/** Ask the agent to change (or fix) it; without a prompt it builds again from the one it has. */
export const BuildIntegrationBody = z.object({ prompt: z.string().trim().min(1).max(8000).optional(), agentId: z.string().max(64).optional() }).meta({ id: "BuildIntegrationBody" });
export type BuildIntegrationBody = z.infer<typeof BuildIntegrationBody>;

export const BuiltIntegrationVersion = z
	.object({ id: z.string(), number: z.number().int(), prompt: z.string(), testsTotal: z.number().int().nullable(), testsPassed: z.number().int().nullable(), createdBy: z.string().nullable(), createdAt: z.string() })
	.meta({ id: "BuiltIntegrationVersion" });
export type BuiltIntegrationVersion = z.infer<typeof BuiltIntegrationVersion>;

export const BuiltIntegrationVersions = z.object({ versions: z.array(BuiltIntegrationVersion) }).meta({ id: "BuiltIntegrationVersions" });
export type BuiltIntegrationVersions = z.infer<typeof BuiltIntegrationVersions>;
