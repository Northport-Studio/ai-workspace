/**
 * What the two Mods routes of the new shell share (plan O31): the list for the project the mods are seen from, the
 * mod in the panel (`?mod=`), and where the mod pages are (`/[org]/[KEY]/mods/…`, O32).
 */
import { goto } from "$app/navigation";
import { hub } from "#lib/realtime/hub.ts";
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

	/** The classic project base (`/[org]/w/<slug>`): the editor (`…/mods/<id>/edit`) and making a mod are still there (O33). */
	get base(): string {
		const p = this.#project();
		return p ? `/${this.#org}/w/${p.slug}` : `/${this.#org}`;
	}

	/** The new-shell base the mod page and its Publish draw under (`/[org]/[KEY]`, O32). */
	get pageBase(): string {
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

	/** Make a mod: the classic Mods page with the dialog open. */
	get makeHref(): string {
		return `${this.base}/mods?make=&shell=old`;
	}
}
