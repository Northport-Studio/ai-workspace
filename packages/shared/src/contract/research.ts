/**
 * The research library (wave 17, `.yard/sources/research/design.md`): research docs are ordinary docs plus a `research`
 * row the API keeps as their index (layer, category, tags, trust, sharing, sources, uses). Examples are their own
 * bundles (`.yard/research/examples/<slug>.yexample/`, kind `example`) with an `example.json` manifest
 * (`ExampleManifest`, schema `yard/example@1`). The files stay the source of truth; the runner writes them.
 */
import { z } from "zod";
import { AgentChoice } from "./agent-accounts.ts";

export const RESEARCH_LAYERS = ["foundation", "topic", "deep"] as const;
export const ResearchLayer = z.enum(RESEARCH_LAYERS).meta({ id: "ResearchLayer" });
export type ResearchLayer = z.infer<typeof ResearchLayer>;

/** `project`: only its home project; `projects`: shared with chosen projects; `org`: all of the org. */
export const ResearchScope = z.enum(["project", "projects", "org"]).meta({ id: "ResearchScope" });
export type ResearchScope = z.infer<typeof ResearchScope>;

export const ResearchConfidence = z.enum(["low", "medium", "high"]).meta({ id: "ResearchConfidence" });
export type ResearchConfidence = z.infer<typeof ResearchConfidence>;

export const ResearchSourceKind = z.enum(["web", "paper", "doc", "repo", "file", "other"]).meta({ id: "ResearchSourceKind" });
export type ResearchSourceKind = z.infer<typeof ResearchSourceKind>;

export const EXAMPLE_KINDS = ["scene", "model", "animation", "material", "shader", "web", "test", "other"] as const;
/** The kinds Yard knows; mods may add more, so a manifest takes any short slug and the viewer falls back to `other`. */
export const ExampleKind = z
	.string()
	.regex(/^[a-z][a-z0-9-]{0,31}$/, "a short lowercase kind: scene, model, animation, material, shader, web, test, other")
	.meta({ id: "ExampleKind" });
export type ExampleKind = z.infer<typeof ExampleKind>;

export const ExampleStatus = z.enum(["building", "ready", "failed"]).meta({ id: "ExampleStatus" });
export type ExampleStatus = z.infer<typeof ExampleStatus>;

export const ShareVersionMode = z.enum(["latest", "pinned"]).meta({ id: "ResearchShareVersionMode" });
export type ShareVersionMode = z.infer<typeof ShareVersionMode>;

/** A slash path, `Rendering/Shadows`: parts of 1–60 characters, at most 6 deep. */
export const ResearchCategory = z
	.string()
	.trim()
	.min(1)
	.max(200)
	.refine((c) => {
		const parts = c.split("/").map((p) => p.trim());
		return parts.length <= 6 && parts.every((p) => p.length >= 1 && p.length <= 60);
	}, "a slash path like Rendering/Shadows")
	.transform((c) =>
		c
			.split("/")
			.map((p) => p.trim())
			.join("/"),
	);

const Tag = z.string().trim().min(1).max(40);
const Url = z.string().trim().max(2000);

/**
 * How the viewer shows an example: `auto` (by its kind and entry file), `three` (the 3D viewport), `web` (its page in
 * the locked sandbox), `files` (its files, each in its own preview), or a mod's viewer by its view key (`<mod>/<view>`,
 * a view in the `research.example` slot). A viewer that is not there falls back to `auto`.
 */
export const EXAMPLE_VIEWERS = ["auto", "three", "web", "files"] as const;
export const ExampleViewerChoice = z
	.string()
	.trim()
	.regex(/^(auto|three|web|files|[a-z0-9][\w.-]{0,63}\/[\w.-]{1,80})$/, "auto, three, web, files or a mod's viewer as <mod>/<view>")
	.meta({ id: "ExampleViewerChoice" });
export type ExampleViewerChoice = z.infer<typeof ExampleViewerChoice>;

