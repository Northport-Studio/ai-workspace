import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "./nav.ts";

export type SheetDto = components["schemas"]["Sheet"];
export type BoardDto = components["schemas"]["Board"];
export type BoardMembersDto = components["schemas"]["BoardMembers"];
export type BoardItemsDto = components["schemas"]["BoardItems"];

/** What the first tab of the first board is called while it still has the name it was made with. */
export const FIRST_TAB_NAME = "Main";

/** A tab's name as it is shown: the workspace canvas reads "Main" until it is named otherwise. */
export const tabName = (sheet: Pick<SheetDto, "id" | "name">): string => (sheet.id === null && (sheet.name === "Canvas" || !sheet.name) ? FIRST_TAB_NAME : sheet.name);

/**
 * The boards of a workspace this person may open and their tabs (the code's "sheets"); who may open a board is set
 * on the board, for all its tabs. The first tab of the first
 * board is the workspace canvas itself (id null). Kept live: a change anyone makes arrives as `sheets.changed` on the
 * workspace channel, and the list is read again (the server only ever answers with what this person may see).
 */
export class SheetsState {
	/** Every tab, in tab order (the tabs of one board follow each other in the order they have on it). */
	items = $state.raw<SheetDto[]>([]);
	/** The boards, in sidebar order. */
	boards = $state.raw<BoardDto[]>([]);
	/** What each board holds (docs, prototypes), read from the server: boards not on screen are listed from it. */
	boardItems = $state.raw<BoardItemsDto[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	#reading: Promise<void> | null = null;
	#again = false;

	constructor(readonly workspaceId: string) {}

	/** The sheet with this id; null is the first sheet. Undefined while the list is not read, or when the person may not see it. */
	byId(id: string | null): SheetDto | undefined {
		return this.items.find((sheet) => sheet.id === id);
	}

	/** A sheet by its document id (`ws:…` or `sheet:…:…`). */
	byDoc(docId: string): SheetDto | undefined {
		return this.items.find((sheet) => sheet.docId === docId);
	}

	/**
	 * The tabs of a board, in the order of its bottom bar: the sheets that keep its docs and prototypes. Canvases are not
	 * tabs, and neither is an investigation: one that answers in a doc holds no blocks, and one from before is a canvas.
	 */
	tabsOf(boardId: string): SheetDto[] {
		return this.items.filter((sheet) => sheet.boardId === boardId && sheet.kind !== "canvas" && sheet.kind !== "investigation");
	}

	/** The investigations of a board, those that answer in a doc and those with a tab of their own. */
	investigationsOn(boardId: string): SheetDto[] {
		return this.items.filter((sheet) => sheet.boardId === boardId && sheet.kind === "investigation");
	}

	/**
	 * The canvases of a board (sheets of kind `canvas`): content of their own, not tabs of the bottom bar. An
	 * investigation from before investigations answered in docs posted to a sheet of its own: that sheet is a canvas too.
	 */
	canvasesOf(boardId: string): SheetDto[] {
		return this.items.filter((sheet) => sheet.boardId === boardId && (sheet.kind === "canvas" || (sheet.kind === "investigation" && !sheet.investigation?.docId)));
	}

	/** The board a tab is on; null is the workspace canvas, on the first board. */
	boardOf(sheetId: string | null): BoardDto | undefined {
		const sheet = this.byId(sheetId);
		return sheet ? this.boards.find((board) => board.id === sheet.boardId) : undefined;
	}

	/** The first board: it holds the workspace canvas and cannot be deleted. */
	get firstBoard(): BoardDto | undefined {
		return this.boards.find((board) => board.first);
	}

	/** Reads the list. Calls that arrive while it is being read make it read once more afterwards, not once each. */
	load(): Promise<void> {
		if (this.#reading) {
			this.#again = true;
			return this.#reading;
		}
		this.#reading = (async () => {
			try {
				do {
					this.#again = false;
					const { sheets, boards } = await unwrap(api.GET("/v1/workspaces/{ws}/sheets", { params: { path: { ws: this.workspaceId } } }));
					this.items = sheets;
					this.boards = boards;
					this.loaded = true;
					this.error = null;
					void this.loadItems();
				} while (this.#again);
			} catch (err) {
				this.error = errorText(err);
			} finally {
				this.#reading = null;
			}
		})();
		return this.#reading;
	}

