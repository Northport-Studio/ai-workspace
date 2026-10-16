import { z } from "zod";

/** Who may open a canvas or a doc's tab: everyone with access to the workspace, or only the people on its list (and workspace owners). */
export const BoardAccess = z.enum(["workspace", "restricted"]);
export type BoardAccess = z.infer<typeof BoardAccess>;

/**
 * `tab`: an ordinary tab. `investigation`: a tab an agent posts its findings onto, with a chat of its own. `canvas`: a
 * free-form canvas of its own on a board, given to a chat or to work whole as context (its blocks are not picked singly).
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
		 * The doc of the board the investigation answers in. Such an investigation is not a tab: the board lists its doc,
		 * and the investigation opens there. Null for one from before, which posts to this tab.
		 */
		docId: z.string().nullable(),
		/** The first lines of the doc's Answer section when the last turn ended; null before, and without a doc. */
		answer: z.string().nullable(),
	})
	.meta({ id: "SheetInvestigation" });
export type SheetInvestigation = z.infer<typeof SheetInvestigation>;

/**
 * A sheet of a workspace canvas, as the person asking may see it. The first sheet is the workspace canvas itself:
 * its `id` is null and it cannot be renamed, moved or deleted. Who may open a sheet is its own to say (`access`).
 */
export const Sheet = z
	.object({
		id: z.string().nullable(),
		name: z.string(),
		/** The board this sheet is a tab of. */
		boardId: z.string(),
		/** Its collaborative document: `ws:<workspaceId>` for the first sheet, `sheet:<workspaceId>:<id>` for the others. */
		docId: z.string(),
		/** What this person may do on it: their role on its board. */
		role: z.enum(["owner", "editor", "viewer"]),
		/** May delete it. */
		canManage: z.boolean(),
		createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
		kind: SheetKind,
		/** Set on an investigation tab, null on every other. */
		investigation: SheetInvestigation.nullable(),
		/** Who may open it: the whole workspace, or only the people on its list (and workspace owners). */
		access: BoardAccess,
	})
	.meta({ id: "Sheet" });
export type Sheet = z.infer<typeof Sheet>;

/**
 * The icons a board may carry in the sidebar, by their name in the UI's icon set (`packages/shared/ui/icons.ts`).
 * `board` is the one a board has until another is chosen.
 */
export const BOARD_ICONS = ["board", "grid", "layers", "list", "table", "note", "pencil", "image", "code", "terminal", "branch", "activity", "monitor", "server", "globe", "chat", "megaphone", "mail", "users", "folder", "pin", "bell", "key", "home"] as const;
export const BoardIcon = z.enum(BOARD_ICONS).meta({ id: "BoardIcon" });
export type BoardIcon = z.infer<typeof BoardIcon>;

/**
 * A board: a named set of sheets, which are its tabs. The `first` board holds the workspace canvas as its first tab
 * and cannot be deleted or restricted.
 */
export const Board = z
	.object({
		id: z.string(),
		name: z.string(),
		/** Its icon in the sidebar; null is the default one (`board`). */
		icon: BoardIcon.nullable(),
		first: z.boolean(),
		access: BoardAccess,
		/** What this person may do on it and on its tabs. */
		role: z.enum(["owner", "editor", "viewer"]),
		/** May change its icon, who has access, and delete it. */
		canManage: z.boolean(),
	})
	.meta({ id: "Board" });
export type Board = z.infer<typeof Board>;

/** The sheets in tab order, and the boards they belong to in sidebar order (only the boards this person may open). */
export const SheetList = z.object({ sheets: z.array(Sheet), boards: z.array(Board) }).meta({ id: "SheetList" });

/** What one board holds: its docs and its prototypes, as the sidebar and the overview pages list them. */
export const BoardItems = z
	.object({
		boardId: z.string(),
		docs: z.array(z.object({ id: z.string(), title: z.string(), untitled: z.boolean(), archived: z.boolean(), excerpt: z.string(), createdAt: z.string().nullable() })),
		prototypes: z.array(z.object({ id: z.string(), title: z.string(), archived: z.boolean(), round: z.number(), image: z.string().nullable() })),
	})
	.meta({ id: "BoardItems" });
export const BoardItemsList = z.object({ boards: z.array(BoardItems) }).meta({ id: "BoardItemsList" });

/** A new tab: of the board `boardId`, or of the first board when left out. `kind` is `tab` (the default) or `canvas`. */
export const CreateSheetBody = z.object({ name: z.string().trim().min(1).max(60), boardId: z.string().optional(), kind: z.enum(["tab", "canvas"]).optional() }).meta({ id: "CreateSheetBody" });

/** A new board, with its first tab. */
export const CreateBoardBody = z.object({ name: z.string().trim().min(1).max(60), tab: z.string().trim().min(1).max(60).optional() }).meta({ id: "CreateBoardBody" });
export const CreatedBoard = z.object({ board: Board, sheet: Sheet }).meta({ id: "CreatedBoard" });
export const UpdateBoardBody = z
	.object({
		name: z.string().trim().min(1).max(60).optional(),
		/** Its icon in the sidebar; null goes back to the default one. */
		icon: BoardIcon.nullable().optional(),
		/** Its place among the boards, from 0. */
		position: z.number().int().min(0).max(1000).optional(),
		access: BoardAccess.optional(),
	})
	.meta({ id: "UpdateBoardBody" });

export const UpdateSheetBody = z
	.object({
		name: z.string().trim().min(1).max(60).optional(),
		/** Its place among the tabs of its board (after the workspace canvas, on the first board), from 0. */
		position: z.number().int().min(0).max(1000).optional(),
	})
	.meta({ id: "UpdateSheetBody" });

export const BoardMember = z.object({ userId: z.string(), name: z.string(), email: z.string(), role: z.enum(["editor", "viewer"]) }).meta({ id: "BoardMember" });
export const BoardMembers = z.object({ access: BoardAccess, members: z.array(BoardMember) }).meta({ id: "BoardMembers" });
export type BoardMembers = z.infer<typeof BoardMembers>;
export const SetSheetAccessBody = z.object({ access: BoardAccess }).meta({ id: "SetSheetAccessBody" });
export const SetBoardMemberBody = z.object({ role: z.enum(["editor", "viewer"]) }).meta({ id: "SetBoardMemberBody" });

/** `POST /v1/workspaces/{ws}/boards/{board}/migrate-docs`: how many docs the board's tabs became (0: it was moved before). */
export const MigrateDocsResult = z.object({ made: z.number().int() }).meta({ id: "MigrateDocsResult" });
export type MigrateDocsResult = z.infer<typeof MigrateDocsResult>;

/** `POST /v1/workspaces/{ws}/docs/name-suggestions`: the start of a doc, to suggest titles for. */
export const DocNameSuggestionsBody = z.object({ text: z.string().trim().min(1).max(2000) }).meta({ id: "DocNameSuggestionsBody" });
/** Up to three short titles (each at most 60 characters), best first. */
export const DocNameSuggestions = z.object({ suggestions: z.array(z.string().max(60)).max(3) }).meta({ id: "DocNameSuggestions" });
export type DocNameSuggestions = z.infer<typeof DocNameSuggestions>;