/** The `example.json` of an example bundle (`yard/example@1`). */
export const EXAMPLE_SCHEMA = "yard/example@1";
export const ExampleManifest = z
	.object({
		schema: z.literal(EXAMPLE_SCHEMA).default(EXAMPLE_SCHEMA),
		/** The `res_…` it illustrates. */
		research: z.string().max(64).optional(),
		kind: ExampleKind,
		title: z.string().trim().min(1).max(200),
		/** The file the viewer opens, relative to the bundle (`scene.glb`, `index.html`). */
		entry: z.string().max(400).optional(),
		/** How it is shown; `auto` when left out. */
		viewer: ExampleViewerChoice.optional(),
		/** Knobs the viewer shows: name → { value, min?, max?, step?, options? }. */
		params: z
			.record(
				z.string().max(60),
				z.object({ value: z.union([z.number(), z.string(), z.boolean()]), min: z.number().optional(), max: z.number().optional(), step: z.number().optional(), options: z.array(z.string().max(60)).max(50).optional(), label: z.string().max(80).optional() }),
			)
			.default({}),
		/** What was measured (`frameMs: 4.2`, `drawCalls: 120`). */
		measurements: z.record(z.string().max(60), z.union([z.number(), z.string()])).default({}),
		/** Source numbers of the research doc (`[1, 3]`) it rests on. */
		citations: z.array(z.number().int().min(1).max(999)).max(100).default([]),
		/** Where it came from (`made by SHED-41`). */
		madeBy: z.object({ item: z.string().max(40).optional(), run: z.string().max(64).optional(), agent: z.string().max(80).optional() }).optional(),
	})
	.meta({ id: "ExampleManifest" });
export type ExampleManifest = z.infer<typeof ExampleManifest>;

export const ResearchSource = z
	.object({
		/** Its number in the doc, from 1. */
		n: z.number().int().min(1),
		title: z.string(),
		/** Who wrote it and when ("Olsson, Billeter and Assarsson, 2012"); null when it was filed without. */
		by: z.string().nullable(),
		/** What it shows, in a sentence; null when it was filed without. */
		note: z.string().nullable(),
		url: z.string().nullable(),
		kind: ResearchSourceKind,
		accessedAt: z.string().nullable(),
	})
	.meta({ id: "ResearchSource" });
export type ResearchSource = z.infer<typeof ResearchSource>;

/** The longest source line: its title, and with `|` between them who wrote it and what it shows. */
export const SOURCE_TITLE_MAX = 800;

/** A source line read into its parts: `<title> | <authors, year> | <what it shows>`. Only the title is needed. */
export function sourceParts(line: string): { title: string; by: string | null; note: string | null } {
	const [title = "", by = "", ...note] = line.split(/\s+\|\s+/).map((part) => part.trim());
	return { title, by: by || null, note: note.filter(Boolean).join(" | ") || null };
}

/** Where papers live: a source filed with no kind is one when its address is there, or is a PDF. */
const PAPER_HOST = /(^|\.)(arxiv\.org|doi\.org|biorxiv\.org|medrxiv\.org|openreview\.net|aclanthology\.org|semanticscholar\.org|ncbi\.nlm\.nih\.gov|pubmed\.gov|jstor\.org|ssrn\.com|dl\.acm\.org|ieeexplore\.ieee\.org|link\.springer\.com|sciencedirect\.com|nature\.com|science\.org|usenix\.org|proceedings\.mlr\.press|papers\.nips\.cc|proceedings\.neurips\.cc|openaccess\.thecvf\.com|jmlr\.org|hal\.science|zenodo\.org)$/i;
export function sourceKindOf(url: string | null | undefined): ResearchSourceKind {
	if (!url) return "other";
	try {
		const at = new URL(url);
		if (PAPER_HOST.test(at.hostname) || /\.pdf$/i.test(at.pathname)) return "paper";
		return /(^|\.)(github|gitlab)\.com$/i.test(at.hostname) ? "repo" : "web";
	} catch {
		return "other";
	}
}

