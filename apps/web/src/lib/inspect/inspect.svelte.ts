/**
 * Inspect mode (⌥I): every part of the page a mod fills gets an outline and a label saying what slot it is and which
 * mod fills it; a label opens what is in that slot, with a switch for each mod, what the mod needs, and a way to add
 * one or have the AI make it. In a project, the tab row opens the Project tabs popover: a switch per tab and the
 * layout kept for me. The plain half is `slots.ts`; the outlines are `InspectLayer.svelte`.
 *
 * There is no layout store in the API: "Save this layout for" keeps Me only, in this browser. Project and Org say so.
 */
import type { ActiveMod, ModSummary } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { ModSwitchAsk } from "#lib/mods/switch-ask.svelte.ts";
import { makeHref, modName, needLines, readRegions, slotMods, SLOT_SELECTOR, type NeedLine, type SlotElement, type SlotMod, type SlotRegion } from "./slots.ts";

/** Where Inspect is open: the workspace (and the project) the page shows. The workspace layout sets it. */
export interface InspectPlace {
	workspaceId: string;
	/** `/<org>/w/<ws>`. */
	base: string;
	projectId: () => string | null;
	canEdit: () => boolean;
	/** The mods that are on here (the layout's loader): what they need, and their names before the list loads. */
	active: () => readonly ActiveMod[];
}

/** Who a layout is kept for. Only Me has a store (this browser). */
export type LayoutScope = "me" | "project" | "org";

/** Something that keeps a little text: the browser's storage, or a map in a test. */
export interface KeyStore {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}

const browserStore = (): KeyStore | null => {
	try {
		return typeof localStorage === "undefined" ? null : localStorage;
	} catch {
		return null;
	}
};

export class Inspect {
	on = $state(false);
	/** The outlined parts, as last measured. */
	regions = $state.raw<SlotRegion[]>([]);
	/** The part whose label was clicked: its popover shows. */
	picked = $state<string | null>(null);
	/** Every mod here (or in the project), on or off: the switches. */
	summaries = $state.raw<ModSummary[]>([]);
	loading = $state(false);
	error = $state<string | null>(null);
	/** The mod a switch is being turned for. */
	busy = $state<string | null>(null);
	/** The question a switch asks before leaving a mod without one it needs. */
	readonly ask = new ModSwitchAsk();
	/** Describe a page…: what the person types for the AI to make. */
	describing = $state<string | null>(null);
	/** The project tabs popover's "Save this layout for". */
	scope = $state<LayoutScope>("me");
	/** The project tabs I hid, by `?tab=` value: kept in this browser, per workspace. */
	hiddenTabs = $state.raw<ReadonlySet<string>>(new Set());

	#place: InspectPlace | null = null;
	#store: () => KeyStore | null;
	#loadedFor: string | null = null;

	constructor(store: () => KeyStore | null = browserStore) {
		this.#store = store;
	}

	get place(): InspectPlace | null {
		return this.#place;
	}

