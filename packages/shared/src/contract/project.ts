import { z } from "zod";

/** The colour tokens a project's dot can take (plan D, DM6). */
export const PROJECT_COLOURS = ["red", "orange", "amber", "green", "teal", "blue", "violet", "pink", "grey"] as const;
export const ProjectColour = z.enum(PROJECT_COLOURS).meta({ id: "ProjectColour" });
export type ProjectColour = z.infer<typeof ProjectColour>;

/** A project's key: 2–6 capital letters (digits after the first), unique in its org. Items are `KEY-n`. */
export const ProjectKey = z
	.string()
	.regex(/^[A-Z][A-Z0-9]{1,5}$/, "2 to 6 capital letters or digits, starting with a letter")
	.meta({ id: "ProjectKey" });

/** A project (what was a workspace: same row, same `ws_` id), as the new model names it. */
export const Project = z
	.object({
		id: z.string(),
		orgId: z.string(),
		slug: z.string(),
		name: z.string(),
		/** Null only until the `project-key` job has given it one. */
		key: z.string().nullable(),
		colour: ProjectColour,
		/** The last item number issued. */
		itemSeq: z.number().int(),
		migrationState: z.enum(["live", "pausing", "paused", "moving", "failed"]),
		createdAt: z.string(),
	})
	.meta({ id: "Project" });
export type Project = z.infer<typeof Project>;

export const ProjectList = z.object({ projects: z.array(Project) }).meta({ id: "ProjectList" });
export type ProjectList = z.infer<typeof ProjectList>;

/** A project's name, key or colour. A new key keeps the old one resolving (`project_key_history`). */
export const UpdateProjectBody = z
	.object({ name: z.string().trim().min(1).max(80).optional(), key: ProjectKey.optional(), colour: ProjectColour.optional() })
	.meta({ id: "UpdateProjectBody" });
export type UpdateProjectBody = z.infer<typeof UpdateProjectBody>;

export const ProjectKeyCheckBody = z.object({ key: z.string() }).meta({ id: "ProjectKeyCheckBody" });
export type ProjectKeyCheckBody = z.infer<typeof ProjectKeyCheckBody>;

/** Whether a key can be used for this project; when not, why, and a free one like it. */
export const ProjectKeyCheck = z
	.object({ ok: z.boolean(), reason: z.enum(["invalid", "taken"]).nullable(), suggestion: z.string() })
	.meta({ id: "ProjectKeyCheck" });
export type ProjectKeyCheck = z.infer<typeof ProjectKeyCheck>;
