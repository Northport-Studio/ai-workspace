import type { SheetDto, SheetsState } from "#lib/state/sheets.svelte.ts";

/** An investigation as lists show it: a board tab an agent posts its findings to. */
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
	/** The blocks on the tab when its last turn ended; null while the first one runs. */
	blocksPosted: number | null;
}

/** The investigation a tab is; null for an ordinary tab. */
export function investigationOf(sheet: SheetDto | null | undefined, sheets: SheetsState | null): InvestigationRow | null {
	if (!sheet?.id || sheet.kind !== "investigation" || !sheet.investigation) return null;
	const board = sheets?.boards.find((entry) => entry.id === sheet.boardId);
	const it = sheet.investigation;
	return { sheetId: sheet.id, title: it.question || sheet.name, boardId: sheet.boardId, board: board?.name ?? "a board", state: it.state, error: it.error, chatId: it.chatId, blocksPosted: it.blocksPosted };
}

/** Every investigation of the workspace this person can open, in tab order. */
export function investigationsOf(sheets: SheetsState | null): InvestigationRow[] {
	return (sheets?.items ?? []).flatMap((sheet) => investigationOf(sheet, sheets) ?? []);
}
