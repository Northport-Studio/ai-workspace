import { z } from "zod";

/**
 * Mods (docs/public/mods/): a folder with a `mod.json` that adds kinds, views, actions, systems and agent rules to a
 * workspace. Step 1 (plan 3): By Yard and local mods, turned on for a person, a project or the org, changed only by
 * reviewed drafts. These are the manifest and the wire shapes of `/v1/workspaces/{ws}/mods`.
 */

export const MOD_ID = /^[a-z][a-z0-9-]{1,39}$/;
const ModId = z.string().regex(MOD_ID, "a mod id: lowercase letters, digits and dashes, 2–40 long");
/** A path inside the mod's folder: relative, no `..`, no hidden files but `.yard`-free. */
const ModPath = z
	.string()
	.min(1)
	.max(200)
	.regex(/^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9_./-]+$/, "a relative path inside the mod");

export const MOD_SCOPES = ["org", "workspace", "project", "user"] as const;
export type ModScope = (typeof MOD_SCOPES)[number];
export const KV_SCOPES = ["member", "project", "org"] as const;

/** One step of an action or system (`actions/*.yaml`, `systems/*.yaml`). Strings are `{{ }}`-bound from the run's scope. */
export const ModStep = z.discriminatedUnion("type", [
	/** Entities from the store: the same query a view uses. */
	z.object({ type: z.literal("query"), id: z.string().max(40).optional(), kind: z.string().max(120).optional(), where: z.record(z.string(), z.unknown()).optional(), limit: z.number().int().min(1).max(200).optional() }),
	/** A new entity of one of the mod's kinds (or a core one it needs). */
	z.object({ type: z.literal("create"), id: z.string().max(40).optional(), kind: z.string().max(120), components: z.record(z.string(), z.unknown()) }),
	/** Set components of an entity. */
	z.object({ type: z.literal("set"), id: z.string().max(40).optional(), entity: z.string().max(300), components: z.record(z.string(), z.unknown()) }),
	z.object({ type: z.literal("delete"), id: z.string().max(40).optional(), entity: z.string().max(300) }),
	/** The mod's key–value cache. */
	z.object({ type: z.literal("kv"), id: z.string().max(40).optional(), op: z.enum(["get", "set", "delete"]), key: z.string().max(200), scope: z.enum(KV_SCOPES).default("member"), value: z.unknown().optional(), ttl: z.number().int().min(1).max(31_536_000).optional() }),
	/** Another action, its own mod's or one it needs. */
	z.object({ type: z.literal("call"), id: z.string().max(40).optional(), action: z.string().max(200), with: z.record(z.string(), z.unknown()).optional() }),
	/** Stops the run until a person approves (shown as a card; the person who started it answers in step 1). */
	z.object({ type: z.literal("ask"), id: z.string().max(40).optional(), text: z.string().max(500) }),
	/** The answer of the action: what a view or an agent gets back. */
	z.object({ type: z.literal("return"), id: z.string().max(40).optional(), value: z.unknown() }),
	/** An outside call: only to hosts the mod lists under `needs` (`network: …`). Runs in step 2 (plan 4). */
	z.object({ type: z.literal("http"), id: z.string().max(40).optional(), method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"), url: z.string().max(2000), headers: z.record(z.string(), z.string()).optional(), body: z.unknown().optional() }),
	/** A Bun script from the mod's folder, run in the workspace's mods box: 0 tokens. */
	z.object({ type: z.literal("script"), id: z.string().max(40).optional(), run: ModPath, with: z.record(z.string(), z.unknown()).optional() }),
	/** One turn of an agent, only where a step says so; its tokens are counted on the run. */
	z.object({ type: z.literal("ai"), id: z.string().max(40).optional(), prompt: z.string().max(8000), agent: z.string().max(80).optional() }),
]);
export type ModStep = z.infer<typeof ModStep>;

export const ModStepsFile = z.object({ steps: z.array(ModStep).min(1).max(50) });

export const ModActionDef = z.object({
	label: z.string().max(80).optional(),
	description: z.string().max(500).optional(),
	/** The kind it works on: it shows in that kind's menus and ⌘K when one is picked. */
	for: z.string().max(120).optional(),
	/** Its inputs, for the form, the agent tool and ⌘K. */
	params: z.record(z.string().regex(/^[a-z][a-zA-Z0-9_]*$/), z.object({ type: z.enum(["text", "number", "bool", "entity", "entities", "choice"]).default("text"), required: z.boolean().default(false), options: z.array(z.string()).optional(), description: z.string().max(200).optional() })).default({}),
	steps: ModPath,
	/** It changes data or spends money: asks first, every time. */
	write: z.boolean().default(false),
	/** Agents may call it as a tool (`yard mod run`). Default: yes. */
	tool: z.boolean().default(true),
});
export type ModActionDef = z.infer<typeof ModActionDef>;

export const ModSystemDef = z.object({
	reads: z.array(z.string().max(120)).default([]),
	/** `webhook`, `every 10 min`, `entity.changed:<kind>`. Triggers other than manual run in step 2. */
	on: z.array(z.string().max(80)).default([]),
	steps: ModPath,
});

export const ModManifest = z
	.object({
		id: ModId,
		name: z.string().min(1).max(60),
		version: z.string().regex(/^\d+\.\d+\.\d+$/, "a version: 1.2.3"),
		description: z.string().max(300).default(""),
		/** `yard` for By Yard mods; a person's or org's name otherwise. */
		by: z.string().max(60).default("you"),
		icon: z.string().max(40).optional(),
		yard: z.string().max(20).optional(),
		/** Kinds it adds, with the components each has. */
		entities: z.record(z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/, "a mod kind: <mod>.<name>"), z.array(z.string().max(120))).default({}),
		components: z.record(z.string(), ModPath).default({}),
		systems: z.record(z.string(), ModSystemDef).default({}),
		actions: z.record(z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-.]*$/, "an action: <mod>.<name>"), ModActionDef).default({}),
		views: z.array(ModPath).max(40).default([]),
		/** Markdown added to the agent's system prompt while the mod is on. */
		rules: ModPath.optional(),
		settings: ModPath.optional(),
		kv: z.record(z.string(), z.object({ scope: z.enum(KV_SCOPES).default("member") })).default({}),
		setup: ModPath.optional(),
		/** What it may do beyond its own data: `secrets: NAME`, `network: host`, `<mod>.<action>`, `core.<action>`. */
		needs: z.array(z.string().max(200)).max(50).default([]),
	})
	.strict();