/** A source as it is filed: numbered in the order given. */
export const ResearchSourceInput = z
	.object({
		/** `<title>`, or `<title> | <authors, year> | <what it shows>` (`sourceParts`). */
		title: z.string().trim().min(1).max(SOURCE_TITLE_MAX),
		url: Url.optional(),
		/** Default: read from the address (`sourceKindOf`). */
		kind: ResearchSourceKind.optional(),
		accessedAt: z.iso.datetime({ offset: true }).optional(),
	})
	.meta({ id: "ResearchSourceInput" });
export type ResearchSourceInput = z.input<typeof ResearchSourceInput>;

/** A project tag: the project's key and name (`madeIn`, shares). */
export const ResearchProjectTag = z.object({ id: z.string(), key: z.string().nullable(), name: z.string() }).meta({ id: "ResearchProjectTag" });
export type ResearchProjectTag = z.infer<typeof ResearchProjectTag>;

export const ResearchShare = z
	.object({
		project: ResearchProjectTag,
		versionMode: ShareVersionMode,
		pinnedVersion: z.number().int().nullable(),
		canEdit: z.boolean(),
		addedAt: z.string(),
	})
	.meta({ id: "ResearchShare" });
export type ResearchShare = z.infer<typeof ResearchShare>;

/** A project research is shared with, as a list row carries it. */
export const ResearchSharedWith = ResearchShare.pick({ project: true, versionMode: true, pinnedVersion: true }).meta({ id: "ResearchSharedWith" });
export type ResearchSharedWith = z.infer<typeof ResearchSharedWith>;

export const ResearchUse = z
	.object({
		id: z.string(),
		project: ResearchProjectTag,
		runId: z.string().nullable(),
		objectId: z.string().nullable(),
		/** The object's title (an item's `KEY-n title`, a file's path). */
		objectTitle: z.string().nullable(),
		objectKind: z.string().nullable(),
		version: z.number().int(),
		at: z.string(),
	})
	.meta({ id: "ResearchUse" });
export type ResearchUse = z.infer<typeof ResearchUse>;

export const ResearchExample = z
	.object({
		id: z.string(),
		researchId: z.string(),
		/** The `object` row (kind `example`): its files are at `/v1/objects/{objectId}/tree` and `/file`. */
		objectId: z.string().nullable(),
		/** The project its bundle is in. */
		projectId: z.string(),
		kind: ExampleKind,
		title: z.string(),
		/** The bundle, relative to the project home: `.yard/research/examples/<slug>.yexample`. */
		path: z.string(),
		status: ExampleStatus,
		madeBy: z.string().nullable(),
		createdAt: z.string(),
	})
	.meta({ id: "ResearchExample" });
export type ResearchExample = z.infer<typeof ResearchExample>;

/** Where the caller sees it from: its own project's, shared with it, or the org's. */
export const ResearchVia = z.enum(["own", "shared", "org"]).meta({ id: "ResearchVia" });
export type ResearchVia = z.infer<typeof ResearchVia>;

/** One research doc in a list. */
export const Research = z
	.object({
		id: z.string(),
		orgId: z.string(),
		/** The project whose files hold it (the org research library project for org-level research). */
		homeProjectId: z.string(),
		/** The project tag it keeps when moved to org level; for project research, its home. */
		madeIn: z.union([ResearchProjectTag, z.null()]),
		docId: z.string(),
		objectId: z.string().nullable(),
		title: z.string(),
		summary: z.string().nullable(),
		layer: ResearchLayer,
		category: z.string(),
		tags: z.array(z.string()),
		scope: ResearchScope,
		version: z.number().int(),
		confidence: ResearchConfidence.nullable(),
		lastCheckedAt: z.string().nullable(),
		refreshDays: z.number().int().nullable(),
		/** `lastCheckedAt + refreshDays` is past (never checked counts from `updatedAt`). */
		stale: z.boolean(),
		reviewerId: z.string().nullable(),
		agentsCanCite: z.boolean(),
		madeBy: z.string().nullable(),
		createdAt: z.string(),
		updatedAt: z.string(),
		/** Set in a project's library: how the project sees it. */
		via: ResearchVia.optional(),
		/** Set when shared with the project pinned: the version it sees, and whether a newer one is out. */
		pinnedVersion: z.number().int().nullable().optional(),
		newerVersion: z.boolean().optional(),
		/** The caller may change it (edit on the home project, or a share with `canEdit`). */
		canEdit: z.boolean(),
		uses: z.number().int(),
		examples: z.number().int(),
		/** How many numbered sources it has. */
		sourceCount: z.number().int(),
		/** The projects it is shared with (scope `projects`); empty otherwise. */
		sharedWith: z.array(ResearchSharedWith),
	})
	.meta({ id: "Research" });
