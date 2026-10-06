import { z } from "zod";

/** Everything about a turn's prompt that is not content: what the API knows and sends a private runner. */
export const PromptRefs = z.object({
	mode: z.enum(["chat", "spec-draft", "implement"]),
	workspaceName: z.string(),
	/** The document the message was sent from: the sheet, or the project's canvas. */
	docId: z.string().max(200),
	/** Sheets the sender may open (besides `docId`): mirrors of their blocks are followed. */
	places: z.array(z.object({ docId: z.string().max(200), prefix: z.string().max(200), name: z.string().max(200) })).max(500),
	container: z.object({ slug: z.string(), title: z.string(), status: z.enum(["creating", "draft", "ready", "done"]), autoPush: z.boolean().optional(), autoOpenPr: z.boolean().optional() }).optional(),
	repos: z.array(z.object({ slug: z.string(), fullName: z.string(), branch: z.string(), mode: z.enum(["worktree", "readonly"]).optional(), linkBranch: z.string().optional(), readOnly: z.boolean().optional() })).max(200),
	sheet: z.object({ name: z.string(), dir: z.string() }).optional(),
	contextBlockIds: z.array(z.string()).max(2000),
	attachments: z.array(z.string()).max(200),
	sender: z.string(),
	/** A turn that carries on one that was cut off: Yard speaks, with the resume message. */
	resumes: z.boolean().optional(),
	/** With `resumes`: what Yard tells the agent instead of the resume message (the background work that ended). */
	resumeText: z.string().max(20_000).optional(),
	/** What the box can do, and what the sender may change about it (`PromptEnvironment`). */
	environment: z.object({ runnerKind: z.enum(["official", "official-pro", "org", "personal"]), driver: z.enum(["docker", "process"]), gpu: z.boolean(), gpuOnRunner: z.boolean(), canManageWorkspace: z.boolean() }).optional(),
	/** Background work of the chat still running. */
	background: z.array(z.object({ command: z.string(), startedAt: z.string() })).max(200).optional(),
});
export type PromptRefs = z.infer<typeof PromptRefs>;
