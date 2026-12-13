/**
 * Components: the data attached to an entity, one value per component type. What a thing can do comes from the
 * components it has, never from its kind: search reads `Title` and `Text`, the context tray reads `Context`, the
 * Running page reads `Schedule`. Core types are registered here; a mod registers its own as `<mod>.<Type>`
 * (`jira.Assignee`), and the entity store refuses a write that fails the type's schema.
 *
 * docs/decisions/0034-entities-components-systems.md has the model; the store is `apps/api/src/lib/entities/`.
 */
import { z } from "zod";
import { KEPT_AS } from "./kinds.ts";

/** A component type's name: `Title` for core, `<mod>.<Type>` for a mod's. */
export const COMPONENT_TYPE_PATTERN = /^(?:[a-z][a-z0-9-]*\.)?[A-Z][A-Za-z0-9]*$/;
/** An entity kind the store accepts: a core kind (`task`) or a mod's (`jira.issue`). */
export const STORE_KIND_PATTERN = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)?$/;

/** Where a component's values live: the component table, or an adapter over a table of its own. */
export type ComponentStorage = "store" | (string & {});

export interface ComponentType<S extends z.ZodType = z.ZodType> {
	type: string;
	schema: S;
	/** `core`, or the id of the mod that registered it. */
	ownerMod: string;
	storage: ComponentStorage;
	/** Fields systems and lists may filter on (`GET /entities?where=Status.state:done`). */
	indexed: readonly string[];
	/** One line on what it is for, shown in Inspect and the docs. */
	about: string;
	/** Its values are someone's personal data: hidden from the AI until allowed. */
	personal?: boolean;
}

const types = new Map<string, ComponentType>();

/** Registers a component type. A mod's type must be namespaced by the mod's id. */
export function defineComponent<S extends z.ZodType>(def: Omit<ComponentType<S>, "ownerMod" | "storage" | "indexed"> & Partial<Pick<ComponentType<S>, "ownerMod" | "storage" | "indexed">>): ComponentType<S> {
	if (!COMPONENT_TYPE_PATTERN.test(def.type)) throw new Error(`Component type "${def.type}" must be Title or <mod>.Title`);
	const ownerMod = def.ownerMod ?? "core";
	const prefix = def.type.includes(".") ? def.type.slice(0, def.type.indexOf(".")) : "core";
	if (prefix !== ownerMod) throw new Error(`Component type "${def.type}" belongs to "${prefix}", not "${ownerMod}"`);
	const full: ComponentType<S> = { ...def, ownerMod, storage: def.storage ?? "store", indexed: def.indexed ?? [] };
	types.set(def.type, full as unknown as ComponentType);
	return full;
}

/** Takes a mod's component type back (the mod was turned off or removed). Core types stay. */
export function forgetComponent(type: string): void {
	if (types.get(type)?.ownerMod !== "core") types.delete(type);
}

export const componentType = (type: string): ComponentType | undefined => types.get(type);
export const registeredComponentTypes = (): ComponentType[] => [...types.values()];

/** Checks a value against its type's schema. */
export function parseComponent(type: string, data: unknown): { ok: true; data: unknown } | { ok: false; reason: string } {
	const def = types.get(type);
	if (!def) return { ok: false, reason: `No component type "${type}" is registered` };
	const parsed = def.schema.safeParse(data);
	if (!parsed.success) return { ok: false, reason: parsed.error.issues.map((issue) => `${issue.path.join(".") || type}: ${issue.message}`).join("; ") };
	return { ok: true, data: parsed.data };
}

/** The value of an indexed field, for filters: `state` of `{ state: "done" }`. Dotted paths reach into objects. */
export function fieldOf(data: unknown, field: string): unknown {
	let at: unknown = data;
	for (const part of field.split(".")) {
		if (!at || typeof at !== "object") return undefined;
		at = (at as Record<string, unknown>)[part];
	}
	return at;
}

const userId = z.string().min(1).max(64);
const short = z.string().max(500);

