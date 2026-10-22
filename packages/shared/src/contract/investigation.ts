import { z } from "zod";
import { CONTEXT_LIMIT, ContextEntity, ContextPath } from "./context.ts";
import { AgentChoice, BlockRef, Container } from "./agent.ts";
import { InvestigationState } from "./sheet.ts";

/**
 * An investigation: a question an agent answers by reading repositories read-only, writing what it found into a doc
 * of the workspace (one from before posted onto a tab of its own). The tab (`sheetId`) is the investigation's id; its chat (`chatId`) is bound to that tab, and
 * a follow-up question is an ordinary message in it (`POST /v1/chats/{id}/messages`).
 */
export const Investigation = z
	.object({
		/** The investigation's tab, which is also its id. */
		sheetId: z.string(),
		/** The tab's name: the question, shortened. */
		name: z.string(),
		/** Null only when the chat is gone. */
		chatId: z.string().nullable(),
		question: z.string(),
		state: InvestigationState,
		/** Why it failed, in words; null otherwise. */
		error: z.string().nullable(),
		/** The blocks on the tab when its last turn ended; null while the first one runs. */
		blocksPosted: z.number().int().nullable(),
		createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		createdAt: z.string(),
		/** When the last turn ended (finished or failed); null while the first one runs. */
		finishedAt: z.string().nullable(),
		/** The doc it answers in; null for one from before, which posts to its own tab. */
		docId: z.string().nullable(),
		/** The first lines of its doc's Answer section when its last turn ended; null before, and for one with no doc. */
		answer: z.string().nullable(),
	})
	.meta({ id: "Investigation" });
export type Investigation = z.infer<typeof Investigation>;

/** The investigations of a workspace the person may see, newest first. */
export const InvestigationList = z.object({ investigations: z.array(Investigation) }).meta({ id: "InvestigationList" });

export const CreateInvestigationBody = z
	.object({
		question: z.string().trim().min(1).max(20_000),
		/** Context blocks from any tab the person may open (`sheetId` null: the first tab). */
		blocks: z.array(BlockRef).max(50).optional(),
		/**
		 * The repositories to read, each put on the tab as a repository block. With none given: the repository blocks
		 * among `blocks`, else the workspace's pinned repositories. The agent only ever reads them (`mode` is taken for
		 * compatibility with `CreateContainerBody.repos` and does not make one writable here).
		 */
		repos: z.array(z.object({ repoId: z.string(), mode: z.enum(["worktree", "readonly"]).default("readonly") })).max(20).optional(),
		/** Files for this request only (paths as in `SendChatBody.attachments`); they are not put in the library. */
		attachments: z.array(z.string().max(1100)).max(100).optional(),
		/** Flows (and other monitors) given as context: each is described to the agent with its steps and its last failing run. */
		monitorIds: z.array(z.string().max(40)).max(10).optional(),
		/** Pinned blocks the person took out of the request: left out of the question's context. */
		excludedPins: z.array(z.string().max(200)).max(200).optional(),
		/** Things and files given as context, as a chat message takes them (`SendChatBody.context`). */
		context: z.array(ContextEntity).max(CONTEXT_LIMIT).optional(),
		contextPaths: z.array(ContextPath).max(CONTEXT_LIMIT).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "CreateInvestigationBody" });

/** Going on from an investigation: start work, write a spec, or build a prototype, with every block of its tab as context. */
export const ContinueInvestigationBody = z
	.object({
		as: z.enum(["work", "spec", "prototype"]),
		/** What the person adds in their own words. */
		text: z.string().trim().max(20_000).optional(),
		/** The title of the agent's suggested next step (a `next` chat action) this follows. */
		suggestion: z.string().trim().max(140).optional(),
		...AgentChoice.shape,
	})
	.meta({ id: "ContinueInvestigationBody" });

/** `project`: the project that was made (`work`: flow `direct`, `spec`: flow `spec`). `prototype`: the prototype block made in the prototype library (placed at the end of the investigation's doc, when it has one), whose own chat got the request; `sheetId` is the tab that keeps it (null: the workspace's first tab). It is never put on a canvas. */
export const ContinueInvestigationResult = z
	.discriminatedUnion("kind", [z.object({ kind: z.literal("project"), container: Container }), z.object({ kind: z.literal("prototype"), sheetId: z.string().nullable(), blockId: z.string(), chatId: z.string() })])
	.meta({ id: "ContinueInvestigationResult" });
export type ContinueInvestigationResult = z.infer<typeof ContinueInvestigationResult>;
