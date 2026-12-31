import { z } from "zod";
import { FEATURES } from "../mod/features.ts";
import { FOLD_TARGETS } from "../mod/fold.ts";
import { ViewQuery } from "../view/schema.ts";
import { SealedSecret } from "./vault.ts";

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
/** Project events a mod's action may run on (`on`). */
export const PROJECT_EVENTS = ["project.ready", "project.done"] as const;
export type ProjectEvent = (typeof PROJECT_EVENTS)[number];
/** Repository events a mod's action may run on: `repo.tag`, a tag pushed to a GitHub repository of the workspace. */
export const REPO_EVENTS = ["repo.tag"] as const;
export type RepoEvent = (typeof REPO_EVENTS)[number];

/** One step of an action or system (`actions/*.yaml`, `systems/*.yaml`). Strings are `{{ }}`-bound from the run's scope. */
export const ModStep = z.discriminatedUnion("type", [
	/** Entities from the store: the same query a view uses. */
	z.object({ type: z.literal("query"), id: z.string().max(40).optional(), kind: z.string().max(120).optional(), where: z.record(z.string(), z.unknown()).optional(), limit: z.number().int().min(1).max(200).optional() }),
	/** A new entity of one of the mod's kinds (or a core one it needs). */
	z.object({
		type: z.literal("create"),
		id: z.string().max(40).optional(),
		kind: z.string().max(120),
		components: z.record(z.string(), z.unknown()),
		/**
		 * Keep one per outside thing: an entity of the kind whose `Link` (service and externalId) is the same as the one
		 * given is set instead of a second made. What a sync or a webhook uses.
		 */
		match: z.literal("Link").optional(),
		/**
		 * With `match`: when the outside thing last changed (its ISO time, bound). A thing whose `Link.syncedAt` is
		 * already at or after it is left as it is, so an older update never overwrites a newer one; else `syncedAt`
		 * is set to it. What a sync and a webhook for the same thing share.
		 */
		updated: z.string().max(300).optional(),
		/** A list (bound, up to 1000 items): one thing per item, each read as `$item` in the other fields. */
		each: z.string().max(200).optional(),
	}),
	/** Set components of an entity. */
	z.object({
		type: z.literal("set"),
		id: z.string().max(40).optional(),
		entity: z.string().max(300),
		/** Read with `$current`, the entity as it was before this step. */
		components: z.record(z.string(), z.unknown()),
		/** A list (bound, up to 1000 items): the step runs once per item, each read as `$item`. */
		each: z.string().max(200).optional(),
	}),
	z.object({ type: z.literal("delete"), id: z.string().max(40).optional(), entity: z.string().max(300) }),
	/** The mod's key–value cache. */
	z.object({ type: z.literal("kv"), id: z.string().max(40).optional(), op: z.enum(["get", "set", "delete"]), key: z.string().max(200), scope: z.enum(KV_SCOPES).default("member"), value: z.unknown().optional(), ttl: z.number().int().min(1).max(31_536_000).optional() }),
	/** Another action, its own mod's or one it needs. */
	z.object({
		type: z.literal("call"),
		id: z.string().max(40).optional(),
		action: z.string().max(200),
		with: z.record(z.string(), z.unknown()).optional(),
		/**
		 * A list (bound, up to 200 items): the call runs once per item, each read as `$item`, with `$done` the items it
		 * already ran for. One that fails is kept with why, and the others still run.
		 */
		each: z.string().max(200).optional(),
		/** The call runs only when this binds to something true; with `each`, it is asked of each item. */
		if: z.string().max(500).optional(),
	}),
	/** Stops the run until a person approves (shown as a card; the person who started it answers in step 1). */
	z.object({ type: z.literal("ask"), id: z.string().max(40).optional(), text: z.string().max(500) }),
	/** The answer of the action: what a view or an agent gets back. */
	z.object({ type: z.literal("return"), id: z.string().max(40).optional(), value: z.unknown() }),
	/**
	 * Ends the run as failed with `text`, when `if` binds to something true (always, without `if`): a refusal the
	 * caller reads, such as "Showcase is off". Nothing after it runs.
	 */
	z.object({ type: z.literal("fail"), id: z.string().max(40).optional(), if: z.string().max(500).optional(), text: z.string().max(500) }),
	/**
	 * An outside call, made by the workspace's computer: only to hosts the mod lists under `needs` (`network: …`).
	 * `{{ secrets.NAME }}` is a secret the mod lists under `needs`; its value is put in on the computer, never here.
	 * `auth` builds a Basic or Bearer header there from such values. A status of 400 or more fails the step, unless
	 * it is listed under `ok`.
	 */
	z.object({
		type: z.literal("http"),
		id: z.string().max(40).optional(),
		method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).default("GET"),
		url: z.string().max(2000),
		headers: z.record(z.string(), z.string()).optional(),
		body: z.unknown().optional(),
		auth: z.union([z.object({ basic: z.object({ user: z.string().max(500), password: z.string().max(500) }) }), z.object({ bearer: z.string().max(500) })]).optional(),
		ok: z.array(z.number().int().min(100).max(599)).max(20).optional(),
		/** Seconds; at most 60. */
		timeout: z.number().int().min(1).max(60).optional(),
	}),
	/**
	 * A Bun script from the mod's folder, run in a fresh job in the workspace's box on its computer: `with` (bound) goes
	 * in as JSON on stdin, and what it prints on stdout (JSON, or text) is the step's result. No network unless the mod
	 * lists a `network:` need. 0 tokens.
	 */
	z.object({
		type: z.literal("script"),
		id: z.string().max(40).optional(),
		run: ModPath,
		with: z.record(z.string(), z.unknown()).optional(),
		/** Seconds; at most 120. Default 30. */
		timeout: z.number().int().min(1).max(120).optional(),
	}),
	/**
	 * One turn of the workspace's agent (no tools), only where a step says so: `prompt` is bound from the run's scope.
	 * With `schema` (a JSON schema of an object), the answer is asked for as such an object and parsed; without, it is
	 * the text. Its input and output tokens are counted on the run.
	 */
	z.object({
		type: z.literal("ai"),
		id: z.string().max(40).optional(),
		prompt: z.string().max(8000),
		agent: z.string().max(80).optional(),
		schema: z.record(z.string(), z.unknown()).optional(),
		/** Seconds; at most 300. Default 120. */
		timeout: z.number().int().min(5).max(300).optional(),
	}),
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
	/**
	 * `false`: a write that does not ask first. Only a By Yard mod's, and only when its steps keep to the store
	 * (`query`, `create`, `set`, `kv`, `fail`, `return`): Studio's flag, for project agents that show work as they go.
	 */
	asks: z.boolean().default(true),
	/** Agents may call it as a tool (`yard mod run`). Default: yes. */
	tool: z.boolean().default(true),
	/**
	 * Events it runs on by itself. Project events (`project.ready`, `project.done`) put `$project` and `$from` (the thing
	 * the project was started from) in its scope; it runs as the person who started the project, approved by their
	 * start. `repo.tag` puts `$tag` (`name`, `version`, `repo`) in it; it runs as an owner of the org.
	 */
	on: z.array(z.enum([...PROJECT_EVENTS, ...REPO_EVENTS])).max(4).default([]),
});
export type ModActionDef = z.infer<typeof ModActionDef>;

