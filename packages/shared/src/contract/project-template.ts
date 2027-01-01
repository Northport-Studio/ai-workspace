import { z } from "zod";
import { Project, ProjectColour, ProjectKey } from "./project.ts";

/** What a project is made with (New project → Parts, plan O §2.2). */
export const PROJECT_PARTS = ["items", "docs", "files", "prototypes", "channel", "automations", "app", "photos"] as const;
export const ProjectPart = z.enum(PROJECT_PARTS).meta({ id: "ProjectPart" });
export type ProjectPart = z.infer<typeof ProjectPart>;

/** A repository a template suggests: a new one, a fork of `url`, or a worktree of one the org has (on `base`). */
export const ProjectTemplateRepo = z
	.object({ kind: z.enum(["new", "fork", "worktree"]), name: z.string().max(100).optional(), url: z.string().max(300).optional(), base: z.string().max(200).optional() })
	.meta({ id: "ProjectTemplateRepo" });
export type ProjectTemplateRepo = z.infer<typeof ProjectTemplateRepo>;

export const ProjectTemplateItem = z
	.object({ title: z.string().trim().min(1).max(200), kind: z.enum(["task", "goal"]).optional(), body: z.string().max(20_000).optional() })
	.meta({ id: "ProjectTemplateItem" });
export type ProjectTemplateItem = z.infer<typeof ProjectTemplateItem>;

export const ProjectTemplateAutomation = z.object({ name: z.string().trim().min(1).max(100), flow: z.string().max(50_000) }).meta({ id: "ProjectTemplateAutomation" });
export type ProjectTemplateAutomation = z.infer<typeof ProjectTemplateAutomation>;

/** A template a new project can start from: a built-in (`builtIn`, `orgId` null) or one of the org's own. */
export const ProjectTemplate = z
	.object({
		id: z.string(),
		orgId: z.string().nullable(),
		builtIn: z.boolean(),
		slug: z.string(),
		name: z.string(),
		description: z.string(),
		parts: z.array(ProjectPart),
		repos: z.array(ProjectTemplateRepo),
		automations: z.array(ProjectTemplateAutomation),
		items: z.array(ProjectTemplateItem),
		createdAt: z.string(),
	})
	.meta({ id: "ProjectTemplate" });
export type ProjectTemplate = z.infer<typeof ProjectTemplate>;

export const ProjectTemplateList = z.object({ templates: z.array(ProjectTemplate) }).meta({ id: "ProjectTemplateList" });
export type ProjectTemplateList = z.infer<typeof ProjectTemplateList>;

const TemplateSlug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/, "lower-case letters, digits and dashes");

/** An org's own template. `slug` defaults to one made from the name. */
export const CreateProjectTemplateBody = z
	.object({
		name: z.string().trim().min(1).max(80),
		slug: TemplateSlug.optional(),
		description: z.string().max(500).default(""),
		parts: z.array(ProjectPart).min(1),
		repos: z.array(ProjectTemplateRepo).max(20).default([]),
		automations: z.array(ProjectTemplateAutomation).max(50).default([]),
		items: z.array(ProjectTemplateItem).max(200).default([]),
	})
	.meta({ id: "CreateProjectTemplateBody" });
export type CreateProjectTemplateBody = z.infer<typeof CreateProjectTemplateBody>;

/** "Save as template" on a project: its parts and repositories (as worktrees of them) under a new name. */
export const SaveAsTemplateBody = z
	.object({ name: z.string().trim().min(1).max(80), slug: TemplateSlug.optional(), description: z.string().max(500).default("") })
	.meta({ id: "SaveAsTemplateBody" });
export type SaveAsTemplateBody = z.infer<typeof SaveAsTemplateBody>;

/** A repository of the org to put in the new project; it is cloned on the project's computer after the project is made. */
export const CreateProjectRepo = z.object({ repoId: z.string(), branch: z.string().max(200).optional(), main: z.boolean().optional() }).meta({ id: "CreateProjectRepo" });
export type CreateProjectRepo = z.infer<typeof CreateProjectRepo>;

/** What the new project may use: machines (`workspace_runner`), the caller's own agent accounts, and the org's secrets by `secret_name` id. */
export const CreateProjectGrants = z
	.object({
		machines: z.array(z.string()).max(50).default([]),
		agentAccounts: z.array(z.string()).max(50).default([]),
		secrets: z.array(z.string()).max(200).default([]),
	})
	.meta({ id: "CreateProjectGrants" });
export type CreateProjectGrants = z.infer<typeof CreateProjectGrants>;

/**
 * New project (plan O, O4): made in one transaction with its key, parts, repositories and grants. `runnerId` is the
 * computer its home goes on. `key` defaults to one made from the name; `parts` to the template's, else every part.
 */
export const CreateProjectInput = z
	.object({
		name: z.string().trim().min(1).max(60),
		key: ProjectKey.optional(),
		colour: ProjectColour.optional(),
		runnerId: z.string(),
		templateId: z.string().optional(),
		parts: z.array(ProjectPart).min(1).optional(),
		repos: z.array(CreateProjectRepo).max(20).default([]),
		grants: CreateProjectGrants.default({ machines: [], agentAccounts: [], secrets: [] }),
	})
	.meta({ id: "CreateProjectInput" });
export type CreateProjectInput = z.infer<typeof CreateProjectInput>;

export const CreateProjectResult = z
	.object({
		project: Project,
		parts: z.array(ProjectPart),
		templateId: z.string().nullable(),
		/** Each repository's clone, as it stands when the answer goes out (`cloning` while the computer clones it). */
		repos: z.array(z.object({ repoId: z.string(), status: z.enum(["cloning", "ready", "error"]) })),
		grants: z.object({ machines: z.number().int(), agentAccounts: z.number().int(), secrets: z.number().int() }),
		items: z.number().int(),
	})
	.meta({ id: "CreateProjectResult" });
export type CreateProjectResult = z.infer<typeof CreateProjectResult>;

/**
 * Duplicate project: a new project with the source's settings, parts, saved views (shared ones and the caller's own),
 * repositories (cloned again), machines, the caller's agent accounts on it and its secrets. Items are copied only with
 * `items` (open ones, as planned, under new numbers). `runnerId` defaults to the source's computer.
 */
export const DuplicateProjectBody = z
	.object({
		name: z.string().trim().min(1).max(60),
		key: ProjectKey.optional(),
		runnerId: z.string().optional(),
		items: z.boolean().default(false),
	})
	.meta({ id: "DuplicateProjectBody" });
export type DuplicateProjectBody = z.infer<typeof DuplicateProjectBody>;

export const DuplicateProjectResult = CreateProjectResult.extend({
	/** The project it was copied from. */
	sourceId: z.string(),
	/** Saved views copied. */
	views: z.number().int(),
}).meta({ id: "DuplicateProjectResult" });
export type DuplicateProjectResult = z.infer<typeof DuplicateProjectResult>;