export const Title = defineComponent({ type: "Title", about: "What it is called; search, links and mentions read it", indexed: ["text"], schema: z.object({ text: z.string().min(1).max(500) }) });
export const Text = defineComponent({ type: "Text", about: "Its body as Markdown; search and links read it", schema: z.object({ markdown: z.string().max(200 * 1024) }) });
export const Status = defineComponent({
	type: "Status",
	about: "Where it stands: icons and words in the sidebar, panes, Inbox and notifications",
	indexed: ["state"],
	schema: z.object({ state: z.string().min(1).max(40), label: short.optional(), tone: z.enum(["neutral", "info", "success", "warning", "danger"]).optional() }),
});
export const Context = defineComponent({
	type: "Context",
	about: "May be given to the AI as context: drag, the context tray, context resolution",
	schema: z.object({ contextual: z.boolean().default(true), keptAs: z.array(z.enum(KEPT_AS)).min(1).default(["link"]), about: short.optional() }),
});
export const Chat = defineComponent({ type: "Chat", about: "Has a conversation: the chat list and the pane's docked chat", schema: z.object({ conversationId: z.string().min(1).max(64) }) });
export const Preview = defineComponent({
	type: "Preview",
	about: "How it shows in a pane tab, at zoom and on hover",
	schema: z.object({ href: z.string().max(2000).nullable().default(null), inPlace: z.string().max(40).nullable().default(null), image: z.string().max(2000).optional() }),
});
export const PersonalData = defineComponent({
	type: "PersonalData",
	about: "Fields that are someone's personal data: hidden from the AI until someone allows them, everywhere or in one chat; a member may say never",
	personal: true,
	schema: z.object({
		fields: z.array(z.string().max(120)).max(100),
		/** Allowed in every chat. */
		allowed: z.array(z.string().max(120)).max(100).default([]),
		/** Allowed in one chat only (`chat` is its id): what was let through there. */
		allowedIn: z.array(z.object({ chat: z.string().min(1).max(64), fields: z.array(z.string().max(120)).max(100) })).max(200).default([]),
		/** Members (user ids) who chose Never: their chats never read these fields, and they are not asked again. Not listed is "Ask each time". */
		never: z.array(z.string().min(1).max(64)).max(500).default([]),
	}),
});
export const Schedule = defineComponent({
	type: "Schedule",
	about: "Runs on a schedule: the scheduler and the Running page",
	schema: z.object({ cron: z.string().max(120).optional(), at: z.iso.datetime().optional(), timezone: z.string().max(64).optional(), paused: z.boolean().default(false) }).refine((s) => s.cron || s.at, "a cron expression or a time"),
});
export const Link = defineComponent({
	type: "Link",
	about: "Its copy in an outside service: sync reads it",
	indexed: ["service", "externalId"],
	schema: z.object({ service: z.string().min(1).max(60), externalId: z.string().min(1).max(300), url: z.url().max(2000).optional(), syncedAt: z.iso.datetime().optional() }),
});
export const Assignee = defineComponent({ type: "Assignee", about: "Who does it", indexed: ["userIds"], schema: z.object({ userIds: z.array(userId).max(50) }) });
export const Due = defineComponent({ type: "Due", about: "When it is due", indexed: ["on"], schema: z.object({ on: z.iso.date() }) });
export const Tags = defineComponent({ type: "Tags", about: "Labels for filters", indexed: ["tags"], schema: z.object({ tags: z.array(z.string().min(1).max(60)).max(50) }) });
export const Owner = defineComponent({ type: "Owner", about: "Who owns it", indexed: ["userId"], schema: z.object({ userId }) });
export const Files = defineComponent({
	type: "Files",
	about: "The files that are the thing itself: context, Everything's file view, ⌘K's files",
	schema: z.object({ paths: z.array(z.string().min(1).max(1000)).max(500), repoId: z.string().max(64).optional() }),
});
export const Chart = defineComponent({
	type: "Chart",
	about: "Draws its data as a chart: the renderer and Insights",
	schema: z.object({
		chart: z.enum(["line", "bar", "area", "pie", "donut", "stat", "table", "heatmap", "scatter", "funnel"]),
		x: z.string().max(120).optional(),
		y: z.array(z.string().max(120)).max(12).optional(),
		title: short.optional(),
		/** Kept as it was at this time: a snapshot does not follow its source's data. */
		snapshotAt: z.iso.datetime().optional(),
		/** Its data, when it is kept with the chart (always, for a snapshot) rather than read from a `Query`. */
		rows: z.array(z.record(z.string().max(120), z.unknown())).max(5000).optional(),
	}),
});
export const Query = defineComponent({
	type: "Query",
	about: "Where a chart's rows come from, and who approved the query",
	schema: z.object({ source: z.string().min(1).max(120), text: z.string().min(1).max(20_000), approvedBy: userId.optional(), approvedAt: z.iso.datetime().optional() }),
});
export const Actions = defineComponent({
	type: "Actions",
	about: "Which actions apply to it: the block menu, ⌘K and agent tools",
	schema: z.object({ ids: z.array(z.string().min(1).max(200)).max(100) }),
});
export const View = defineComponent({
	type: "View",
	about: "Which renderer views it has in which slot",
	schema: z.object({ slots: z.record(z.string().max(60), z.string().max(200)) }),
});