export const WEBHOOK_VERIFY = ["hmac-sha256", "jira-jwt", "stripe-signature", "none"] as const;
export type WebhookVerify = (typeof WEBHOOK_VERIFY)[number];

export const ModSystemDef = z.object({
	reads: z.array(z.string().max(120)).default([]),
	/** `webhook`, `every 10 min`, `manual`. A system always runs on demand (Sync now) too. */
	on: z.array(z.string().regex(/^(webhook|manual|every \d{1,4} (min|h))$/, "webhook, manual, or every <n> min|h").max(80)).default([]),
	steps: ModPath,
	/** How a webhook to it is checked: `hmac-sha256` (the header it signs in), `jira-jwt`, `stripe-signature`; `none` only for a person's own install. */
	webhook: z.object({ verify: z.enum(WEBHOOK_VERIFY).default("hmac-sha256"), header: z.string().max(80).optional() }).optional(),
});
export type ModSystemDef = z.infer<typeof ModSystemDef>;

/** The cache key a field or mapping step keeps its answer under. */
const SetupKey = z.string().regex(/^[a-z][a-zA-Z0-9_.-]{0,63}$/, "a cache key: a lowercase letter, then letters, digits, _ . -");
/** One box of a field step. */
const SetupInput = z.object({
	name: z.string().regex(/^[a-z][a-zA-Z0-9_]{0,39}$/),
	label: z.string().max(80),
	placeholder: z.string().max(120).optional(),
	help: z.string().max(300).optional(),
	required: z.boolean().default(false),
});

