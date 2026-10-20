import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "./nav.ts";

export type SheetDto = components["schemas"]["Sheet"];
export type SheetMembersDto = components["schemas"]["SheetMembers"];
export type LibraryDto = components["schemas"]["Library"];
export type SheetAccess = SheetDto["access"];

/** What the workspace's first canvas is called while it still has the name it was made with. */
export const FIRST_TAB_NAME = "Main";

/** A tab's name as it is shown: the workspace canvas reads "Main" until it is named otherwise. */
export const tabName = (sheet: Pick<SheetDto, "id" | "name">): string => (sheet.id === null && (sheet.name === "Canvas" || !sheet.name) ? FIRST_TAB_NAME : sheet.name);

/** Where something is, as a line says it: "the docs" (the workspace's own document), "the canvas Plans", or a restricted document of docs by its name. */
export const placeName = (sheet: Pick<SheetDto, "id" | "kind" | "name">): string => (sheet.id === null ? "the docs" : sheet.kind === "canvas" ? `the canvas ${sheet.name}` : sheet.name);

/**
 * The documents of a workspace this person may open (the code's "sheets"): the workspace's own (id null), which keeps
 * its docs and library; its canvases; its investigations; and documents of docs kept apart from its own (kind `tab`: a
 * restricted one, or one from before boards went still to be merged). Who may open one is its own to say. Kept live: a
 * change anyone makes arrives as `sheets.changed` on the workspace channel, and the list is read again (the server only
 * ever answers with what this person may see).
 */
export class SheetsState {
	/** Every sheet, the workspace's own document first, then in the order the workspace keeps them. */
	items = $state.raw<SheetDto[]>([]);
	/** The workspace's docs and prototypes, each with the document it is kept in, read from the server. */
	library = $state.raw<LibraryDto>({ docs: [], prototypes: [] });
	/** The library was read at least once. */
	libraryLoaded = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	#reading: Promise<void> | null = null;
	#again = false;

	constructor(readonly workspaceId: string) {}

	/** The sheet with this id; null is the workspace's own document. Undefined while the list is not read, or when the person may not see it. */
	byId(id: string | null): SheetDto | undefined {
		return this.items.find((sheet) => sheet.id === id);
	}

	/** A sheet by its document id (`ws:…` or `sheet:…:…`). */
	byDoc(docId: string): SheetDto | undefined {
		return this.items.find((sheet) => sheet.docId === docId);
	}

	/** The documents that keep docs, the workspace's own first: the others are restricted (or still to be merged into it). */
	get docHomes(): SheetDto[] {
		return this.items.filter((sheet) => sheet.kind === "tab");
	}

	/** The investigations, those that answer in a doc and those with a sheet of their own. */
	get investigations(): SheetDto[] {
		return this.items.filter((sheet) => sheet.kind === "investigation");
	}

	/**
	 * The canvases (sheets of kind `canvas`). An investigation from before investigations answered in docs posted to a
	 * sheet of its own: that sheet is a canvas too.
	 */
	get canvases(): SheetDto[] {
		return this.items.filter((sheet) => sheet.kind === "canvas" || (sheet.kind === "investigation" && !sheet.investigation?.docId));
	}

	/** The document a doc is kept in (null: the workspace's own); undefined while the library does not know it. */
	homeOfDoc(docId: string): string | null | undefined {
		return this.library.docs.find((doc) => doc.id === docId)?.sheetId;
	}

	/** The document a prototype is kept in (null: the workspace's own); undefined while the library does not know it. */
	homeOfPrototype(blockId: string): string | null | undefined {
		return this.library.prototypes.find((proto) => proto.id === blockId)?.sheetId;
	}