export type Research = z.infer<typeof Research>;

export const ResearchDetail = Research.extend({
	/** The doc's Markdown, from its file (null when the runner is offline). */
	markdown: z.string().nullable(),
	sources: z.array(ResearchSource),
	shares: z.array(ResearchShare),
	uses: z.number().int(),
	recentUses: z.array(ResearchUse),
	exampleList: z.array(ResearchExample),
	/** Its neighbours the caller can see: first the research its text links to (`linked`), then a few with a shared category or tag. */
	related: z.array(Research.pick({ id: true, title: true, summary: true, docId: true, homeProjectId: true, layer: true, category: true, version: true, stale: true }).extend({ linked: z.boolean() })),
}).meta({ id: "ResearchDetail" });
export type ResearchDetail = z.infer<typeof ResearchDetail>;

const flag = z.enum(["1", "0", "true", "false"]).transform((v) => v === "1" || v === "true");

export const ResearchListQuery = z.object({
	/** `mine`: the project's own; `withShared`: own and shared with it; `org`: org-level only. Default: all three. */
	scope: z.enum(["mine", "withShared", "org", "all"]).optional(),
	layer: ResearchLayer.optional(),
	/** A category and everything under it. */
	category: z.string().max(200).optional(),
	tag: z.string().max(40).optional(),
	/** In the title, summary, category or tags. */
	q: z.string().max(200).optional(),
	stale: flag.optional(),
	limit: z.coerce.number().int().min(1).max(500).optional(),
});
export type ResearchListQuery = z.infer<typeof ResearchListQuery>;

export const ResearchCounts = z
	.object({
		total: z.number().int(),
		stale: z.number().int(),
		layers: z.record(z.string(), z.number().int()),
		/** Per full category path (a parent is not summed in; the web app folds the tree). */
		categories: z.record(z.string(), z.number().int()),
		via: z.record(z.string(), z.number().int()),
	})
	.meta({ id: "ResearchCounts" });
export type ResearchCounts = z.infer<typeof ResearchCounts>;

/**
 * Research that was asked for (`POST /v1/projects/{project}/research/ask`, `/research/{id}/refresh`): the chat an
 * agent works on it in, while it works, waits for an answer, or ended less than a day ago.
 */
export const ResearchAsked = z
	.object({
		chatId: z.string(),
		projectId: z.string(),
		topic: z.string(),
		/** Who asked; null when their account is gone. */
		by: z.object({ id: z.string(), name: z.string() }).nullable(),
		/** `asks`: the agent asked something and waits; `failed`: its last turn ended in an error. */
		status: z.enum(["working", "asks", "failed", "done"]),
		/** What the agent is doing right now ("Reading arxiv.org/…"), while it works. */
		step: z.string().nullable(),
		/** The doc it filed, once there is one. */
		made: z.object({ title: z.string(), docId: z.string() }).nullable().optional(),
		askedAt: z.string(),
	})
	.meta({ id: "ResearchAsked" });
export type ResearchAsked = z.infer<typeof ResearchAsked>;

export const ResearchList = z
	.object({
		research: z.array(Research),
		/** What is being researched in the project now, newest first. */
		asked: z.array(ResearchAsked),
		/** Over everything the scope sees, before `layer`/`category`/`q`/`stale`. */
		counts: ResearchCounts,
		/** The org research library project, once made. */
		libraryProjectId: z.string().nullable(),
	})
	.meta({ id: "ResearchList" });