/** One step of a mod's setup page (`setup.yaml`). */
export const ModSetupStep = z.discriminatedUnion("type", [
	/** Markdown, with pictures from the mod's files. */
	z.object({ type: z.literal("text"), text: z.string().max(4000), image: ModPath.optional() }),
	/** Where to get a key: the service's page. */
	z.object({ type: z.literal("link"), url: z.string().url().max(2000), label: z.string().max(80) }),
	/** A box for a secret the mod lists under `needs`. */
	z.object({ type: z.literal("secret"), name: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/), label: z.string().max(80).optional(), help: z.string().max(500).optional() }),
	/** Runs one of the mod's actions that only reads and shows its answer. */
	z.object({ type: z.literal("test"), action: z.string().max(200), label: z.string().max(80).optional() }),
	/**
	 * Consent: what the mod asks to reach in Yard (its guarded needs: reading tasks, projects and agents, adding an
	 * agent, acting on tasks and projects), which an org admin allows here. Placed first when the setup does not place it.
	 */
	z.object({ type: z.literal("consent"), text: z.string().max(2000).optional() }),
	/** The webhook address of a system, to copy into the service, with its signing secret. */
	z.object({ type: z.literal("webhook"), system: z.string().max(120), label: z.string().max(80).optional(), help: z.string().max(500).optional() }),
	/**
	 * Values an admin types (the Jira site, the projects to read), kept as one object of strings under `key` in the
	 * mod's org cache (`kv`, declared in the manifest with `scope: org`), where its steps read them (`kv get`).
	 */
	z.object({ type: z.literal("field"), key: SetupKey, label: z.string().max(80), help: z.string().max(500).optional(), inputs: z.array(SetupInput).min(1).max(8) }),
	/**
	 * A mapping from the service's values to Yard's (Jira status → Yard status), kept as `{ from: to }` under `key` in
	 * the mod's org cache. `from.options` are the rows it starts with; an admin may add more.
	 */
	z.object({
		type: z.literal("mapping"),
		key: SetupKey,
		label: z.string().max(80),
		help: z.string().max(500).optional(),
		from: z.object({ label: z.string().max(80), options: z.array(z.string().min(1).max(80)).max(40).default([]) }),
		to: z.object({ label: z.string().max(80), options: z.array(z.string().min(1).max(80)).min(1).max(20) }),
	}),
]);
export type ModSetupStep = z.infer<typeof ModSetupStep>;
export type ModSetupFieldStep = Extract<ModSetupStep, { type: "field" }>;
export type ModSetupMappingStep = Extract<ModSetupStep, { type: "mapping" }>;
/** What a field or mapping step keeps: strings by input name, or `to` by `from`. */
export const ModSetupAnswer = z.record(z.string().min(1).max(80), z.string().max(500));
export type ModSetupAnswer = z.infer<typeof ModSetupAnswer>;
export const PutModSetupAnswer = z.object({ value: ModSetupAnswer });
export const ModSetupFile = z.object({ steps: z.array(ModSetupStep).min(1).max(30) });

export const OAUTH_PROVIDER = /^[a-z][a-z0-9-]{1,39}$/;
/**
 * An OAuth provider of a mod (authorization code, with PKCE). `clientId` and `clientSecret` are `{{ secrets.NAME }}`
 * of secrets the mod lists under `needs` (an org secret, set once by an admin), or a literal public client id.
 */
export const ModOAuthProvider = z
	.object({
		authorize: z.string().url().startsWith("https://").max(2000),
		token: z.string().url().startsWith("https://").max(2000),
		scopes: z.array(z.string().max(200)).max(50).default([]),
		clientId: z.string().min(1).max(500),
		clientSecret: z.string().max(500).optional(),
		/** Whose token it is: each person's own (default), or one for the org an admin connects. */
		scope: z.enum(["person", "org"]).default("person"),
		label: z.string().max(80).optional(),
	})
	.strict();
export type ModOAuthProvider = z.infer<typeof ModOAuthProvider>;
/** The secret a provider's token is kept as, and its refresh token. */
export const oauthSecretName = (provider: string) => `OAUTH_${provider.toUpperCase().replace(/-/g, "_")}`;
export const oauthRefreshName = (provider: string) => `${oauthSecretName(provider)}_REFRESH`;

/**
 * A row a mod adds to the workspace's navigation: the sidebar (its places at the top, or More), ⌘K's "Go to", and the
 * phone's bar. It opens one of the mod's pages: an address under the workspace (`/calendar`).
 */
export const ModNavRow = z
	.object({
		id: z.string().regex(/^[a-z][a-z0-9-]*$/, "a row id: lowercase letters, digits and dashes"),
		label: z.string().min(1).max(40),
		/** An icon of Yard's set (`calendar`, `zap`…); the mod's own icon when left out. */
		icon: z.string().max(40).optional(),
		/** The address it opens under the workspace (`/calendar`); a query may follow (`/inbox?filter=messages`). */
		page: z.string().regex(/^\/[\w\-/.~%]*(\?[\w\-=&.%]*)?$/, "an address under the workspace: /calendar").max(200),
		/** `top`: one of the sidebar's places, under Search; `more`: a row of More in workspace (the default). */
		where: z.enum(["top", "more"]).default("more"),
		/** More's group it goes in: 1 the planning one (Calendar, Plan, Actions), 2 the workspace's (Monitors, Apps). */
		group: z.number().int().min(1).max(2).default(1),
		/** Rows sort by it, then by label. */
		order: z.number().int().min(0).max(1000).default(100),
		/** A tab of the phone's bar too. */
		phone: z.boolean().default(false),
		/** What else ⌘K finds it by. */
		keywords: z.array(z.string().max(40)).max(20).default([]),
		/**
		 * The count beside it: how many entities of one of the mod's own kinds (`showcase`, for `<mod>.showcase`) there
		 * are, of those matching `where` (`Status.state:new`), as the entity list reads it; or how many a view `query`
		 * finds (`{ kind: "project", where: { "Review.state": ["plan", "work"] } }`), of a kind the mod may read. `tone`
		 * marks a count that waits on the person (`warn`). A mod with code of its own (`lib/Nav.svelte`) may say more.
		 */
		badge: z
			.object({
				kind: z.string().regex(/^[a-z][a-z0-9-]*$/, "one of the mod's own kinds, without the mod: showcase").optional(),
				where: z.string().max(200).optional(),
				query: ViewQuery.optional(),
				tone: z.enum(["ok", "warn", "danger", "info", "neutral"]).optional(),
			})
			.strict()
			.refine((b) => !!b.kind !== !!b.query, { message: "a kind of the mod's own, or a query: one of them" })
			.refine((b) => !(b.query && b.where), { message: "where goes in the query" })
			.optional(),
		/** A view of the mod in the `nav.hover` slot, shown while the pointer rests on the row: quick counts, what is next. */
		hover: z.string().regex(/^[\w\-./]+\.(json|ya?ml)$/, "a view file of the mod: views/hover.json").max(200).optional(),
	})
	.strict();
