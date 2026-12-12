/**
 * The mods that are on where the person is (the workspace, and the project when one is open): their views go into the
 * view registry under `<mod>/<view>`, and their actions become handlers that run on the API. Turning a mod off, or a
 * draft being approved, sends `mods.changed` on the workspace channel and everything loads again. docs/public/mods/.
 */
import type { ActiveMod } from "@yard/shared/contract";
import { registerModKind } from "@yard/shared/entity";
import { networkHosts, type FeatureKey } from "@yard/shared/mod";
import { api, unwrap } from "#lib/api.ts";
import { runModWithApproval } from "#lib/mods/run-action.ts";
import { hub } from "#lib/realtime/hub.ts";
import { viewRegistry, type ViewRegistry } from "./registry.svelte.ts";

const projectId = (project: unknown): string | undefined => {
	if (!project) return undefined;
	if (typeof project === "string") return project;
	const id = (project as { id?: unknown }).id;
	return typeof id === "string" ? id : undefined;
};

export class ModLoader {
	mods = $state.raw<ActiveMod[]>([]);
	/** Yard's features whose mod is off here (plan 05): their sidebar rows and pages go. Empty until loaded: on. */
	featuresOff = $state.raw<ReadonlySet<FeatureKey>>(new Set());
	error = $state<string | null>(null);
	/** The mods here were read at least once: the registry holds what is on. */
	loaded = $state(false);
	/** The mods whose views and actions this loader registered. */
	#loaded = new Set<string>();
	/** The undo of each on mod's kinds in the entity registry: chips, the `@` picker and drops read them there. */
	#kinds = new Map<string, (() => void)[]>();
	#off: (() => void) | null = null;
	#reading = 0;