	/** Reads what every board holds again. Quiet: a failed read keeps what was there. */
	async loadItems(): Promise<void> {
		try {
			const { boards } = await unwrap(api.GET("/v1/workspaces/{ws}/board-items", { params: { path: { ws: this.workspaceId } } }));
			this.boardItems = boards;
		} catch {
			// Kept as it was.
		}
	}

	/** A prototype just deleted leaves the lists at once, before the server is read again. */
	forgetPrototype(id: string): void {
		if (!this.boardItems.some((held) => held.prototypes.some((proto) => proto.id === id))) return;
		this.boardItems = this.boardItems.map((held) => ({ ...held, prototypes: held.prototypes.filter((proto) => proto.id !== id) }));
	}

	/** Adds a tab to a board (the first board when none is named), after its others. Resolves to it, or rejects with a readable message. */
	async create(name: string, boardId?: string, kind?: "tab" | "canvas"): Promise<SheetDto> {
		const sheet = await unwrap(api.POST("/v1/workspaces/{ws}/sheets", { params: { path: { ws: this.workspaceId } }, body: { name, ...(boardId ? { boardId } : {}), ...(kind ? { kind } : {}) } }));
		await this.load();
		return sheet;
	}

	async rename(id: string, name: string): Promise<void> {
		await unwrap(api.PATCH("/v1/sheets/{id}", { params: { path: { id } }, body: { name } }));
		await this.load();
	}

	/**
	 * Moves a tab one place left (-1) or right (+1) among the tabs of its own board. The workspace canvas (id null)
	 * is always the first tab of the first board and never moves; nothing moves in front of it.
	 */
	async move(id: string, by: -1 | 1): Promise<void> {
		const sheet = this.byId(id);
		if (!sheet || sheet.id === null) return;
		const mine = this.tabsOf(sheet.boardId).filter((tab) => tab.id !== null);
		const at = mine.findIndex((tab) => tab.id === id);
		const to = at + by;
		if (at < 0 || to < 0 || to >= mine.length) return;
		// Optimistic: the tabs move at once, the list read afterwards puts them where the server has them.
		const next = [...mine];
		next.splice(to, 0, next.splice(at, 1)[0]!);
		let i = 0;
		this.items = this.items.map((tab) => (tab.boardId === sheet.boardId && tab.id !== null ? next[i++]! : tab));
		await unwrap(api.PATCH("/v1/sheets/{id}", { params: { path: { id } }, body: { position: to } })).finally(() => this.load());
	}

	/** Adds a board with one tab. Resolves to both. */
	async createBoard(name: string): Promise<{ board: BoardDto; sheet: SheetDto }> {
		const created = await unwrap(api.POST("/v1/workspaces/{ws}/boards", { params: { path: { ws: this.workspaceId } }, body: { name } }));
		await this.load();
		return created;
	}

	async renameBoard(id: string, name: string): Promise<void> {
		await unwrap(api.PATCH("/v1/boards/{id}", { params: { path: { id } }, body: { name } }));
		await this.load();
	}

	/** Sets a board's icon in the sidebar. Shown at once; the list read afterwards has what the server kept. */
	async setBoardIcon(id: string, icon: NonNullable<BoardDto["icon"]>): Promise<void> {
		this.boards = this.boards.map((board) => (board.id === id ? { ...board, icon } : board));
		await unwrap(api.PATCH("/v1/boards/{id}", { params: { path: { id } }, body: { icon } })).finally(() => this.load());
	}