	/** The workspace layout says where Inspect is; the returned function forgets it again (and leaves Inspect). */
	setPlace(place: InspectPlace): () => void {
		this.#place = place;
		this.#loadedFor = null;
		this.hiddenTabs = this.#readHidden();
		return () => {
			if (this.#place !== place) return;
			this.#place = null;
			this.close();
		};
	}

	toggle(): void {
		if (this.on) this.close();
		else this.open();
	}

	open(): void {
		this.on = true;
		void this.load();
	}

	close(): void {
		this.on = false;
		this.picked = null;
		this.describing = null;
		this.regions = [];
	}

	/** Esc: the open popover first, then Inspect itself. */
	back(): void {
		if (this.picked) this.pick(null);
		else this.close();
	}

	pick(id: string | null): void {
		this.picked = this.picked === id ? null : id;
		this.describing = null;
		this.scope = "me";
	}

	get pickedRegion(): SlotRegion | null {
		return this.regions.find((r) => r.id === this.picked) ?? null;
	}

	/** Measures the parts on screen again (the page scrolled, resized or changed). */
	measure(root: ParentNode | null = typeof document === "undefined" ? null : document, view = typeof window === "undefined" ? { width: 0, height: 0 } : { width: window.innerWidth, height: window.innerHeight }): void {
		if (!this.on || !root) return;
		const next = readRegions(root.querySelectorAll(SLOT_SELECTOR) as unknown as Iterable<SlotElement>, view);
		const same = next.length === this.regions.length && next.every((r, i) => { const o = this.regions[i]!; return o.id === r.id && o.rect.left === r.rect.left && o.rect.top === r.rect.top && o.rect.width === r.rect.width && o.rect.height === r.rect.height; });
		if (!same) this.regions = next;
	}

	/** While Inspect is on: measure on scroll and resize, and now and then for what the page draws later. */
	watch(): () => void {
		if (typeof window === "undefined") return () => {};
		let frame = 0;
		const again = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => this.measure());
		};
		again();
		window.addEventListener("scroll", again, true);
		window.addEventListener("resize", again);
		const timer = setInterval(again, 700);
		return () => {
			cancelAnimationFrame(frame);
			clearInterval(timer);
			window.removeEventListener("scroll", again, true);
			window.removeEventListener("resize", again);
		};
	}

	async load(force = false): Promise<void> {
		const place = this.#place;
		if (!place) return;
		const project = place.projectId();
		const key = `${place.workspaceId}|${project ?? ""}`;
		if (!force && this.#loadedFor === key && !this.error) return;
		this.loading = true;
		try {
			const read = await unwrap(api.GET("/v1/workspaces/{ws}/mods", { params: { path: { ws: place.workspaceId }, query: { project: project ?? undefined } } }));
			if (this.#place !== place) return;
			this.summaries = read.mods;
			this.#loadedFor = key;
			this.error = null;
		} catch (err) {
			this.error = (err as Error).message || "Mods could not load.";
		} finally {
			this.loading = false;
		}
	}

	/** What the label says after the slot's kind: the mod that fills it. */
	nameOf(mod: string | null): string {
		return modName(mod, this.summaries.length ? this.summaries : (this.#place?.active() ?? []));
	}

	/** The mods in the slot of `region`, each with its switch. */
	modsIn(region: SlotRegion): SlotMod[] {
		return slotMods(region.kind, region.mod, this.summaries);
	}

	/** The title a view gives itself, for the popover's head; else the mod's name. */
	titleOf(region: SlotRegion, views: readonly { mod: string; view: { title: string; slots: readonly string[] } }[]): string {
		const view = views.find((v) => v.mod === region.mod && v.view.slots.includes(region.kind));
		return view?.view.title || this.nameOf(region.mod);
	}

	needsOf(mod: string | null): NeedLine[] {
		if (!mod || mod === "core") return [];
		const active = this.#place?.active() ?? [];
		const needs = active.find((m) => m.id === mod)?.needs ?? [];
		return needLines(needs, this.summaries, new Set(active.map((m) => m.id)));
	}

	get canEdit(): boolean {
		return this.#place?.canEdit() ?? false;
	}

	get inProject(): boolean {
		return !!this.#place?.projectId();
	}

	/** On or off where the person stands: the project when one is open, else the workspace (the existing switch). */
	async turn(id: string, enabled: boolean): Promise<void> {
		const place = this.#place;
		if (!place) return;
		const project = place.projectId();
		this.busy = id;
		try {
			const body = project ? { scope: "project" as const, scopeId: project, enabled } : { scope: "workspace" as const, enabled };
			const name = this.summaries.find((m) => m.id === id)?.name ?? id;
			const sent = await this.ask.run(name, (extra) => unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/enabled", { params: { path: { ws: place.workspaceId, mod: id } }, body: { ...body, ...extra } })));
			if (!sent) return;
			const next = sent.value;
			this.summaries = this.summaries.map((m) => (m.id === id ? next : m));
			toasts.show(`${next.name} is ${enabled ? "on" : "off"} ${project ? "in this project" : "here"}${enabled ? "" : ". Its data stays"}.`);
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
		} finally {
			this.busy = null;
		}
	}

	/** Hides a project tab for me, or shows it again (kept in this browser). */
	hideTab(value: string, hidden: boolean): void {
		const next = new Set(this.hiddenTabs);
		if (hidden) next.add(value);
		else next.delete(value);
		this.hiddenTabs = next;
		const place = this.#place;
		if (!place) return;
		try {
			this.#store()?.setItem(this.#hiddenKey(place), JSON.stringify([...next]));
		} catch {
			// Storage refused (a private window): it holds until the page reloads.
		}
	}

	#hiddenKey(place: InspectPlace): string {
		return `yard.inspect.hidden-tabs:${place.workspaceId}`;
	}

	#readHidden(): ReadonlySet<string> {
		const place = this.#place;
		if (!place) return new Set();
		try {
			const raw = this.#store()?.getItem(this.#hiddenKey(place));
			const list = raw ? (JSON.parse(raw) as unknown) : [];
			return new Set(Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : []);
		} catch {
			return new Set();
		}
	}

	/** Make a mod, prefilled with what to make (and its name). */
	makeHref(text: string, name?: string): string {
		return makeHref(this.#place?.base ?? "", text, name);
	}

	modHref(id: string): string {
		const project = this.#place?.projectId();
		return `${this.#place?.base ?? ""}/mods/${id}${project ? `?project=${project}` : ""}`;
	}
}

/** The one Inspect of the app: ⌥I and the palette toggle it, the workspace layout draws it. */
export const inspect = new Inspect();