	constructor(
		readonly workspaceId: string,
		readonly project: () => string | null = () => null,
		readonly registry: ViewRegistry = viewRegistry,
	) {
		this.#off = hub.subscribe(
			`ws:${workspaceId}`,
			(event) => {
				if (event.name === "mods.changed") void this.load();
			},
			{ onReady: () => void this.load() },
		);
		void this.load();
	}

	destroy(): void {
		this.#off?.();
		this.#off = null;
		for (const mod of this.#loaded) this.registry.unregister(mod);
		this.#loaded.clear();
		for (const mod of [...this.#kinds.keys()]) this.#unregisterKinds(mod);
	}

	#unregisterKinds(mod: string): void {
		// Taken back newest first, so each undo leaves what was there before it.
		for (const undo of (this.#kinds.get(mod) ?? []).reverse()) undo();
		this.#kinds.delete(mod);
	}

	/** A mod's kinds as its manifest declares them (the API fills in the defaults), until it is turned off. */
	#registerKinds(mod: ActiveMod): void {
		this.#unregisterKinds(mod.id);
		this.#kinds.set(
			mod.id,
			mod.kinds.map(({ components: _, ...kind }) => registerModKind(kind)),
		);
	}

	async load(): Promise<void> {
		const reading = ++this.#reading;
		try {
			const project = this.project() ?? undefined;
			const read = await unwrap(api.GET("/v1/workspaces/{ws}/active-mods", { params: { path: { ws: this.workspaceId }, query: { project } } }));
			if (reading !== this.#reading) return;
			// The generated types make an `unknown` field optional; the API always sends each view's parsed file.
			const mods = read.mods as ActiveMod[];
			this.#apply(mods);
			this.mods = mods;
			const off = read.featuresOff ?? [];
			if (off.length !== this.featuresOff.size || off.some((f) => !this.featuresOff.has(f))) this.featuresOff = new Set(off);
			this.error = null;
			this.loaded = true;
		} catch (err) {
			if (reading === this.#reading) this.error = (err as Error).message || "Mods could not load.";
		}
	}

	#apply(mods: ActiveMod[]): void {
		const on = new Set(mods.map((m) => m.id));
		for (const mod of this.#loaded) if (!on.has(mod)) this.registry.unregister(mod);
		for (const mod of [...this.#kinds.keys()]) if (!on.has(mod)) this.#unregisterKinds(mod);
		for (const mod of mods) {
			this.registry.unregister(mod.id);
			this.#registerKinds(mod);
			this.registry.setNetwork(mod.id, networkHosts(mod.needs));
			this.registry.setMod(mod.id, { frames: mod.frames ?? {}, needs: mod.needs });
			for (const { name, component } of mod.ui ?? []) {
				try {
					this.registry.registerComponent(mod.id, name, component);
				} catch {
					// Checked on the API; a component the page refuses draws as missing where it is used.
				}
			}
			for (const { path, view } of mod.views) {
				try {
					// The API sends each view checked: its slots as `slots`, which the file calls `slot`.
					const checked = view as { slot?: unknown; slots?: unknown };
					const raw = checked.slot === undefined && checked.slots ? { ...checked, slot: checked.slots } : view;
					this.registry.register(mod.id, raw, path.replace(/^views\//, "").replace(/\.(ya?ml|json)$/, ""));
				} catch {
					// The API checked it; a view the web's renderer refuses stays out, the Mods page names it.
				}
			}
			for (const action of mod.actions) {
				this.registry.registerAction(action.name, {
					label: action.label,
					writes: action.write,
					// The view asked first when it writes (ViewActions): that yes becomes an approval the API issues for
					// this run. An `ask` step it stops at is asked here, and a yes runs it again with one.
					run: async (args, ctx) => {
						const result = await runModWithApproval(ctx.workspaceId, action.name, args, { approved: !!ctx.approved, confirm: ctx.confirm, project: projectId(ctx.project) });
						if (result.status === "waiting") throw new Error(result.ask ? `${action.label} did not run: ${result.ask}` : `${action.label} is waiting.`);
						if (result.status === "failed") throw new Error(result.error ?? `${action.label} failed.`);
						return result.result;
					},
				});
			}
			this.#loaded.add(mod.id);
		}
	}
}

/** The per-member preferences of a mod's view, kept in the mod's key–value cache so they follow the person. */
export const prefsKey = (viewKey: string): string => `ui.prefs.${viewKey.split("/").slice(1).join("/") || viewKey}`;

// With the project, so a project's own mod (`.yard/mods`) is found: without it the API knows no such mod.
export async function readModPrefs(workspaceId: string, mod: string, viewKey: string, project?: unknown): Promise<Record<string, unknown> | null> {
	const found = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/kv/{key}", { params: { path: { ws: workspaceId, mod, key: prefsKey(viewKey) }, query: { scope: "member", project: projectId(project) } } }));
	return found.value && typeof found.value === "object" ? (found.value as Record<string, unknown>) : null;
}

export async function writeModPrefs(workspaceId: string, mod: string, viewKey: string, prefs: Record<string, unknown>, project?: unknown): Promise<void> {
	await unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/kv/{key}", { params: { path: { ws: workspaceId, mod, key: prefsKey(viewKey) }, query: { scope: "member", project: projectId(project) } }, body: { value: prefs } }));
}

/** Keeps a value in the mod's cache (null removes it): a frame's `yard.kv.set`, a module's `mod.kv.set`. The API checks who may write where. */
export async function writeModKv(workspaceId: string, mod: string, key: string, value: unknown, scope: "member" | "project" | "org", project?: unknown): Promise<void> {
	await unwrap(api.PUT("/v1/workspaces/{ws}/mods/{mod}/kv/{key}", { params: { path: { ws: workspaceId, mod, key }, query: { scope, project: projectId(project) } }, body: { value } }));
}

/** A value the mod keeps (mod.json's `kv`, written by a `kv` step), for a view's `kv:` source: the person's, the project's or the org's. */
export async function readModKv(workspaceId: string, mod: string, key: string, scope: "member" | "project" | "org", project?: unknown): Promise<unknown> {
	const found = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/kv/{key}", { params: { path: { ws: workspaceId, mod, key }, query: { scope, project: projectId(project) } } }));
	return found.value ?? null;
}
