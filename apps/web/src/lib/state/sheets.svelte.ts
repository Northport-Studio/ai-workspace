import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "./nav.ts";

export type SheetDto = components["schemas"]["Sheet"];
export type SheetMembersDto = components["schemas"]["SheetMembers"];

/**
 * The sheets of a workspace canvas this person may open, as tabs. The first one is the workspace canvas itself
 * (id null). Kept live: a change anyone makes arrives as `sheets.changed` on the workspace channel, and the list is
 * read again (the server only ever answers with the sheets this person may see).
 */
export class SheetsState {
	items = $state.raw<SheetDto[]>([]);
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
				} while (this.#again);
			} catch (err) {
				this.error = errorText(err);
			} finally {
				this.#reading = null;
			}
		})();
		return this.#reading;
	}

	/** Adds a sheet after the others. Resolves to it, or rejects with a readable message. */
	async create(name: string): Promise<SheetDto> {
		const sheet = await unwrap(api.POST("/v1/workspaces/{ws}/sheets", { params: { path: { ws: this.workspaceId } }, body: { name } }));
		await this.load();
		return sheet;
	}

	async rename(id: string, name: string): Promise<void> {
		await unwrap(api.PATCH("/v1/sheets/{id}", { params: { path: { id } }, body: { name } }));
		await this.load();
	}

	/** Moves a sheet one place left (-1) or right (+1) among the sheets after the first. */
	async move(id: string, by: -1 | 1): Promise<void> {
		const others = this.items.filter((sheet) => sheet.id !== null);
		const at = others.findIndex((sheet) => sheet.id === id);
		const to = at + by;
		if (at < 0 || to < 0 || to >= others.length) return;
		// Optimistic: the tabs move at once, the list read afterwards puts them where the server has them.
		const next = [...others];
		next.splice(to, 0, next.splice(at, 1)[0]!);
		this.items = [this.items[0]!, ...next];
		await unwrap(api.PATCH("/v1/sheets/{id}", { params: { path: { id } }, body: { position: to } })).finally(() => this.load());
	}

	async remove(id: string): Promise<void> {
		await unwrap(api.DELETE("/v1/sheets/{id}", { params: { path: { id } } }));
		await this.load();
	}

	async members(id: string): Promise<SheetMembersDto> {
		return unwrap(api.GET("/v1/sheets/{id}/members", { params: { path: { id } } }));
	}

	async setAccess(id: string, access: SheetDto["access"]): Promise<void> {
		await unwrap(api.PATCH("/v1/sheets/{id}", { params: { path: { id } }, body: { access } }));
		await this.load();
	}

	async setMember(id: string, userId: string, role: "editor" | "viewer"): Promise<SheetMembersDto> {
		return unwrap(api.PUT("/v1/sheets/{id}/members/{user}", { params: { path: { id, user: userId } }, body: { role } }));
	}

	async removeMember(id: string, userId: string): Promise<SheetMembersDto> {
		return unwrap(api.DELETE("/v1/sheets/{id}/members/{user}", { params: { path: { id, user: userId } } }));
	}
}

type ShareDto = components["schemas"]["Share"];

/** A person on a restricted sheet's list, or one who could be put on it. */
export interface SheetPerson {
	userId: string;
	name: string;
	email: string;
	/** Their role on the sheet; null when they are not on its list. */
	role: "editor" | "viewer" | null;
	/** Workspace owners (and org admins): they always have the sheet. */
	owner: boolean;
}

/** Who may open one sheet, while its Access dialog is open. */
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
		return this.sheets.byId(this.sheetId);
	}

	/** The people with access to the workspace, each with their place on this sheet's list. */
	get people(): SheetPerson[] {
		const listed = new Map((this.members?.members ?? []).map((member) => [member.userId, member.role]));
		return (this.share?.members ?? [])
			.filter((member) => member.role !== null)
			.map((member) => ({ userId: member.userId, name: member.name, email: member.email, role: listed.get(member.userId) ?? null, owner: member.role === "owner" }));
	}

	async load(): Promise<void> {
		try {
			const [members, share] = await Promise.all([this.sheets.members(this.sheetId), unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws: this.sheets.workspaceId } } }))]);
			this.members = members;
			this.share = share;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	async #run(work: () => Promise<SheetMembersDto | void>): Promise<void> {
		this.busy = true;
		try {
			const members = await work();
			if (members) this.members = members;
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busy = false;
		}
	}

	setAccess(access: SheetDto["access"]): Promise<void> {
		return this.#run(async () => {
			await this.sheets.setAccess(this.sheetId, access);
			return this.sheets.members(this.sheetId);
		});
	}

	/** Puts someone on the list with this role, takes them off it (`none`), or changes their role there. */
	setRole(userId: string, role: "editor" | "viewer" | "none"): Promise<void> {
		return this.#run(() => (role === "none" ? this.sheets.removeMember(this.sheetId, userId) : this.sheets.setMember(this.sheetId, userId, role)));
	}
}
