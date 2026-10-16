import { boardHref } from "#lib/board/screen.svelte.ts";
import type { SheetDto, SheetsState } from "#lib/state/sheets.svelte.ts";
import { tabHref } from "./places.ts";

/**
 * An investigation as lists show it: a question an agent answers in a doc of its board (one from before posts its
 * findings to a tab of its own instead).
 */
export interface InvestigationRow {
	sheetId: string;
	/** The question it answers. */
	title: string;
	boardId: string;
	/** The board's name. */
	board: string;
	state: "running" | "finished" | "failed";
	error: string | null;
	chatId: string | null;
	/** The blocks on the tab when its last turn ended; null while the first one runs. With a doc: those of the canvases in it. */
	blocksPosted: number | null;
	/** The doc it answers in; null for one from before, which opens its tab. */
	docId: string | null;
	/** The first lines of its doc's Answer section, once it has one. */
	answer: string | null;
}

/** The investigation a tab is; null for an ordinary tab. */
export function investigationOf(sheet: SheetDto | null | undefined, sheets: SheetsState | null): InvestigationRow | null {
	if (!sheet?.id || sheet.kind !== "investigation" || !sheet.investigation) return null;
	const board = sheets?.boards.find((entry) => entry.id === sheet.boardId);
	const it = sheet.investigation;
	return { sheetId: sheet.id, title: it.question || sheet.name, boardId: sheet.boardId, board: board?.name ?? "a board", state: it.state, error: it.error, chatId: it.chatId, blocksPosted: it.blocksPosted, docId: it.docId ?? null, answer: it.answer ?? null };
}

/** Where an investigation opens: its doc on its board, or for one from before, its tab. */
export function investigationHref(base: string, item: Pick<InvestigationRow, "sheetId" | "boardId" | "docId">, sheets: SheetsState | null): string {
	if (!item.docId) return tabHref(base, item.sheetId);
	return boardHref(base, sheets?.tabsOf(item.boardId)[0]?.id ?? null, { doc: item.docId });
}

/** The investigation that answers in this doc, if one does. */
export function investigationOfDoc(docId: string | null | undefined, sheets: SheetsState | null): InvestigationRow | null {
	if (!docId) return null;
	const sheet = sheets?.items.find((item) => item.kind === "investigation" && item.investigation?.docId === docId);
	return investigationOf(sheet, sheets);
}

/** Every investigation of the workspace this person can open, in tab order. */
export function investigationsOf(sheets: SheetsState | null): InvestigationRow[] {
	return (sheets?.items ?? []).flatMap((sheet) => investigationOf(sheet, sheets) ?? []);
}
