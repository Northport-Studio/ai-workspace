/**
 * The views the app knows, by the slot they fit, and the actions a view's buttons may call. Mods register theirs when
 * they load (plan 3) and Yard's own features register theirs as built-in mods (plan 5); a slot only asks here.
 * docs/public/mods/views.md.
 */
import { deprecatedSlots, fitsSlot, normalizeComponent, normalizeView, SLOT_ALIASES, type ComponentDef, type ViewDef, type ViewSlot } from "@yard/shared/view";
import { registerCoreActions } from "./core-actions.ts";

export interface RegisteredView {
	/** `<mod>/<view id>`: unique across mods. */
	key: string;
	/** The mod that declared it (`core` for Yard's own). */
	mod: string;
	view: ViewDef;
	/** Yard's own, though registered under its feature's name (Feedback's `feedback/file`): it keeps nothing in a mod's cache. */
	core?: boolean;
}

/** What an action does when a view's button calls it. */
export interface ViewActionHandler {
	/** "Create task": what the confirmation and the result toast call it. */
	label: string;
	/** It changes data or spends money: asks first, every time, unless the view's button already said `confirm`. */
	writes: boolean;
	run: (args: Record<string, unknown>, ctx: ViewActionContext) => Promise<unknown>;
}

/** Where an action runs: the workspace, and the slot's own entity and project when it has them. */
export interface ViewActionContext {
	workspaceId: string;
	/** The mod whose view called it. */
	caller: string;
	entity: unknown;
	project: unknown;
	/** The person said yes to this run in the confirm dialog: a mod's action goes with an approval. */
	approved?: boolean;
	/** Asks the person an `ask` step's words; a read (a view's data) has none and never goes past an `ask`. */
	confirm?: (ask: string) => Promise<boolean>;
}

export class ViewRegistry {
	#views = $state.raw<RegisteredView[]>([]);
	readonly #actions = new Map<string, ViewActionHandler>();

	/** Adds or replaces a mod's view; a broken one throws `ViewError` with where the mistake is. */
	register(mod: string, raw: unknown, id?: string, opts: { core?: boolean } = {}): RegisteredView {
		const view = normalizeView(raw);
		const key = `${mod}/${id ?? view.id ?? view.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
		const entry: RegisteredView = { key, mod, view: { ...view, id: key }, ...(opts.core ? { core: true } : {}) };
		this.#views = [...this.#views.filter((v) => v.key !== key), entry];
		this.#noteRenamed(mod, view.slots);
		return entry;
	}

	/** Mods already told that a slot of theirs was renamed (once each). */
	readonly #noted = new Set<string>();

	/** A view in an old slot name still shows (in the slot's new name); the mod's author is told once, in development. */
	#noteRenamed(mod: string, slots: readonly ViewSlot[]): void {
		const old = deprecatedSlots(slots);
		if (!old.length || this.#noted.has(mod)) return;
		this.#noted.add(mod);
		if (!import.meta.env?.DEV) return;
		console.info(`[mods] ${mod}: slot ${old.map((s) => `"${s}" is now "${SLOT_ALIASES[s]}"`).join(", ")}; the old name keeps working.`);
	}

	/** Takes every view, component and action of a mod away (it was turned off or removed). */
	unregister(mod: string): void {
		this.#views = this.#views.filter((v) => v.mod !== mod);
		for (const name of [...this.#actions.keys()]) if (name.startsWith(`${mod}.`)) this.#actions.delete(name);
		const prefix = `${mod}/`;
		if ([...this.#components.keys()].some((k) => k.startsWith(prefix))) this.#components = new Map([...this.#components].filter(([k]) => !k.startsWith(prefix)));
		this.#network.delete(mod);
		this.#frames.delete(mod);
		this.#needs.delete(mod);
	}

	readonly #frames = new Map<string, Record<string, string>>();
	readonly #needs = new Map<string, string[]>();

	/** A mod's frame files, inlined by the API (`frames` of the active mod), and what it lists under `needs`. */
	setMod(mod: string, input: { frames: Record<string, string>; needs: string[] }): void {
		this.#frames.set(mod, input.frames);
		this.#needs.set(mod, input.needs);
	}

	/** A mod's frame file as HTML (`frame: { src }`), or null when the mod has none by that path. */
	frame(mod: string, src: string): string | null {
		return this.#frames.get(mod)?.[src.replace(/^\.\//, "")] ?? null;
	}

	/** What a mod lists under `needs` (its manifest's): what its frames may read and call. */
	needs(mod: string): string[] {
		return this.#needs.get(mod) ?? [];
	}

	#components = $state.raw(new Map<string, ComponentDef>());
	readonly #network = new Map<string, string[]>();

	/** Adds a mod's view component (`ui` in mod.json); a broken one throws `ViewError`. */
	registerComponent(mod: string, name: string, raw: unknown): void {
		const def = normalizeComponent(raw);
		this.#components = new Map(this.#components).set(`${mod}/${name}`, def);
	}

	/** A component a view of `caller` uses: `name` is the caller's own, `mod/name` another mod's. */
	component(name: string, caller: string): ComponentDef | null {
		return this.#components.get(name.includes("/") ? name : `${caller}/${name}`) ?? null;
	}

	/** The hosts a mod's frames may reach (`network:` under its needs). */
	setNetwork(mod: string, hosts: string[]): void {
		this.#network.set(mod, hosts);
	}

	network(mod: string): string[] {
		return this.#network.get(mod) ?? [];
	}

	/** The views that fit a slot, in the order they were registered. A renamed slot's old and new names are the same slot. */
	forSlot(slot: ViewSlot): RegisteredView[] {
		return this.#views.filter((v) => fitsSlot(v.view.slots, slot));
	}

	get views(): readonly RegisteredView[] {
		return this.#views;
	}

	/** `<mod>.<name>` or `core.<name>`. */
	registerAction(name: string, handler: ViewActionHandler): void {
		this.#actions.set(name, handler);
	}

	action(name: string): ViewActionHandler | undefined {
		return this.#actions.get(name);
	}
}

export const viewRegistry = new ViewRegistry();
registerCoreActions(viewRegistry);