export type ModManifest = z.infer<typeof ModManifest>;

/** A mod's files as text, by path. */
export const ModFiles = z.record(ModPath, z.string().max(256_000));
export type ModFiles = z.infer<typeof ModFiles>;

export const ModProblem = z.object({ path: z.string(), message: z.string() });
export type ModProblem = z.infer<typeof ModProblem>;

const ModSource = z.enum(["byyard", "local", "github"]);

export const ModInstallDto = z.object({ scope: z.enum(MOD_SCOPES), scopeId: z.string(), enabled: z.boolean(), version: z.string(), settings: z.record(z.string(), z.unknown()).nullable() });
export type ModInstallDto = z.infer<typeof ModInstallDto>;

export const ModSummary = z
	.object({
		id: z.string(),
		name: z.string(),
		description: z.string(),
		by: z.string(),
		icon: z.string().nullable(),
		version: z.string(),
		source: ModSource,
		/** Where the local folder lives: the workspace's, the org's or a person's. */
		home: z.enum(["byyard", "org", "workspace", "user"]),
		/** Whether it is on where the caller stands (the workspace, or the project given). */
		on: z.boolean(),
		/** Where it was turned on or off; nothing said means By Yard's default (on). */
		installs: z.array(ModInstallDto),
		/** The slots and surfaces its views and actions show in, for the filter. */
		surfaces: z.array(z.string()),
		/** A By Yard mod copied here: the copy's id. */
		copiedTo: z.string().nullable(),
		/** A copy: the By Yard mod it came from and the version it is based on. */
		copiedFrom: z.object({ id: z.string(), version: z.string() }).nullable(),
		openDrafts: z.number().int(),
		problems: z.array(ModProblem),
	})
	.meta({ id: "ModSummary" });
export type ModSummary = z.infer<typeof ModSummary>;

export const ModRevisionDto = z.object({ rev: z.number().int(), message: z.string(), by: z.string().nullable(), createdAt: z.string() }).meta({ id: "ModRevision" });
export type ModRevisionDto = z.infer<typeof ModRevisionDto>;

export const ModFileChange = z.object({ path: z.string(), before: z.string().nullable(), after: z.string().nullable() });
export type ModFileChange = z.infer<typeof ModFileChange>;

