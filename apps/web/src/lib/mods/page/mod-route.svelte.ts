/**
 * What the new shell's mod routes share (plan O32): `/[org]/[KEY]/mods/[mod]` and `/[org]/mods/[mod]?project=KEY`
 * draw the mod page in place, and `…/publish` the Publish page. The project comes from the shell (its id is the
 * workspace the mods API is keyed by); the page's system is made again for another project or mod. The mod's editor
 * is `…/mods/<id>/edit` beside it (plan O33, `#lib/mods/editor/mod-edit-route.svelte.ts`).
 */
import { goto } from "$app/navigation";
import { hub } from "#lib/realtime/hub.ts";
import { ModPageState } from "./mod-page.svelte.ts";
import { tabOf, type ModTab } from "./mod-page.ts";

export interface ModRouteProject {
	id: string;
	slug: string;
	key: string | null;
	name: string;
}

/** The page's address (`page.url`). */
export interface ModRouteUrl {
	readonly href: string;
	readonly searchParams: { get(name: string): string | null };
}

/** Where a project's mod pages are in the new shell: its Mods, the mod's page, Publish and the editor. */
export function modHrefs(org: string, project: ModRouteProject, modId: string) {
	const mods = `/${org}/${project.key ?? "all"}/mods`;
	return {
		mods,
		page: `${mods}/${modId}`,
		publish: `${mods}/${modId}/publish`,
		edit: `${mods}/${modId}/edit`,
	};
}

export class ModRouteState {
	readonly #org: string;
	readonly #project: () => ModRouteProject | null;
	readonly #modId: () => string;
	/** A project's own mod (`.yard/mods`) is seen from its container: `ctr_…`. */
	readonly #container: () => string | null;
	readonly #url: () => ModRouteUrl;

	constructor(org: string, project: () => ModRouteProject | null, modId: () => string, container: () => string | null, url: () => ModRouteUrl) {
		this.#org = org;
		this.#project = project;
		this.#modId = modId;
		this.#container = container;
		this.#url = url;
	}

	get project(): ModRouteProject | null {
		return this.#project();
	}

	/** The page's system, made again for another project or mod. */
	readonly model = $derived.by(() => {
		const p = this.#project();
		return p ? new ModPageState(p.id, this.#modId(), this.#container()) : null;
	});

	get hrefs() {
		const p = this.#project();
		return p ? modHrefs(this.#org, p, this.#modId()) : null;
	}

	get tab(): ModTab {
		return tabOf(this.#url().searchParams.get("tab"));
	}

	/** The editor, where Edit is offered: not for a project's own mod. */
	get editHref(): string | null {
		const mod = this.model?.mod;
		return mod && mod.canEdit && mod.home !== "project" ? (this.hrefs?.edit ?? null) : null;
	}

	show(next: ModTab): void {
		const url = new URL(this.#url().href);
		if (next === "overview") url.searchParams.delete("tab");
		else url.searchParams.set("tab", next);
		// SvelteKit 3: `reset: false` keeps scroll and focus (`noScroll` / `keepFocus` throw now).
		void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
	}

	/** Loads the mod and its sections; a mod still being made goes to its editor. Reloads when the mod changes. */
	follow(): () => void {
		const m = this.model;
		const hrefs = this.hrefs;
		if (!m || !hrefs) return () => {};
		void m.load().then((state) => {
			if (state === "pending") void goto(hrefs.edit, { replace: true, reset: false });
		});
		void m.setup.load();
		void m.webhooks.load();
		void m.loadRuns();
		void m.loadKv();
		return hub.subscribe(`ws:${m.workspaceId}`, (event) => {
			if (event.name === "mods.changed" && (event.payload as { modId?: string }).modId === m.modId) void m.load();
		});
	}

	async remove(): Promise<void> {
		const m = this.model;
		const mod = m?.mod;
		if (!m || !mod || !confirm(`Remove ${mod.name}? Its files, history, cache and webhooks go; the things it made stay.`)) return;
		if ((await m.remove()) && this.hrefs) await goto(this.hrefs.mods);
	}
}
