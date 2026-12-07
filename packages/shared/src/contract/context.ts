import { z } from "zod";
import { BlockId, BlockPath, SheetId } from "../canvas/model.ts";
import { RANGE_MAX } from "../entity/conversation-range.ts";
import { MOD_KIND_PATTERN } from "../entity/mod-kinds.ts";
import { CORE_STORE_KINDS, ENTITY_KINDS, type EntityKind, type EntityRef } from "../entity/ref.ts";

/** A path under the workspace home given as context ("this file"): a note, a doc, an upload, a prototype's page, a repository file under `repos/`. */
export const ContextPath = BlockPath.refine((p) => p !== "", "a path is required").meta({ id: "ContextPath" });
export type ContextPath = z.infer<typeof ContextPath>;

const IsoTime = z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v)), "not a time");
const Seq = z.number().int().min(0);

/** Which messages of a conversation go in as context (`ConversationRange` in `entity/conversation-range.ts`). */
export const ConversationRangeSchema = z
	.discriminatedUnion("kind", [
		z.object({ kind: z.literal("recent"), count: z.number().int().min(1).max(RANGE_MAX) }),
		z.object({ kind: z.literal("today"), since: IsoTime.optional() }),
		z.object({ kind: z.literal("from"), seq: Seq }),
		z.object({ kind: z.literal("selected"), seqs: z.array(Seq).min(1).max(RANGE_MAX) }),
		z.object({ kind: z.literal("thread"), seq: Seq }),
		z.object({ kind: z.literal("dates"), from: IsoTime, to: IsoTime }),
	])
	.meta({ id: "ConversationRange" });

/** A kind given as context: one of the registry's, a store kind of the core's (`chart`) or a mod's (`jira.issue`), which the API looks up in the store. */
const ContextKind = z.union([z.enum(ENTITY_KINDS), z.enum(CORE_STORE_KINDS), z.string().regex(MOD_KIND_PATTERN)]) as unknown as z.ZodType<EntityKind>;

/**
 * A thing given as context (`EntityRef`): a doc, a block of a sheet, a canvas, a file, a repository and a ref in it,
 * a monitor, a stat. The API resolves it, with everything it depends on, into the files the agent reads. Ids are
 * looked up in the documents and rows the sender may open; a workspace file's id is its path, checked like any path.
 */
export const ContextEntity = z
	.object({
		kind: ContextKind,
		id: z.string().min(1).max(600),
		label: z.string().max(300).optional(),
		blockType: z.string().regex(/^[a-z]{1,40}$/).optional(),
		scope: z.object({ sheetId: SheetId.nullable().optional(), containerId: z.string().max(64).nullable().optional(), repoId: z.string().max(64).optional() }).optional(),
		repo: z
			.object({
				repoId: z.string().min(1).max(64),
				ref: z.object({ type: z.enum(["branch", "pr", "commit", "issue"]), name: z.string().min(1).max(250), number: z.number().int().positive().optional() }).optional(),
				path: BlockPath.optional(),
				lines: z.object({ from: z.number().int().min(1), to: z.number().int().min(1).optional() }).optional(),
			})
			.optional(),
		/** A doc's section headings, a prototype's screen ids: what of it is meant. */
		parts: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
		/** A conversation's messages that are meant; left out, its recent ones. */
		range: ConversationRangeSchema.optional(),
	})
	.superRefine((value, ctx) => {
		// A block is named by its id; a workspace file by a path inside the workspace.
		if (value.kind === "block" && !BlockId.safeParse(value.id).success) ctx.addIssue({ code: "custom", path: ["id"], message: "not a block id" });
		if (value.kind === "file" && !value.repo && !ContextPath.safeParse(value.id).success) ctx.addIssue({ code: "custom", path: ["id"], message: "must be a relative path inside the workspace" });
	})
	.meta({ id: "ContextEntity" });
export type ContextEntity = z.infer<typeof ContextEntity>;

/** One thing a project was given (`.yard/context.json`, and the project's page): what it is, what pulled it in, and its files there. */
export const ContextManifestEntry = z
	.object({
		key: z.string().max(700),
		kind: z.string().max(60),
		title: z.string().max(300),
		/** The thing that depends on it, by key; absent when it was given. */
		via: z.string().max(700).optional(),
		/** Its files in the project's directory (a repository's under its checkout). */
		files: z.array(z.string().max(600)).max(200),
		about: z.string().max(1000).optional(),
	})
	.meta({ id: "ContextManifestEntry" });
export type ContextManifestEntry = z.infer<typeof ContextManifestEntry>;
/** A thing as a request sends it: what the API resolves, without what only the browser keeps (an address, a version). */
export function contextEntityOf(ref: EntityRef): ContextEntity {
	return {
		kind: ref.kind,
		id: ref.id,
		...(ref.label ? { label: ref.label.slice(0, 300) } : {}),
		...(ref.blockType ? { blockType: ref.blockType } : {}),
		...(ref.scope ? { scope: ref.scope } : {}),
		...(ref.repo ? { repo: ref.repo } : {}),
		...(ref.parts?.length ? { parts: ref.parts } : {}),
		...(ref.range && ref.kind === "conversation" ? { range: ref.range } : {}),
	};
}

/** What a request may give as context: things, and files by their paths. */
export const CONTEXT_LIMIT = 100;

/**
 * What the composer's chips would give, sized before sending (`POST /v1/workspaces/{ws}/context/preview`): the same
 * fields a message sends (`context`, `contextPaths`), the model it would go to, and the chat it is written in (personal
 * fields allowed there are counted, the rest are not).
 */
export const ContextPreviewBody = z
	.object({
		context: z.array(ContextEntity).max(CONTEXT_LIMIT).default([]),
		contextPaths: z.array(ContextPath).max(CONTEXT_LIMIT).default([]),
		provider: z.string().max(40).optional(),
		model: z.string().max(80).optional(),
		chatId: z.string().max(64).optional(),
	})
	.meta({ id: "ContextPreviewBody" });
export type ContextPreviewBody = z.infer<typeof ContextPreviewBody>;

/** One thing asked about: what the agent would get of it, in tokens, with what it depends on. */
export const ContextPreviewItem = z
	.object({
		/** `context[i]` for the i-th thing, `path:<path>` for a file given by its path: the caller's chip is found by it. */
		key: z.string().max(700),
		title: z.string().max(300),
		/** Estimated tokens of its files and those it pulls in. 0 when it is hidden. */
		tokens: z.number().int().min(0),
		files: z.number().int().min(0),
		/** Some files could not be sized (the computer is offline, or a repository file): the estimate is low. */
		partial: z.boolean(),
		/** The agent would get none of it: not the sender's to open, gone, or not context. Counted as 0. */
		hidden: z.enum(["no access", "missing", "not context"]).nullable(),
		/** Personal fields the AI would not read in this chat (`PersonalData`); they are not counted. */
		hiddenFields: z.number().int().min(0),
	})
	.meta({ id: "ContextPreviewItem" });
export type ContextPreviewItem = z.infer<typeof ContextPreviewItem>;

/** The chips' sizes and their total (each file once) against the model's budget. */
export const ContextPreview = z
	.object({
		items: z.array(ContextPreviewItem),
		/** Every file once, even when two chips share it. */
		total: z.number().int().min(0),
		budget: z.number().int().min(1),
		partial: z.boolean(),
	})
	.meta({ id: "ContextPreview" });
export type ContextPreview = z.infer<typeof ContextPreview>;