	/**
	 * The document of docs an address names (`?sheet=`), else the one the library keeps `prototypeId` in, else the
	 * workspace's own (null). Undefined while that cannot be told yet; a named one this person may not open is "missing".
	 */
	homeFor(named: string | null, prototypeId?: string): string | null | "missing" | undefined {
		if (!this.loaded) return undefined;
		if (named) return this.byId(named)?.kind === "tab" ? named : "missing";
		// Only the workspace's own keeps docs: nothing to wait for.
		if (this.docHomes.length <= 1 || !prototypeId) return null;
		if (!this.libraryLoaded) return undefined;
		return this.homeOfPrototype(prototypeId) ?? null;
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
					const { sheets } = await unwrap(api.GET("/v1/workspaces/{ws}/sheets", { params: { path: { ws: this.workspaceId } } }));
					this.items = sheets;
					this.loaded = true;
					this.error = null;
					void this.loadLibrary();
				} while (this.#again);
			} catch (err) {
				this.error = errorText(err);
			} finally {
				this.#reading = null;
			}
		})();
		return this.#reading;
	}

	/** Reads the library again. Quiet: a failed read keeps what was there. */
	async loadLibrary(): Promise<void> {
		try {
			this.library = await unwrap(api.GET("/v1/workspaces/{ws}/library", { params: { path: { ws: this.workspaceId } } }));
			this.libraryLoaded = true;
		} catch {
			// Kept as it was.
		}
	}

	/** A prototype just deleted leaves the lists at once, before the server is read again. */
	forgetPrototype(id: string): void {
		if (!this.library.prototypes.some((proto) => proto.id === id)) return;
		this.library = { ...this.library, prototypes: this.library.prototypes.filter((proto) => proto.id !== id) };
	}

	/** Adds a canvas. Resolves to it, or rejects with a readable message. */
	async create(name: string): Promise<SheetDto> {
		const sheet = await unwrap(api.POST("/v1/workspaces/{ws}/sheets", { params: { path: { ws: this.workspaceId } }, body: { name } }));
		await this.load();
		return sheet;
	}

	async rename(id: string, name: string): Promise<void> {
		await unwrap(api.PATCH("/v1/sheets/{id}", { params: { path: { id } }, body: { name } }));
		await this.load();
	}

	/** Moves a canvas one place up (-1) or down (+1) among the canvases. The workspace's own document never moves. */
	async move(id: string, by: -1 | 1): Promise<void> {
		const sheet = this.byId(id);
		if (!sheet || sheet.id === null) return;
		const mine = this.canvases;
		const at = mine.findIndex((tab) => tab.id === id);
		const to = at + by;
		if (at < 0 || to < 0 || to >= mine.length) return;
		// Optimistic: the canvases move at once, the list read afterwards puts them where the server has them.
		const next = [...mine];
		next.splice(to, 0, next.splice(at, 1)[0]!);
		const moving = new Set(mine.map((tab) => tab.id));
		let i = 0;
		this.items = this.items.map((tab) => (moving.has(tab.id) ? next[i++]! : tab));
		await unwrap(api.PATCH("/v1/sheets/{id}", { params: { path: { id } }, body: { position: this.items.filter((tab) => tab.id !== null).findIndex((tab) => tab.id === id) } })).finally(() => this.load());
	}

	async remove(id: string): Promise<void> {
		await unwrap(api.DELETE("/v1/sheets/{id}", { params: { path: { id } } }));
		await this.load();
	}

	async sheetMembers(id: string): Promise<SheetMembersDto> {
		return unwrap(api.GET("/v1/sheets/{id}/members", { params: { path: { id } } }));
	}

	async setSheetAccess(id: string, access: SheetAccess): Promise<SheetMembersDto> {
		const members = await unwrap(api.PUT("/v1/sheets/{id}/access", { params: { path: { id } }, body: { access } }));
		await this.load();
		return members;
	}

	async setSheetMember(id: string, userId: string, role: "editor" | "viewer"): Promise<SheetMembersDto> {
		return unwrap(api.PUT("/v1/sheets/{id}/members/{user}", { params: { path: { id, user: userId } }, body: { role } }));
	}

	async removeSheetMember(id: string, userId: string): Promise<SheetMembersDto> {
		return unwrap(api.DELETE("/v1/sheets/{id}/members/{user}", { params: { path: { id, user: userId } } }));
	}
}

type ShareDto = components["schemas"]["Share"];

/** A person on a restricted canvas or document of docs' list, or one who could be put on it. */
export interface SheetPerson {
	userId: string;
	name: string;
	email: string;
	/** Their role on it; null when they are not on its list. */
	role: "editor" | "viewer" | null;
	/** Workspace owners (and org admins): they always have it. */
	owner: boolean;
}

/** Who may open one canvas (or the document a doc is kept in), while its Access dialog is open. */
export class SheetAccessState {
	members = $state.raw<SheetMembersDto | null>(null);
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
	get people(): SheetPerson[] {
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

	async #run(work: () => Promise<SheetMembersDto>): Promise<void> {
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

	setAccess(access: SheetAccess): Promise<void> {
		return this.#run(() => this.sheets.setSheetAccess(this.sheetId, access));
	}

	/** Puts someone on the list with this role, takes them off it (`none`), or changes their role there. */
	setRole(userId: string, role: "editor" | "viewer" | "none"): Promise<void> {
		return this.#run(() => (role === "none" ? this.sheets.removeSheetMember(this.sheetId, userId) : this.sheets.setSheetMember(this.sheetId, userId, role)));
	}
}
