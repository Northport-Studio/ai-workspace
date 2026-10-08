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

// ── Generation jobs ───────────────────────────────────────────────────

/** What a media service is asked to make. Edits start from an image or video of the canvas (`source`). */
export const IntegrationJobType = z.enum(["image", "image_edit", "video", "video_edit", "video_reframe"]).meta({ id: "IntegrationJobType" });
export type IntegrationJobType = z.infer<typeof IntegrationJobType>;

/** The capability a job type needs from its provider. */
export const JOB_CAPABILITY: Record<IntegrationJobType, IntegrationCapability> = {
	image: "generate.image",
	image_edit: "edit.image",
	video: "generate.video",
	video_edit: "edit.video",
	video_reframe: "edit.video",
};

export const IntegrationJobState = z.enum(["queued", "running", "placing", "done", "failed"]).meta({ id: "IntegrationJobState" });
export type IntegrationJobState = z.infer<typeof IntegrationJobState>;

/** A file of the canvas's directory a job reads (a reference image, a start frame): relative, under `uploads/`, never `..`. */
export const JobInputPath = z
	.string()
	.max(400)
	.refine((p) => p.startsWith("uploads/") && !p.includes("\\") && !p.includes("\0") && p.split("/").every((part) => part !== "" && part !== "." && part !== ".."), "must be a file under uploads/");

/** What to make, in Yard's words; each provider's driver maps it to its own API and refuses what it cannot do. */
export const IntegrationJobInput = z.object({
	type: IntegrationJobType,
	prompt: z.string().trim().min(1).max(6000),
	/** The provider's model id; its default when left out. */
	model: z.string().regex(/^[A-Za-z0-9._-]{1,60}$/).optional(),
	aspectRatio: z.string().regex(/^\d{1,2}:\d{1,2}$/).optional(),
	resolution: z.enum(["360p", "540p", "720p", "1080p"]).optional(),
	durationS: z.union([z.literal(5), z.literal(10)]).optional(),
	loop: z.boolean().optional(),
	/** Reference images. */
	refs: z.array(JobInputPath).max(9).optional(),
	/** The image or video an edit starts from. */
	source: JobInputPath.optional(),
	startFrame: JobInputPath.optional(),
	endFrame: JobInputPath.optional(),
});
export type IntegrationJobInput = z.infer<typeof IntegrationJobInput>;

export const StartIntegrationJobBody = IntegrationJobInput.extend({
	/** The project whose canvas gets the result (its slug); the workspace canvas when left out. */
	container: z.string().max(100).optional(),
	/** A sheet of the workspace canvas, by id. */
	sheet: z.string().max(100).optional(),
	/** A block the result is placed next to. */
	near: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
}).meta({ id: "StartIntegrationJobBody" });
export type StartIntegrationJobBody = z.infer<typeof StartIntegrationJobBody>;

export const IntegrationJob = z
	.object({
		id: z.string(),
		provider: IntegrationProvider,
		type: IntegrationJobType,
		state: IntegrationJobState,
		prompt: z.string(),
		options: IntegrationJobInput.omit({ type: true, prompt: true }),
		container: z.string().nullable(),
		sheet: z.string().nullable(),
		/** Where the results were saved, in the canvas's directory. */
		files: z.array(z.string()),
		/** The canvas blocks: the placeholder while it runs, then the results. */
		blockIds: z.array(z.string()),
		error: z.string().nullable(),
		createdAt: z.string(),
		updatedAt: z.string(),
	})
	.meta({ id: "IntegrationJob" });
export type IntegrationJob = z.infer<typeof IntegrationJob>;

export const IntegrationJobList = z.object({ jobs: z.array(IntegrationJob) }).meta({ id: "IntegrationJobList" });

// ── MCP servers for agents ────────────────────────────────────────────

/** An MCP server's name: how agents see it (`mcp__<name>__<tool>` in Claude). `yard` and the integrations' ids are taken. */
export const McpServerName = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/, "lower-case letters, digits, - and _, starting with a letter");
/** An HTTP header a server is sent, e.g. `Authorization`. */
export const McpHeaderName = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
/** An environment variable a stdio server is started with. */
export const McpEnvName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/);

export const RESERVED_MCP_NAMES: readonly string[] = ["yard", ...INTEGRATIONS.map((info) => info.id)];

/** A secret of a server: never its value, only that it is set and how it ends. */
export const SecretRef = z.object({ set: z.literal(true), hint: z.string() }).meta({ id: "SecretRef" });

export const McpServer = z
	.object({
		id: z.string(),
		name: McpServerName,
		transport: z.enum(["http", "stdio"]),
		url: z.string().nullable(),
		command: z.string().nullable(),
		args: z.array(z.string()),
		headers: z.record(z.string(), SecretRef),
		env: z.record(z.string(), SecretRef),
		enabled: z.boolean(),
		scope: z.enum(["org", "user"]),
		createdAt: z.string(),
	})
	.meta({ id: "McpServer" });
export type McpServer = z.infer<typeof McpServer>;

export const McpServerList = z
	.object({
		servers: z.array(McpServer),
		/** Agents that cannot be given MCP servers: their turns run without them. */
		unsupportedAgents: z.array(z.string()),
	})
	.meta({ id: "McpServerList" });

const secretValues = <K extends z.ZodType<string>>(key: K) => z.record(key, z.string().max(4000).nullable());

/**
 * A server to add. Header and environment values are secrets: sealed, never shown again. In an update a value
 * replaces the one stored, `null` removes it, and a name left out keeps it.
 */
export const CreateMcpServerBody = z
	.object({
		name: McpServerName,
		transport: z.enum(["http", "stdio"]),
		url: z.string().url().max(2000).optional(),
		command: z.string().trim().min(1).max(400).optional(),
		args: z.array(z.string().max(1000)).max(40).default([]),
		headers: secretValues(McpHeaderName).default({}),
		env: secretValues(McpEnvName).default({}),
		enabled: z.boolean().default(true),
	})
	.refine((b) => (b.transport === "http" ? !!b.url && /^https?:\/\//.test(b.url) : !!b.command), "an HTTP server needs an http(s) URL, a stdio server a command")
	.meta({ id: "CreateMcpServerBody" });

export const UpdateMcpServerBody = z
	.object({
		url: z.string().url().max(2000).optional(),
		command: z.string().trim().min(1).max(400).optional(),
		args: z.array(z.string().max(1000)).max(40).optional(),
		headers: secretValues(McpHeaderName).optional(),
		env: secretValues(McpEnvName).optional(),
		enabled: z.boolean().optional(),
	})
	.meta({ id: "UpdateMcpServerBody" });

export const McpTestResult = z
	.object({
		ok: z.boolean(),
		tools: z.array(z.object({ name: z.string(), description: z.string() })),
		error: z.string().nullable(),
	})
	.meta({ id: "McpTestResult" });
export type McpTestResult = z.infer<typeof McpTestResult>;