export type ModNavRow = z.infer<typeof ModNavRow>;

/**
 * An agent a mod adds (`agents.<name>`): its provider id is `mod:<mod>.<name>`, and it stands beside Claude Code and
 * Codex in pickers, rules and crews. `command` runs in the project's box from the mod's files and speaks ACP on its
 * stdio (through `yard-acp`); `keyEnv` is the variable it reads its key from, the secret of that name under `needs`.
 */
export const ModAgentDef = z
	.object({
		label: z.string().min(1).max(60),
		command: z.array(z.string().min(1).max(500)).min(1).max(20),
		/** A read action of the mod answering `[{ id, label, tools }]`: the models the agent offers. */
		models: z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-.]*$/, "an action: <mod>.<name>").optional(),
		keyEnv: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/, "an environment variable: A_KEY").optional(),
		/** Environment variables the agent starts with, each the answer to a setup field's box: `{ "BASE_URL": "server.url" }`. */
		env: z
			.record(
				z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/, "an environment variable: A_NAME"),
				z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}\.[a-z][a-zA-Z0-9_]{0,39}$/, "a setup field's box: <key>.<input>"),
			)
			.refine((env) => !Object.keys(env).some((name) => reservedEnv(name)), "sets a variable Yard or the box sets itself (PATH, HOME, LD_*, NODE_*, BUN_*, YARD_* and the like)")
			.optional(),
	})
	.strict();
export type ModAgentDef = z.infer<typeof ModAgentDef>;

/** Names a mod agent's `env` may not set: what the box, Bun or Yard itself depends on. */
export const reservedEnv = (name: string) => ["PATH", "HOME", "USER", "SHELL", "TMPDIR", "PWD"].includes(name) || /^(LD_|DYLD_|NODE_|BUN_|YARD_)/.test(name);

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
		/** View components by name (`statRow: ui/stat-row.json`): fragments with params its views, and other mods, use. */
		ui: z.record(z.string().regex(/^[a-zA-Z][\w-]*$/, "a component name: letters, digits, - and _"), ModPath).default({}),
		/** Markdown added to the agent's system prompt while the mod is on. */
		rules: ModPath.optional(),
		settings: ModPath.optional(),
		kv: z.record(z.string(), z.object({ scope: z.enum(KV_SCOPES).default("member") })).default({}),
		setup: ModPath.optional(),
		/**
		 * What it may do beyond its own data: `secret: NAME [org|person|member-optional]`, `network: host` (or
		 * `*.host`), `oauth: provider`, `mod: <id> [>=version]`, `<mod>.<action>`, `core.<action>` (`mod/needs.ts`).
		 */
		needs: z.array(z.string().max(200)).max(50).default([]),
		/** Components of other kinds it may set (its own kinds it always may). */
		writes: z.array(z.string().max(120)).max(30).default([]),
		/**
		 * OAuth providers a member connects from the setup page (`needs` lists `oauth: <provider>`). The token is kept
		 * as the secret `OAUTH_<PROVIDER>` (`{{ secrets.OAUTH_<PROVIDER> }}` in a step), refreshed when it runs out.
		 */
		oauth: z.record(z.string().regex(OAUTH_PROVIDER, "a provider: lowercase letters, digits and dashes"), ModOAuthProvider).optional(),
		/**
		 * Deprecated (spec D5): the Yard feature a mod used to be. Features are core now and switched in Settings ›
		 * Features, so this turns nothing on or off; it is still read so an older mod's manifest checks clean.
		 */
		feature: z.string().optional(),
		/**
		 * Yard folded this mod into a core app (plan O59): its pages, nav, views, actions and systems stop registering, its
		 * id keeps resolving, and its old pages redirect there. Only a By Yard mod in `FOLDED_MODS` says so.
		 */
		foldedInto: z.enum(FOLD_TARGETS).optional(),
		/** Its rows in the sidebar, ⌘K and the phone's bar (`ModNavRow`), shown while it is on. */
		nav: z
			.array(ModNavRow)
			.max(10)
			.default([])
			.refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, "each nav row has an id of its own"),
		/** Agents it adds (`ModAgentDef`), each listed under `needs` as `agent: <name>`. */
		agents: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "an agent's name: lowercase letters, digits and dashes"), ModAgentDef).default({}),
	})
	.strict();