	/** Moves a board one place up (-1) or down (+1) in the sidebar. */
	async moveBoard(id: string, by: -1 | 1): Promise<void> {
		const at = this.boards.findIndex((board) => board.id === id);
		const to = at + by;
		if (at < 0 || to < 0 || to >= this.boards.length) return;
		const next = [...this.boards];
		next.splice(to, 0, next.splice(at, 1)[0]!);
		this.boards = next;
		await unwrap(api.PATCH("/v1/boards/{id}", { params: { path: { id } }, body: { position: to } })).finally(() => this.load());
	}

	/** Deletes a board with every tab of it. Never the first board. */
	async removeBoard(id: string): Promise<void> {
		await unwrap(api.DELETE("/v1/boards/{id}", { params: { path: { id } } }));
		await this.load();
	}

	async remove(id: string): Promise<void> {
		await unwrap(api.DELETE("/v1/sheets/{id}", { params: { path: { id } } }));
		await this.load();
	}

	async sheetMembers(id: string): Promise<BoardMembersDto> {
		return unwrap(api.GET("/v1/sheets/{id}/members", { params: { path: { id } } }));
	}

	async setSheetAccess(id: string, access: BoardDto["access"]): Promise<BoardMembersDto> {
		const members = await unwrap(api.PUT("/v1/sheets/{id}/access", { params: { path: { id } }, body: { access } }));
		await this.load();
		return members;
	}

	async setSheetMember(id: string, userId: string, role: "editor" | "viewer"): Promise<BoardMembersDto> {
		return unwrap(api.PUT("/v1/sheets/{id}/members/{user}", { params: { path: { id, user: userId } }, body: { role } }));
	}

	async removeSheetMember(id: string, userId: string): Promise<BoardMembersDto> {
		return unwrap(api.DELETE("/v1/sheets/{id}/members/{user}", { params: { path: { id, user: userId } } }));
	}
}

type ShareDto = components["schemas"]["Share"];

/** A person on a restricted canvas or doc's list, or one who could be put on it. */
export interface BoardPerson {
	userId: string;
	name: string;
	email: string;
	/** Their role on it; null when they are not on its list. */
	role: "editor" | "viewer" | null;
	/** Workspace owners (and org admins): they always have it. */
	owner: boolean;
}

/** Who may open one canvas (or the tab a doc lives on), while its Access dialog is open. */
export class SheetAccessState {
	members = $state.raw<BoardMembersDto | null>(null);
	/** Everyone who can open the workspace: the list can only narrow it. */
	share = $state.raw<ShareDto | null>(null);
	loading = $state(true);
	busy = $state(false);
	error = $state<string | null>(null);

	constructor(
		private readonly sheets: SheetsState,
		readonly sheetId: string,
	) {}

	get sheet(): SheetDto | undefined {
		return this.sheets.byId(this.sheetId) ?? undefined;
	}

	get restricted(): boolean {
		return (this.members?.access ?? this.sheet?.access) === "restricted";
	}

	/** The people with access to the workspace, each with their place on this item's list. */
	get people(): BoardPerson[] {
		const listed = new Map((this.members?.members ?? []).map((member) => [member.userId, member.role]));
		return (this.share?.members ?? [])
			.filter((member) => member.role !== null)
			.map((member) => ({ userId: member.userId, name: member.name, email: member.email, role: listed.get(member.userId) ?? null, owner: member.role === "owner" }));
	}

	async load(): Promise<void> {
		try {
			const [members, share] = await Promise.all([this.sheets.sheetMembers(this.sheetId), unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws: this.sheets.workspaceId } } }))]);
			this.members = members;
			this.share = share;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	async #run(work: () => Promise<BoardMembersDto>): Promise<void> {
		this.busy = true;
		try {
			this.members = await work();
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = false;
		}
	}

	setAccess(access: BoardDto["access"]): Promise<void> {
		return this.#run(() => this.sheets.setSheetAccess(this.sheetId, access));
	}

	/** Puts someone on the list with this role, takes them off it (`none`), or changes their role there. */
	setRole(userId: string, role: "editor" | "viewer" | "none"): Promise<void> {
		return this.#run(() => (role === "none" ? this.sheets.removeSheetMember(this.sheetId, userId) : this.sheets.setSheetMember(this.sheetId, userId, role)));
	}
}