export const ModDraftDto = z
	.object({
		id: z.string(),
		modId: z.string(),
		status: z.enum(["open", "refining", "approved", "rejected"]),
		summary: z.string(),
		/** A user id or `agent:<name>`. */
		by: z.string().nullable(),
		byName: z.string().nullable(),
		baseRev: z.number().int(),
		changes: z.array(ModFileChange),
		/** New access it asks for (`needs` it adds): shown on a line of its own; an org mod's needs an admin. */
		newNeeds: z.array(z.string()),
		problems: z.array(ModProblem),
		/** What a person sent back with Refine. */
		feedback: z.string().nullable(),
		createdAt: z.string(),
		decidedAt: z.string().nullable(),
	})
	.meta({ id: "ModDraft" });
export type ModDraftDto = z.infer<typeof ModDraftDto>;

export const ModDetail = ModSummary.extend({
	manifest: z.record(z.string(), z.unknown()).nullable(),
	files: ModFiles,
	rev: z.number().int(),
	history: z.array(ModRevisionDto),
	drafts: z.array(ModDraftDto),
	/** The caller may change it (drafts, approve, turn on for the org). */
	canEdit: z.boolean(),
	canAdmin: z.boolean(),
}).meta({ id: "ModDetail" });
export type ModDetail = z.infer<typeof ModDetail>;

export const ModList = z.object({ mods: z.array(ModSummary) }).meta({ id: "ModList" });

/** What a page loads to draw the mods that are on: their views, actions and kinds, parsed and checked. */
export const ActiveMod = z
	.object({
		id: z.string(),
		name: z.string(),
		version: z.string(),
		needs: z.array(z.string()),
		kinds: z.array(z.object({ kind: z.string(), label: z.string(), components: z.array(z.string()) })),
		actions: z.array(z.object({ name: z.string(), label: z.string(), description: z.string(), for: z.string().nullable(), write: z.boolean(), tool: z.boolean(), params: z.record(z.string(), z.unknown()) })),
		/** Views as parsed from their files, checked again by the page (`normalizeView`). */
		views: z.array(z.object({ path: z.string(), view: z.unknown() })),
		/** Custom element scripts by path, served from the mod's files. */
		elements: z.array(z.string()),
	})
	.meta({ id: "ActiveMod" });
export type ActiveMod = z.infer<typeof ActiveMod>;
export const ActiveModList = z.object({ mods: z.array(ActiveMod) }).meta({ id: "ActiveModList" });

export const SetModEnabled = z.object({ scope: z.enum(MOD_SCOPES), scopeId: z.string().optional(), enabled: z.boolean() });
export const CreateModDraft = z.object({
	summary: z.string().min(1).max(300),
	/** Files to write; null deletes. */
	files: z.record(ModPath, z.string().max(256_000).nullable()),
	/** The rev it was made from: a draft from an older one still applies when the files it changes did not move. */
	baseRev: z.number().int().optional(),
});
export const NewMod = z.object({ id: ModId, name: z.string().min(1).max(60), home: z.enum(["workspace", "org", "user"]).default("workspace"), files: z.record(ModPath, z.string().max(256_000)).optional(), summary: z.string().max(300).optional() });
export const DecideModDraft = z.object({ decision: z.enum(["approve", "reject", "refine"]), feedback: z.string().max(4000).optional() });
export const RunModAction = z.object({ with: z.record(z.string(), z.unknown()).default({}), project: z.string().optional(), approved: z.boolean().optional() });
export const ModRunResult = z
	.object({
		runId: z.string(),
		status: z.enum(["done", "failed", "waiting"]),
		result: z.unknown(),
		error: z.string().nullable(),
		steps: z.array(z.object({ type: z.string(), id: z.string().nullable(), ms: z.number(), ok: z.boolean(), note: z.string().nullable() })),
		tokens: z.number().int(),
		/** `ask`: what to approve before it goes on (run again with `approved`). */
		ask: z.string().nullable(),
	})
	.meta({ id: "ModRunResult" });
export type ModRunResult = z.infer<typeof ModRunResult>;
export const ModKvValue = z.object({ key: z.string(), value: z.unknown(), updatedAt: z.string().nullable() }).meta({ id: "ModKvValue" });
export const SetModKv = z.object({ value: z.unknown(), project: z.string().optional() });