export type ModManifest = z.infer<typeof ModManifest>;

/** A mod's files as text, by path. */
export const ModFiles = z.record(ModPath, z.string().max(256_000));
export type ModFiles = z.infer<typeof ModFiles>;

export const ModProblem = z.object({ path: z.string(), message: z.string() });
export type ModProblem = z.infer<typeof ModProblem>;

/** `project`: a folder in `.yard/mods/<id>` of one of a project's repos, read through the computer. */
const ModSource = z.enum(["byyard", "local", "github", "project"]);

export const ModInstallDto = z.object({ scope: z.enum(MOD_SCOPES), scopeId: z.string(), enabled: z.boolean(), version: z.string(), settings: z.record(z.string(), z.unknown()).nullable() });
export type ModInstallDto = z.infer<typeof ModInstallDto>;

/** Another mod in a `mod: <id>` need, one way or the other: its name and whether it is on where the caller stands. */
export const ModLink = z
	.object({
		id: z.string(),
		name: z.string(),
		on: z.boolean(),
		/** Not here at all (a need nobody installed): it cannot be turned on from this page. */
		missing: z.boolean().optional(),
	})
	.meta({ id: "ModLink" });
export type ModLink = z.infer<typeof ModLink>;

export const ModSummary = z
	.object({
		id: z.string(),
		name: z.string(),
		description: z.string(),
		by: z.string(),
		icon: z.string().nullable(),
		version: z.string(),
		source: ModSource,
		/** Where the local folder lives: the workspace's, the org's, a person's, or a project's repo. */
		home: z.enum(["byyard", "org", "workspace", "user", "project"]),
		/** A project's mod (`.yard/mods`): the project it belongs to. */
		projectId: z.string().nullable().optional(),
		/** Whether it is on where the caller stands (the workspace, or the project given). */
		on: z.boolean(),
		/** Deprecated (spec D5): the manifest's `feature`, when it checks clean. It turns nothing on or off. */
		feature: z.string().nullable().default(null),
		/** Folded into this core app (plan O59): never on, its pages redirect there. */
		foldedInto: z.enum(FOLD_TARGETS).nullable().default(null),
		/** Where it was turned on or off; nothing said means By Yard's default (on). */
		installs: z.array(ModInstallDto),
		/** The slots and surfaces its views and actions show in, for the filter. */
		surfaces: z.array(z.string()),
		/** A By Yard mod copied here: the copy's id. */
		copiedTo: z.string().nullable(),
		/** A copy: the By Yard mod it came from and the version it is based on. */
		copiedFrom: z.object({ id: z.string(), version: z.string() }).nullable(),
		/** Installed from GitHub: the repo, folder, ref and commit (a line of `.yard/mods.lock`). */
		origin: z.object({ repo: z.string(), path: z.string(), ref: z.string(), sha: z.string() }).nullable(),
		openDrafts: z.number().int(),
		problems: z.array(ModProblem),
		/** The mods it lists under `needs` (`mod: <id>`). */
		needsMods: z.array(ModLink).optional(),
		/** The mods here that list it under `needs`: turning it off asks first while one of them is on. */
		neededBy: z.array(ModLink).optional(),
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
	/** Still being made: no folder yet, only its draft (`files` is empty until someone approves it). */
	pending: z.boolean().optional(),
}).meta({ id: "ModDetail" });
export type ModDetail = z.infer<typeof ModDetail>;

/** A mod being made: its newest open draft. */
export const PendingMod = z
	.object({ id: z.string(), name: z.string(), summary: z.string(), draftId: z.string(), status: z.enum(["open", "refining"]), by: z.string().nullable(), problems: z.number().int(), createdAt: z.string() })
	.meta({ id: "PendingMod" });
export type PendingMod = z.infer<typeof PendingMod>;

export const ModList = z.object({ mods: z.array(ModSummary), pending: z.array(PendingMod).optional() }).meta({ id: "ModList" });

/** `POST /orgs/{org}/mods/fold` (plan O59): fold mods into their core apps for the org, or (`undo`) take that back. */
export const FoldMods = z
	.object({
		/** The mods to fold; by default those whose `mod.json` says `foldedInto`. */
		mods: z.array(ModId).max(20).optional(),
		undo: z.boolean().default(false),
	})
	.meta({ id: "FoldMods" });
export type FoldMods = z.infer<typeof FoldMods>;

export const FoldModsResult = z
	.object({ folded: z.array(z.object({ id: z.string(), into: z.enum(FOLD_TARGETS), installs: z.number().int() })) })
	.meta({ id: "FoldModsResult" });
export type FoldModsResult = z.infer<typeof FoldModsResult>;