export type ResearchList = z.infer<typeof ResearchList>;

/** Per project in the org: what it made, shares, uses. */
export const OrgResearchProject = z
	.object({
		project: ResearchProjectTag,
		made: z.number().int(),
		shared: z.number().int(),
		uses: z.number().int(),
	})
	.meta({ id: "OrgResearchProject" });
export type OrgResearchProject = z.infer<typeof OrgResearchProject>;

export const OrgResearch = z
	.object({
		/** Org-level research (in the library project). */
		org: z.array(Research),
		/** Project research shared with other projects. */
		shared: z.array(Research),
		/** Research kept to the projects the caller sees. */
		own: z.array(Research),
		/** What is being researched now in the projects the caller sees, newest first. */
		asked: z.array(ResearchAsked),
		projects: z.array(OrgResearchProject),
		/** Shared or moved to org level in the last 7 days. */
		sharedThisWeek: z.number().int(),
		counts: ResearchCounts,
		libraryProjectId: z.string().nullable(),
	})
	.meta({ id: "OrgResearch" });
export type OrgResearch = z.infer<typeof OrgResearch>;

/** Markdown filed through the API (64 KiB: a box request carries at most that). */
const Markdown = z.string().max(60_000);

export const ResearchCreate = z
	.object({
		title: z.string().trim().min(1).max(200),
		layer: ResearchLayer.default("topic"),
		/** Default: the category the library already has that the research names, else `General`. */
		category: ResearchCategory.optional(),
		tags: z.array(Tag).max(30).default([]),
		/** `org` files it straight into the org research library project. */
		scope: z.enum(["project", "org"]).default("project"),
		summary: z.string().trim().max(2000).optional(),
		markdown: Markdown.default(""),
		sources: z.array(ResearchSourceInput).max(200).default([]),
		confidence: ResearchConfidence.optional(),
		refreshDays: z.number().int().min(1).max(3650).optional(),
	})
	.meta({ id: "ResearchCreate" });
export type ResearchCreate = z.input<typeof ResearchCreate>;

export const ResearchPatch = z
	.object({
		title: z.string().trim().min(1).max(200).optional(),
		summary: z.string().trim().max(2000).nullable().optional(),
		layer: ResearchLayer.optional(),
		category: ResearchCategory.optional(),
		tags: z.array(Tag).max(30).optional(),
		confidence: ResearchConfidence.nullable().optional(),
		refreshDays: z.number().int().min(1).max(3650).nullable().optional(),
		reviewerId: z.string().max(64).nullable().optional(),
		/** Marks it checked now (keeps it fresh). */
		checked: z.boolean().optional(),
		/** A new body: replaces the doc's page. */
		markdown: Markdown.optional(),
		/** A revision: bumps `version` (implied by `markdown` from a box). */
		newVersion: z.boolean().optional(),
	})
	.meta({ id: "ResearchPatch" });
export type ResearchPatch = z.input<typeof ResearchPatch>;

export const ResearchShareBody = z
	.object({
		scope: ResearchScope,
		/** With `projects`: the projects it is shared with (the others' shares are taken back). */
		projects: z
			.array(z.object({ projectId: z.string().max(64), versionMode: ShareVersionMode.default("latest"), canEdit: z.boolean().default(false) }))
			.max(200)
			.default([]),
		agentsCanCite: z.boolean().optional(),
	})
	.meta({ id: "ResearchShareBody" });
export type ResearchShareBody = z.input<typeof ResearchShareBody>;

export const ResearchUseBody = z
	.object({
		/** The project it was used in (default: its home). */
		projectId: z.string().max(64).optional(),
		runId: z.string().max(64).optional(),
		/** The item or file it informed. */
		objectId: z.string().max(64).optional(),
		/** Default: the version the project sees. */
		version: z.number().int().min(1).optional(),
	})
	.meta({ id: "ResearchUseBody" });
export type ResearchUseBody = z.input<typeof ResearchUseBody>;

