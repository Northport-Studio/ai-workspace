import { z } from "zod";

/**
 * Outside services a person or an organization connects with a key of their
 * own. Each provider is one entry in `INTEGRATIONS` here and one driver under
 * `apps/api/src/lib/integrations/`; nothing else in Yard names a provider.
 * Keys are sealed at rest and never returned.
 */
export const IntegrationProvider = z.enum(["mistral", "luma"]).meta({ id: "IntegrationProvider" });
export type IntegrationProvider = z.infer<typeof IntegrationProvider>;

/**
 * What a connected service can do in Yard. `agent.tools`: it reaches the
 * agents of a turn as its own MCP server, named after its id.
 */
export const IntegrationCapability = z
	.enum(["dictation", "generate.image", "generate.video", "edit.image", "edit.video", "agent.tools"])
	.meta({ id: "IntegrationCapability" });
export type IntegrationCapability = z.infer<typeof IntegrationCapability>;

/** Where a service shows up on Account → Integrations. */
export const IntegrationCategory = z.enum(["speech", "media", "context", "notify", "tools"]).meta({ id: "IntegrationCategory" });
export type IntegrationCategory = z.infer<typeof IntegrationCategory>;

export const INTEGRATION_CATEGORIES: Record<IntegrationCategory, string> = {
	speech: "Speech",
	media: "Images and video",
	context: "Context",
	notify: "Notifications",
	tools: "Agent tools",
};

/** Words for each capability, as the cards show them. */
export const CAPABILITY_LABELS: Record<IntegrationCapability, string> = {
	dictation: "dictation",
	"generate.image": "images",
	"generate.video": "video",
	"edit.image": "image edits",
	"edit.video": "video edits",
	"agent.tools": "agent tools",
};

export interface IntegrationInfo {
	id: IntegrationProvider;
	name: string;
	description: string;
	/** How it is connected. Only API keys today; OAuth services are planned. */
	auth: "apiKey";
	capabilities: IntegrationCapability[];
	category: IntegrationCategory;
	/** Where to get a key. */
	keyUrl: string;
	keyHint: string;
	/** The service's own documentation. */
	docsUrl: string;
}

export const INTEGRATIONS: readonly IntegrationInfo[] = [
	{
		id: "mistral",
		name: "Mistral",
		description: "Speech to text with Voxtral: dictation in the chat and in Create spec, in every browser.",
		auth: "apiKey",
		capabilities: ["dictation"],
		category: "speech",
		keyUrl: "https://console.mistral.ai/api-keys",
		keyHint: "An API key from La Plateforme",
		docsUrl: "https://docs.mistral.ai/capabilities/audio/",
	},
	{
		id: "luma",
		name: "Luma",
		description: "Images and video with Luma's agents API: generate from the canvas, and agents get a luma tool server.",
		auth: "apiKey",
		capabilities: ["generate.image", "edit.image", "generate.video", "agent.tools"],
		category: "media",
		keyUrl: "https://agents.lumalabs.ai",
		keyHint: "A Luma agents API key",
		docsUrl: "https://docs.agents.lumalabs.ai",
	},
];

export const integrationInfo = (provider: string): IntegrationInfo | undefined => INTEGRATIONS.find((info) => info.id === provider);

/** Services that would suit Yard and are not connectable yet ("Coming soon" on the integrations pages). */
export interface SuggestedIntegration {
	id: string;
	name: string;
	category: IntegrationCategory;
	description: string;
}

export const SUGGESTED_INTEGRATIONS: readonly SuggestedIntegration[] = [
	{ id: "elevenlabs", name: "ElevenLabs", category: "speech", description: "Other speech-to-text engines for dictation, and voice-over for videos." },
	{ id: "replicate", name: "Replicate / fal.ai", category: "media", description: "Other image and video models behind the same Generate menu." },
	{ id: "figma", name: "Figma", category: "context", description: "Frame links as live previews on the canvas, exported for agents." },
	{ id: "linear", name: "Linear / Jira", category: "context", description: "Issues and boards as canvas blocks, and issue tools for agents." },
	{ id: "notion", name: "Notion / Google Drive", category: "context", description: "Pasted documents fetched as context when an agent needs them." },
	{ id: "slack", name: "Slack / Discord", category: "notify", description: "A message when a project finishes or asks a question." },
	{ id: "sentry", name: "Sentry", category: "tools", description: "Turn an error into a project; agents query issues over MCP." },
	{ id: "context7", name: "Context7", category: "tools", description: "Up-to-date library documentation for agents." },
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
		/** Only when connecting: the service took the key but said something worth knowing (e.g. no balance left). */
		warning: z.string().optional(),
	})
	.meta({ id: "Integration" });
export type Integration = z.infer<typeof Integration>;

export const IntegrationList = z.object({ integrations: z.array(Integration) }).meta({ id: "IntegrationList" });

export const ConnectIntegrationBody = z.object({ apiKey: z.string().trim().min(8).max(400) }).meta({ id: "ConnectIntegrationBody" });

export const SttStatus = z
	.object({
		/** Server speech to text can be used: a dictation service key of the caller's, or of the organization given. */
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