/** What a page loads to draw the mods that are on: their views, actions and kinds, parsed and checked. */
export const ActiveMod = z
	.object({
		id: z.string(),
		name: z.string(),
		version: z.string(),
		/** Deprecated (spec D5): the manifest's `feature`. It turns nothing on or off. */
		feature: z.string().nullable().default(null),
		needs: z.array(z.string()),
		kinds: z.array(z.object({ kind: z.string(), label: z.string(), components: z.array(z.string()) })),
		actions: z.array(z.object({ name: z.string(), label: z.string(), description: z.string(), for: z.string().nullable(), write: z.boolean(), tool: z.boolean(), params: z.record(z.string(), z.unknown()) })),
		/** Views as parsed from their files, checked again by the page (`normalizeView`). */
		views: z.array(z.object({ path: z.string(), view: z.unknown() })),
		/** View components by name, checked (`normalizeComponent`): what `component: { name }` draws. */
		ui: z.array(z.object({ name: z.string(), component: z.unknown() })).default([]),
		/** Custom element scripts by path, served from the mod's files. */
		elements: z.array(z.string()),
		/** The frame files its views name (`frame: { src }`), each inlined into one page of HTML (`inlineFrameFile`). */
		frames: z.record(z.string(), z.string()).default({}),
		/** Its icon (`mod.json`'s), for its nav rows that name none. */
		icon: z.string().nullable().default(null),
		/** The core app it was folded into (`mod.json`'s `foldedInto`, O59): its rows are that app's now, not a section of their own. */
		foldedInto: z.enum(FOLD_TARGETS).nullable().optional(),
		/** Its rows in the sidebar, ⌘K and the phone's bar. */
		nav: z.array(ModNavRow).default([]),
		/** The agents it adds that it asked for (`agent: <name>`), as pickers show them. */
		agents: z.array(z.object({ provider: z.string(), name: z.string(), label: z.string(), models: z.string().nullable() })).default([]),
	})
	.meta({ id: "ActiveMod" });
export type ActiveMod = z.infer<typeof ActiveMod>;
export const ActiveModList = z
	.object({
		mods: z.array(ActiveMod),
		/** Yard's features switched off here (Settings › Features): their places, commands, agent tools and inbox sources go. */
		featuresOff: z.array(z.enum(FEATURES)).default([]),
	})
	.meta({ id: "ActiveModList" });

/** One switchable feature at a place (Settings › Features, spec D5). */
export const FeatureState = z
	.object({
		key: z.enum(FEATURES),
		name: z.string(),
		description: z.string(),
		/** On here: the project's own switch, else the org's, else on. */
		enabled: z.boolean(),
		/** The org's switch (on without one). */
		org: z.boolean(),
		/** The project's own switch; null when it follows the org, or when no project was asked about. */
		project: z.boolean().nullable(),
		/** The caller's own switch (You › Appearance, "Hide for me"): false hides it for them alone; null without one. */
		user: z.boolean().nullable(),
	})
	.meta({ id: "FeatureState" });
export type FeatureState = z.infer<typeof FeatureState>;
export const FeatureStateList = z.object({ features: z.array(FeatureState) }).meta({ id: "FeatureStateList" });
export type FeatureStateList = z.infer<typeof FeatureStateList>;
export const SetFeatureBody = z
	.object({
		/** On or off; null takes a project's own switch away (it follows the org again), or turns the org's back on. */
		enabled: z.boolean().nullable(),
		/** The project (its id) to switch it for; left out, the org. */
		project: z.string().nullable().optional(),
		/**
		 * The caller's own switch instead (any member): `enabled: false` hides the feature for them alone, `null` (or
		 * true) takes their switch away. It cannot turn on what the org or project turned off.
		 */
		me: z.boolean().optional(),
	})
	.meta({ id: "SetFeatureBody" });
export type SetFeatureBody = z.infer<typeof SetFeatureBody>;

