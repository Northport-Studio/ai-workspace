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