/**
 * What a computer offers (plan 12): its OS as a need names it, hardware, and labels. An agent's spec or a remote run
 * that needs `os: windows` or a GPU is matched against it (`runnerMeets`).
 */
export const Capabilities = defineComponent({
	type: "Capabilities",
	about: "What a computer offers: OS, CPUs, memory, GPU, KVM, Docker and labels; agents and remote runs match on it",
	indexed: ["os", "labels"],
	schema: z.object({
		os: z.enum(["linux", "macos", "windows"]).nullable(),
		cpus: z.number().int().min(0),
		memGb: z.number().min(0),
		gpu: z.array(z.string().max(200)).max(16),
		kvm: z.boolean(),
		docker: z.boolean(),
		labels: z.array(z.string().min(1).max(60)).max(50),
	}),
});

/**
 * What a folder of Everything groups (plan 7): links to things kept where they are, never moved. Each is an entity
 * ref (`{ kind, id, label }`), so a doc, a file and a Jira issue can sit in one folder.
 */
export const Members = defineComponent({
	type: "Members",
	about: "The things a folder groups, linked and not moved: Everything's folders",
	schema: z.object({ refs: z.array(z.object({ kind: z.string().min(1).max(120), id: z.string().min(1).max(1000), label: z.string().max(500).optional() })).max(1000) }),
});

/** Where a thing is embedded (a chart in a doc, a pane, a chat): live, or as a dated snapshot (its own entity). */
export const UsedIn = defineComponent({
	type: "UsedIn",
	about: "Where it is embedded, live or as a dated snapshot: the chart's \"Used in\" list",
	schema: z.object({
		places: z
			.array(
				z.object({
					/** The place, by its key (`doc:…`, `conversation:…`). */
					key: z.string().min(1).max(700),
					label: z.string().max(300).optional(),
					as: z.enum(["live", "snapshot"]),
					/** The snapshot's entity id, for `snapshot`. */
					snapshot: z.string().max(300).optional(),
					at: z.iso.datetime(),
				}),
			)
			.max(500),
	}),
});

/** The steps of a mod's run as data (mods step 2): Report broken reads which step failed and why. */
export const RunLog = defineComponent({
	type: "RunLog",
	about: "A mod run's steps, each ok or failed, with its note: what Report broken reads",
	schema: z.object({
		steps: z.array(z.object({ type: z.string().max(40), id: z.string().max(40).nullable(), ms: z.number(), ok: z.boolean(), note: z.string().max(2000).nullable() })).max(400),
		error: z.string().max(4000).nullable(),
		trigger: z.string().max(200).nullable(),
		/** What its `ai` steps used (mods step 3); missing on older runs. */
		tokens: z.object({ input: z.number().int().min(0), output: z.number().int().min(0) }).optional(),
	}),
});

/**
 * Where a thing was made: the project, repo, commit and game build a clip was captured from, by whom, with which
 * capture recipe. Studio reads `build` to tell footage that shows an old version.
 */