export const SetModEnabled = z.object({
	scope: z.enum(MOD_SCOPES),
	scopeId: z.string().optional(),
	enabled: z.boolean(),
	/** Turn it off although mods that need it are on (without it: 409 `mod_needed_by`, listing them as `mods`). */
	confirm: z.boolean().optional(),
	/**
	 * Turning it on while a mod it needs is off: `true` turns those on too (at the same scope), `false` turns on only
	 * this one. Left out: 409 `mod_needs_off`, listing them as `mods`.
	 */
	withNeeded: z.boolean().optional(),
});
/** The body of a 409 `mod_needed_by` or `mod_needs_off`: the mods the switch would leave without what they need. */
export const ModSwitchConflict = z.object({ error: z.string(), code: z.enum(["mod_needed_by", "mod_needs_off"]), mods: z.array(ModLink) }).meta({ id: "ModSwitchConflict" });
export type ModSwitchConflict = z.infer<typeof ModSwitchConflict>;
export const CreateModDraft = z.object({
	summary: z.string().min(1).max(300),
	/** Files to write; null deletes. */
	files: z.record(ModPath, z.string().max(256_000).nullable()),
	/** The rev it was made from: a draft from an older one still applies when the files it changes did not move. */
	baseRev: z.number().int().optional(),
	/** The draft this one was edited from: it is set aside ("Replaced by a newer draft"). */
	replaces: z.string().max(64).optional(),
});
export const NewMod = z.object({ id: ModId, name: z.string().min(1).max(60), home: z.enum(["workspace", "org", "user"]).default("workspace"), files: z.record(ModPath, z.string().max(256_000)).optional(), summary: z.string().max(300).optional() });
export const DecideModDraft = z.object({ decision: z.enum(["approve", "reject", "refine"]), feedback: z.string().max(4000).optional() });
export const RunModAction = z.object({
	with: z.record(z.string(), z.unknown()).default({}),
	project: z.string().optional(),
	/**
	 * The approval the API issued to the caller for this action and these exact inputs (`…/approvals`): needed by an
	 * action that writes and by `ask` steps. Used once.
	 */
	approval: z.string().max(64).optional(),
	/** No longer trusted: `true` without `approval` is refused (409 `needs_approval`). */
	approved: z.boolean().optional(),
	/** The mod whose view or frame runs it: a core action (`core.task.start`) checks that mod lists it and was allowed it. */
	caller: z.string().max(64).optional(),
});
/** Asks the API for an approval of one run: the same `with` and `project` the run will send. */
export const RequestModApproval = z.object({ with: z.record(z.string(), z.unknown()).default({}), project: z.string().optional(), caller: z.string().max(64).optional() });
export const ModApproval = z
	.object({
		/** Send it as `approval` with the run. */
		id: z.string(),
		action: z.string(),
		/** A few minutes from now; it works once, for the person it was issued to, with the same inputs. */
		expiresAt: z.string(),
	})
	.meta({ id: "ModApproval" });
export type ModApproval = z.infer<typeof ModApproval>;
export const ModRunResult = z
	.object({
		runId: z.string(),
		status: z.enum(["done", "failed", "waiting"]),
		result: z.unknown(),
		error: z.string().nullable(),
		steps: z.array(z.object({ type: z.string(), id: z.string().nullable(), ms: z.number(), ok: z.boolean(), note: z.string().nullable() })),
		/** The run's `ai` steps' tokens, input and output together. */
		tokens: z.number().int(),
		inputTokens: z.number().int().optional(),
		outputTokens: z.number().int().optional(),
		/** `ask`: what to approve before it goes on (ask for an approval, then run again with it). */
		ask: z.string().nullable(),
	})
	.meta({ id: "ModRunResult" });
export type ModRunResult = z.infer<typeof ModRunResult>;
export const ModKvValue = z.object({ key: z.string(), value: z.unknown(), updatedAt: z.string().nullable() }).meta({ id: "ModKvValue" });
export const SetModKv = z.object({ value: z.unknown(), project: z.string().optional() });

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

export const RunModSystem = z.object({ project: z.string().optional() });

export const ModFix = z.object({
	kind: z.enum(["secret", "wait", "draft", "setup", "network", "webhook", "retry"]),
	label: z.string(),
	secret: z.string().nullable(),
	setupStep: z.number().int().nullable(),
});
export type ModFix = z.infer<typeof ModFix>;

export const ModDiagnosis = z
	.object({
		cause: z.enum(["missing_key", "expired_key", "rate_limited", "blocked_host", "outside_changed", "webhook_signature", "step_bug", "computer_offline", "unknown"]),
		title: z.string(),
		detail: z.string(),
		fixes: z.array(ModFix),
	})
	.meta({ id: "ModDiagnosis" });
export type ModDiagnosis = z.infer<typeof ModDiagnosis>;

export const ReportModBroken = z.object({
	/** A failed run (`mod.run` entity id), an entity the mod made, or a webhook: what was broken. */
	run: z.string().max(80).optional(),
	entity: z.string().max(300).optional(),
	webhook: z.string().max(80).optional(),
	note: z.string().max(2000).optional(),
});
export const ModReportDto = z
	.object({
		reportId: z.string(),
		diagnosis: ModDiagnosis,
		/** What the agent is given: steps, log, webhook history, files, last change. Never a secret's value. */
		context: z.string(),
		/** The first message of the agent chat it opens. */
		prompt: z.string(),
	})
	.meta({ id: "ModReport" });
export type ModReportDto = z.infer<typeof ModReportDto>;

// The mod page: its runs, and what it keeps in its cache

/** One kept run of a mod's action or system (a `mod.run` entity), for the mod page's Runs tab. */
export const ModRunEntry = z
	.object({
		/** The `mod.run` entity: what Report broken is given as `run`. */
		id: z.string(),
		/** The action (`jira.move`) or system that ran. */
		name: z.string(),
		status: z.enum(["done", "failed", "waiting"]),
		/** What started it: `webhook`, `manual`, `project.ready`, …; null for a person or an agent running it. */
		trigger: z.string().nullable(),
		/** Who it ran as: a user id, null for an agent. */
		by: z.string().nullable(),
		byName: z.string().nullable(),
		createdAt: z.string(),
		/** The steps' time together. */
		ms: z.number().int(),
		tokens: z.number().int(),
		error: z.string().nullable(),
		steps: z.array(z.object({ type: z.string(), id: z.string().nullable(), ms: z.number(), ok: z.boolean(), note: z.string().nullable() })),
	})
	.meta({ id: "ModRunEntry" });
