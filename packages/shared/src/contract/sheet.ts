import { z } from "zod";

/** Who may open a canvas or a document of docs: everyone with access to the workspace, or only the people on its list (and workspace owners). */
export const SheetAccess = z.enum(["workspace", "restricted"]);
export type SheetAccess = z.infer<typeof SheetAccess>;

/**
 * `canvas`: a free-form canvas, given to a chat or to work whole as context (its blocks are not picked singly).
 * `investigation`: an investigation's record (one from before investigations answered in docs posted to it as a canvas).
 * `tab`: a document of docs kept apart from the workspace's own: a restricted one (the workspace's own document is open
 * to everyone in it), or a board's from before boards went that is still to be merged into the workspace's.
 */
export const SheetKind = z.enum(["tab", "investigation", "canvas"]);
export type SheetKind = z.infer<typeof SheetKind>;

/** `running`: its agent works (or waits to). `finished`: the last turn ended with an answer in its doc (one from before: with blocks on the tab). `failed`: it did not; `error` says why. */
export const InvestigationState = z.enum(["running", "finished", "failed"]);
export type InvestigationState = z.infer<typeof InvestigationState>;

/** What an investigation tab carries: the question, the chat it is answered in, and how that stands. */
export const SheetInvestigation = z
	.object({
		question: z.string(),
		/** The investigation's own chat (bound to the tab); null only when the chat is gone. */
		chatId: z.string().nullable(),
		state: InvestigationState,
		/** When the last turn ended (finished or failed); null while the first one runs. */
		finishedAt: z.string().nullable(),
		/** Why it failed, in words; null otherwise. */
		error: z.string().nullable(),
		/** The blocks on the tab when its last turn ended; null while the first one runs. With a doc: the blocks of the canvases embedded in it, null when it has none. */
		blocksPosted: z.number().int().nullable(),
		/**
		 * The doc the investigation answers in. Such an investigation is not a canvas: the docs list its doc, and the
		 * investigation opens there. Null for one from before, which posts to this sheet.
		 */
		docId: z.string().nullable(),
		/** The first lines of the doc's Answer section when the last turn ended; null before, and without a doc. */
		answer: z.string().nullable(),
	})
	.meta({ id: "SheetInvestigation" });
export type SheetInvestigation = z.infer<typeof SheetInvestigation>;

/**
 * A document of the workspace, as the person asking may see it: a canvas, an investigation, or a document of docs.
 * The first is the workspace's own document (its docs and library): its `id` is null and it cannot be renamed, moved or
 * deleted. Who may open a sheet is its own to say (`access`).
 */
export const Sheet = z
	.object({
		id: z.string().nullable(),
		name: z.string(),
		/** Its collaborative document: `ws:<workspaceId>` for the first sheet, `sheet:<workspaceId>:<id>` for the others. */
		docId: z.string(),
		/** What this person may do on it. */
		role: z.enum(["owner", "editor", "viewer"]),
		/** May delete it. */
		canManage: z.boolean(),
		createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		kind: SheetKind,
		/** Set on an investigation tab, null on every other. */
		investigation: SheetInvestigation.nullable(),
		/** Who may open it: the whole workspace, or only the people on its list (and workspace owners). */
		access: SheetAccess,
	})
	.meta({ id: "Sheet" });
export type Sheet = z.infer<typeof Sheet>;

/** The workspace's sheets this person may open, the workspace's own document first. */
export const SheetList = z.object({ sheets: z.array(Sheet) }).meta({ id: "SheetList" });

/**
 * The workspace's docs and prototypes, as the sidebar and the overview pages list them. `sheetId` is the document each
 * is kept in: null for the workspace's own, a sheet of kind `tab` for a restricted one (or one still to be merged).
 */
export const Library = z
	.object({
		docs: z.array(z.object({ id: z.string(), title: z.string(), untitled: z.boolean(), archived: z.boolean(), excerpt: z.string(), createdAt: z.string().nullable(), sheetId: z.string().nullable() })),
		prototypes: z.array(z.object({ id: z.string(), title: z.string(), archived: z.boolean(), round: z.number(), image: z.string().nullable(), sheetId: z.string().nullable() })),
	})
	.meta({ id: "Library" });
export type Library = z.infer<typeof Library>;

/** A new canvas. */
export const CreateSheetBody = z.object({ name: z.string().trim().min(1).max(60) }).meta({ id: "CreateSheetBody" });

export const UpdateSheetBody = z
	.object({
		name: z.string().trim().min(1).max(60).optional(),
		/** Its place among the workspace's sheets, from 0. */
		position: z.number().int().min(0).max(1000).optional(),
	})
	.meta({ id: "UpdateSheetBody" });

export const SheetMember = z.object({ userId: z.string(), name: z.string(), email: z.string(), role: z.enum(["editor", "viewer"]) }).meta({ id: "SheetMember" });
export const SheetMembers = z.object({ access: SheetAccess, members: z.array(SheetMember) }).meta({ id: "SheetMembers" });
export type SheetMembers = z.infer<typeof SheetMembers>;
export const SetSheetAccessBody = z.object({ access: SheetAccess }).meta({ id: "SetSheetAccessBody" });
export const SetSheetMemberBody = z.object({ role: z.enum(["editor", "viewer"]) }).meta({ id: "SetSheetMemberBody" });

/** `POST /v1/workspaces/{ws}/migrate-docs`: how many docs the workspace's canvas became (0: it was moved before). */
export const MigrateDocsResult = z.object({ made: z.number().int() }).meta({ id: "MigrateDocsResult" });
export type MigrateDocsResult = z.infer<typeof MigrateDocsResult>;

/** `POST /v1/workspaces/{ws}/docs/name-suggestions`: the start of a doc, to suggest titles for. */
export const DocNameSuggestionsBody = z.object({ text: z.string().trim().min(1).max(2000) }).meta({ id: "DocNameSuggestionsBody" });
/** Up to three short titles (each at most 60 characters), best first. */
export const DocNameSuggestions = z.object({ suggestions: z.array(z.string().max(60)).max(3) }).meta({ id: "DocNameSuggestions" });
export type DocNameSuggestions = z.infer<typeof DocNameSuggestions>;