export const Source = defineComponent({
	type: "Source",
	about: "Where it was made (project, repo, commit, build, who, recipe, when): Studio marks footage of an old build",
	indexed: ["build", "project_id"],
	schema: z.object({
		project_id: z.string().max(64).optional(),
		repo: z.string().max(200).optional(),
		commit: z.string().max(64).optional(),
		build: z.string().max(80).optional(),
		captured_by: z.string().max(120).optional(),
		recipe: z.string().max(200).optional(),
		captured_at: z.iso.datetime().optional(),
	}),
});

/** The project a task was started as (its container): what the task links to once work began. */
export const Project = defineComponent({ type: "Project", about: "The project it was started as", indexed: ["id"], schema: z.object({ id: z.string().min(1).max(64), slug: z.string().max(200).optional(), href: z.string().max(500).optional() }) });
/** Who a task is handed to: a rule of the crew, or one agent of the workspace. Unset: nobody yet. */
export const Agent = defineComponent({
	type: "Agent",
	about: "The rule or agent it is handed to",
	indexed: ["agentId", "ruleId", "whenFree"],
	schema: z.object({
		agentId: z.string().max(64).optional(),
		ruleId: z.string().max(64).optional(),
		whenFree: z.boolean().optional(),
		label: z.string().max(120).optional(),
		/** The model it works with, and the machine it runs on (unset: the workspace's own). */
		model: z.string().max(80).optional(),
		runnerId: z.string().max(64).optional(),
	}),
});
/** The doc a task's description is kept in; the task's `Text` is that doc's text. */
export const Doc = defineComponent({ type: "Doc", about: "The doc that holds its description", indexed: ["id"], schema: z.object({ id: z.string().min(1).max(64), href: z.string().max(500).optional() }) });
/** The repositories named on it (workspace repository ids); none: worked out when work starts. */
export const Repos = defineComponent({
	type: "Repos",
	about: "The repositories named on it",
	schema: z.object({ items: z.array(z.object({ id: z.string().min(1).max(64), name: z.string().max(200) })).max(20) }),
});
/** How much it matters: 1 low, 2 medium, 3 high (a task's impact score, which can go to 5). */
export const Priority = defineComponent({ type: "Priority", about: "How much it matters: 1 low to 3 high", indexed: ["level"], schema: z.object({ level: z.number().int().min(1).max(5) }) });
/** What was attached to it by hand (the `attached` links from it), as the reader may open them; labels are read when it is read. */
export const Attached = defineComponent({
	type: "Attached",
	about: "What was attached to it as context: feedback, docs, files, blocks, links",
	schema: z.object({
		items: z
			.array(z.object({ ref: z.string().min(1).max(700), kind: z.string().max(64), label: z.string().max(300), addedBy: z.string().max(64).nullable(), addedAt: z.iso.datetime() }))
			.max(200),
	}),
});
/**
 * Where a project stands for whoever reviews it: `plan` (a spec waits for Work), `working`, `question` (the agent waits
 * for an answer), `work` (ready to push, a pull request open or ready to merge) or `done`; with its criteria, its pull
 * request and a short summary.
 */
export const Review = defineComponent({
	type: "Review",
	about: "Where a project stands for review: plan, working, question, work or done",
	indexed: ["state"],
	schema: z.object({
		state: z.enum(["plan", "working", "question", "work", "done"]),
		criteriaDone: z.number().int().min(0),
		criteriaTotal: z.number().int().min(0),
		pr: z
			.object({ number: z.number().int(), url: z.string().max(2000), state: z.string().max(40), additions: z.number().int(), deletions: z.number().int(), checks: z.string().max(40).nullable() })
			.nullable()
			.optional(),
		summary: z.string().max(2000).optional(),
		question: z.string().max(2000).optional(),
	}),
});

export type TitleValue = z.infer<typeof Title.schema>;
export type MembersValue = z.infer<typeof Members.schema>;
export type TextValue = z.infer<typeof Text.schema>;
export type StatusValue = z.infer<typeof Status.schema>;
export type ContextValue = z.infer<typeof Context.schema>;

/** The core types, in the order Inspect lists them. */
export const CORE_COMPONENT_TYPES = [Title, Text, Status, Context, Chat, Preview, PersonalData, Schedule, Link, Assignee, Due, Tags, Owner, Files, Chart, Query, Actions, View, Capabilities, Members, UsedIn, RunLog, Source, Project, Agent, Review].map((def) => def.type);
