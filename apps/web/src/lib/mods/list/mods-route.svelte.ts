/**
 * What the two Mods routes of the new shell share (plan O31): the list for the project the mods are seen from, the
 * mod in the panel (`?mod=`), where the mod pages are (`/[org]/[KEY]/mods/…`, O32), and Make a mod (its dialog; the
 * mod editor opens with the agent asked there, O33). `?make=<what>&name=&for=user` opens the dialog (a chat's "This
 * could be a mod" card).
 */
import type { ModSummary } from "@yard/shared/contract";
import { untrack } from "svelte";
import { goto } from "$app/navigation";
import { api, unwrap } from "#lib/api.ts";
import { hub } from "#lib/realtime/hub.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { changeModMessage, modChatTitle } from "../make-mod.ts";
import { MakeModState, type CopySource, type MakeFor, type MakeHow } from "../make-mod-dialog.svelte.ts";
import { ModsListState } from "./mods-list.svelte.ts";

export interface ModsRouteProject {
	id: string;
	slug: string;
	key: string | null;
	name: string;
}

/** The page's address (`page.url`). */
export interface ModsRouteUrl {
	readonly href: string;
	readonly searchParams: { get(name: string): string | null };
}

export class ModsRouteState {
	readonly #org: string;
	readonly #project: () => ModsRouteProject | null;
	readonly #url: () => ModsRouteUrl;

	constructor(org: string, project: () => ModsRouteProject | null, url: () => ModsRouteUrl) {
		this.#org = org;
		this.#project = project;
		this.#url = url;
	}

	get project(): ModsRouteProject | null {
		return this.#project();
	}

	/** The list, made again when the project changes. */
	readonly list = $derived.by(() => {
		const p = this.#project();
		return p ? new ModsListState(p.id) : null;
	});

	/** Loads the list and reloads it when the project's mods change; the returned function stops listening. */
	follow(): () => void {
		const list = this.list;
		if (!list) return () => {};
		void list.load();
		return hub.subscribe(`ws:${list.workspaceId}`, (event) => {
			if (event.name === "mods.changed") void list.load();
		});
	}

	/** The base the mod page, its editor and its Publish draw under (`/[org]/[KEY]`, O32). */
	get base(): string {
		const p = this.#project();
		return p ? `/${this.#org}/${p.key ?? "all"}` : `/${this.#org}`;
	}

	get picked(): string | null {
		return this.#url().searchParams.get("mod");
	}
	/** The mod in the panel: the picked one, else (wide screens) the first shown. */
	get selected() {
		const list = this.list;
		if (!list) return null;
		return list.find(this.picked) ?? list.sections.builtIn[0] ?? list.sections.added[0] ?? null;
	}

	select(id: string | null): void {
		const url = new URL(this.#url().href);
		if (id) url.searchParams.set("mod", id);
		else url.searchParams.delete("mod");
		void goto(`${url.pathname}${url.search}`, { replaceState: true });
	}

	/** The Make a mod dialog while it is open. */
	making = $state.raw<MakeModState | null>(null); // ui-state: the dialog is open

	/**
	 * Opens Make a mod; making it opens the mod editor, where its chat is asked what was written (`?ask=`), or, "As a
	 * project", starts a project that writes a spec first. `copyOf` is "Copy as a new mod": it starts from those files.
	 */
	startMaking(what = "", name = "", forWhom: MakeFor = "workspace", how: MakeHow = "chat", copyOf: CopySource | null = null): void {
		const p = this.#project();
		if (!p) return;
		let ask = "";
		const model = new MakeModState(
			{
				workspaceId: p.id,
				startChat: async (text) => void (ask = text),
				startProject: (id, instructions) => this.#startProject(id, instructions),
				open: (id) => goto(`${this.base}/mods/${id}/edit${ask ? `?ask=${encodeURIComponent(ask)}` : ""}`),
			},
			what,
		);
		model.name = name;
		model.forWhom = forWhom;
		model.how = how;
		model.copyOf = copyOf;
		this.making = model;
	}

	/** "Change it with AI" on a mod: its editor with the question asked there, or a project for it. */
	async changeWithAi(mod: ModSummary, text: string, how: MakeHow): Promise<unknown> {
		if (how === "project") return this.#startProject(mod.id, changeModMessage(mod.id, text));
		return goto(`${this.base}/mods/${mod.id}/edit?ask=${encodeURIComponent(text)}`);
	}

	/** "Copy as a new mod": the dialog, starting from the mod's files. */
	async copy(mod: ModSummary): Promise<void> {
		const p = this.#project();
		if (!p) return;
		try {
			const detail = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}", { params: { path: { ws: p.id, mod: mod.id } } }));
			this.startMaking("", "", "workspace", "chat", { id: mod.id, name: mod.name, files: detail.files });
		} catch (err) {
			toasts.show((err as Error).message || "The mod's files could not be read.", "error");
		}
	}

	/** A project of its own for the mod ("Mod: <id>", so the editor shows its chat) that writes a spec first; the items open. */
	async #startProject(modId: string, instructions: string): Promise<boolean> {
		const p = this.#project();
		if (!p) return false;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/containers", { params: { path: { ws: p.id } }, body: { instructions, title: modChatTitle(modId), start: true, flow: "spec", blockIds: [], repos: [], attachments: [] } }));
		} catch (err) {
			toasts.show((err as Error).message || "The project could not be made.", "error");
			return false;
		}
		await goto(`${this.base}/items`);
		return true;
	}

	/** `?make=<what>&name=&for=user` opens the dialog once the project is known (for people who can edit). */
	followMake(canEdit: () => boolean): void {
		const what = this.#url().searchParams.get("make");
		if (what === null || !this.#project() || !canEdit()) return;
		const params = this.#url().searchParams;
		untrack(() => this.startMaking(what, params.get("name") ?? "", params.get("for") === "user" ? "user" : "workspace"));
	}
}