export const ResearchSourcesBody = z.object({ sources: z.array(ResearchSourceInput).max(200) }).meta({ id: "ResearchSourcesBody" });
export type ResearchSourcesBody = z.input<typeof ResearchSourcesBody>;

/** A folder of a project's home, relative to it (`work/scene`), with no `..`. */
export const HomeFolder = z
	.string()
	.trim()
	.min(1)
	.max(500)
	.refine((p) => !p.startsWith("/") && !p.includes("\0") && !p.includes("\\") && p.split("/").every((part) => part !== "" && part !== "." && part !== ".." && part !== ".git"), "a folder relative to the project home, with no ..");

export const ResearchExampleCreate = z
	.object({
		kind: ExampleKind,
		title: z.string().trim().min(1).max(200),
		entry: z.string().max(400).optional(),
		viewer: ExampleViewerChoice.optional(),
		params: ExampleManifest.shape.params.optional(),
		measurements: ExampleManifest.shape.measurements.optional(),
		citations: ExampleManifest.shape.citations.optional(),
		/** The folder whose files the runner copies into the bundle; it must be on the research's home runner. */
		from: z.object({ projectId: z.string().max(64), dir: HomeFolder }).optional(),
	})
	.meta({ id: "ResearchExampleCreate" });
export type ResearchExampleCreate = z.input<typeof ResearchExampleCreate>;

export const ExampleFile = z.object({ path: z.string(), size: z.number().int(), url: z.string() }).meta({ id: "ResearchExampleFile" });
export type ExampleFile = z.infer<typeof ExampleFile>;

export const ResearchExampleDetail = ResearchExample.extend({
	/** Null when the runner is offline or the file does not parse. */
	manifest: ExampleManifest.nullable(),
	files: z.array(ExampleFile),
	research: Research.pick({ id: true, title: true, layer: true, category: true, version: true }),
}).meta({ id: "ResearchExampleDetail" });
export type ResearchExampleDetail = z.infer<typeof ResearchExampleDetail>;

export const ResearchDepth = z.enum(["overview", "details", "deep"]).meta({ id: "ResearchDepth" });
export type ResearchDepth = z.infer<typeof ResearchDepth>;

/** Asks an agent to research something: a topic, a question or a direction, in the person's own words. */
export const ResearchAsk = z
	.object({
		topic: z.string().trim().min(1).max(4000),
		/** The agent, account or model to ask; default: the project's. */
		...AgentChoice.shape,
	})
	.meta({ id: "ResearchAsk" });
export type ResearchAsk = z.infer<typeof ResearchAsk>;

/** The chat the agent works in: an ordinary chat of the person who asked. */
export const ResearchAskResult = z.object({ chatId: z.string() }).meta({ id: "ResearchAskResult" });
export type ResearchAskResult = z.infer<typeof ResearchAskResult>;

/** Refresh research: an agent re-checks its sources, in a chat of the person who asked, and updates the same doc as a new version. */
export const ResearchRefresh = z
	.object({
		/** What to look at again; default: everything. */
		purpose: z.string().trim().max(3000).optional(),
		/** The project the agent works in (one that sees the research and that the caller may change); default: the one it is reached through. */
		projectId: z.string().max(64).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "ResearchRefresh" });
export type ResearchRefresh = z.input<typeof ResearchRefresh>;

export const MoveToOrgResult = z.object({ research: Research, libraryProjectId: z.string() }).meta({ id: "ResearchMoveToOrgResult" });
export type MoveToOrgResult = z.infer<typeof MoveToOrgResult>;

/** Whether research is stale: `lastCheckedAt` (or `updatedAt` when never checked) + `refreshDays` is past. */
export function isResearchStale(r: { lastCheckedAt: string | Date | null; updatedAt: string | Date; refreshDays: number | null }, now = Date.now()): boolean {
	if (r.refreshDays === null || r.refreshDays === undefined) return false;
	const from = new Date(r.lastCheckedAt ?? r.updatedAt).getTime();
	return from + r.refreshDays * 86_400_000 < now;
}