export type ModRunEntry = z.infer<typeof ModRunEntry>;

/** A mod's runs here, newest first (at most 100), and how many failed since midnight (UTC). */
export const ModRunList = z.object({ runs: z.array(ModRunEntry), failedToday: z.number().int() }).meta({ id: "ModRunList" });
export type ModRunList = z.infer<typeof ModRunList>;

/** One value a mod keeps that the caller can see: their own, the project's, the org's. Its value is not sent. */
export const ModKvEntry = z
	.object({ scope: z.enum(KV_SCOPES), key: z.string(), bytes: z.number().int(), updatedAt: z.string(), expiresAt: z.string().nullable() })
	.meta({ id: "ModKvEntry" });
export type ModKvEntry = z.infer<typeof ModKvEntry>;
export const ModKvList = z.object({ entries: z.array(ModKvEntry), bytes: z.number().int() }).meta({ id: "ModKvList" });
export type ModKvList = z.infer<typeof ModKvList>;

// GitHub

const RepoName = z.string().regex(/^[\w.-]{1,100}\/[\w.-]{1,100}$/, "owner/repo");
export const InspectModRepo = z.object({ repo: RepoName, ref: z.string().max(200).optional() });
export const RepoModDto = z
	.object({
		/** The folder: "" for a repo that is one mod, `mods/<id>` for one of many. */
		path: z.string(),
		id: z.string(),
		name: z.string(),
		version: z.string(),
		description: z.string(),
		needs: z.array(z.string()),
		adds: z.object({ entities: z.array(z.string()), components: z.array(z.string()), systems: z.array(z.string()), actions: z.array(z.string()), views: z.array(z.string()) }),
		/** Needs it lacks here (`mod: insights >=2` not installed). */
		missing: z.array(z.string()),
		problems: z.array(ModProblem),
		/** This Yard can run it (`yard` in its manifest). */
		runs: z.boolean(),
		installed: z.string().nullable(),
	})
	.meta({ id: "RepoMod" });
export type RepoModDto = z.infer<typeof RepoModDto>;
export const ModRepoDto = z.object({ repo: z.string(), ref: z.string(), sha: z.string(), mods: z.array(RepoModDto) }).meta({ id: "ModRepo" });

export const InstallModsFromRepo = z.object({
	repo: RepoName,
	ref: z.string().max(200).optional(),
	/** The folders to install (`path` of each); all when not given. */
	mods: z.array(z.string().max(200)).max(50).optional(),
	for: z.enum(["org", "project", "me", "workspace"]).default("workspace"),
	project: z.string().optional(),
	/** Needs the person unticked: the install leaves them out of the manifest. */
	without: z.array(z.string().max(200)).max(50).default([]),
	/** The name to install one mod under, instead of its own id: a second copy beside one with that id. */
	as: ModId.optional(),
});
export const ModLockEntry = z.object({ name: z.string(), repo: z.string(), path: z.string(), version: z.string(), sha: z.string() });
export type ModLockEntry = z.infer<typeof ModLockEntry>;
export const ModLockDto = z.object({ entries: z.array(ModLockEntry), text: z.string(), written: z.boolean() }).meta({ id: "ModLock" });
export const InstalledFromRepo = z.object({ installed: z.array(z.string()), lock: ModLockDto }).meta({ id: "InstalledFromRepo" });
export const ModRepoSearch = z.object({ repos: z.array(z.object({ repo: z.string(), description: z.string(), stars: z.number().int(), updatedAt: z.string().nullable(), org: z.boolean() })) }).meta({ id: "ModRepoSearch" });

export const PublishMod = z.object({
	repo: RepoName,
	/** Where in the repo: "" for its root, `mods/<id>` beside others. Default: `mods/<id>` unless the repo is new. */
	path: z.string().max(200).optional(),
	/** New repo: make it (needs the App on the owner). */
	create: z.boolean().default(false),
	private: z.boolean().default(true),
	version: z.string().regex(/^\d+\.\d+\.\d+$/).optional(),
	changelog: z.string().max(10_000).optional(),
});
export const ModPublishPlan = z
	.object({
		version: z.string(),
		bump: z.enum(["major", "minor", "patch"]),
		changelog: z.string(),
		tag: z.string(),
		problems: z.array(ModProblem),
		warnings: z.array(ModProblem),
	})
	.meta({ id: "ModPublishPlan" });
export const ModPublished = z.object({ tag: z.string(), sha: z.string(), release: z.string() }).meta({ id: "ModPublished" });
export type ModRepoDto = z.infer<typeof ModRepoDto>;
export type ModLockDto = z.infer<typeof ModLockDto>;
export type InstalledFromRepo = z.infer<typeof InstalledFromRepo>;
export type ModRepoSearch = z.infer<typeof ModRepoSearch>;
export type ModPublishPlan = z.infer<typeof ModPublishPlan>;
export type ModPublished = z.infer<typeof ModPublished>;
