/**
 * Yard's modules: what a view's `module: { src: "yard:<mod>" }` draws. A module is a mod's own `pages/` folder
 * (`mods/<mod>/pages/**.svelte`), found here by glob, so nothing outside the mod's folder names it: a mod that ships a
 * `pages/` folder has a module `yard:<its folder>`, and one that does not has none. Its code is loaded by dynamic import
 * only when a view draws it, so a mod that is off loads none of it, and a copy of the mod (or an imported one) may
 * draw it next to elements of its own, or not at all.
 *
 * A file's path under `pages/` is the address it draws under the workspace: `pages/plan.svelte` is `/plan`,
 * `pages/monitors/flows/[id].svelte` is `/monitors/flows/<id>` (`[id]` is the page's `params.id`). The module's first
 * part is the page itself, drawn at any address the module has no part for (its mod's own `/<mod id>`, a copy's slot):
 * the file named like its folder (`plan/pages/plan.svelte`), else the shortest address.
 *
 * The files themselves are found by the app's glob (`./shipped.ts`); what is here only reads a list of them, so it runs
 * the same in the tests.
 */
import type { ViewModuleRef } from "@yard/shared/ui";
import { MODULE_PREFIX } from "@yard/shared/view";
import type { Component } from "svelte";

export type Load = () => Promise<{ default: Component<any> }>;

/** One file of a module's `pages/` folder: the address it draws and how to load it. */
export interface ModulePart {
	/** `/monitors/flows/[id]`: the address under the workspace, with `[name]` for a part of it the page reads. */
	route: string;
	load: Load;
}

/** Each module, by its source (`yard:<mod>`): its parts, the page itself first. */
export type Modules = Record<string, ModulePart[]>;

/** Builds the modules from the files a glob found (`…/mods/<mod>/pages/<route>.svelte`). */
export function modulesOf(files: Record<string, Load>): Modules {
	const out: Modules = {};
	for (const [path, load] of Object.entries(files)) {
		const match = /\/mods\/([^/]+)\/pages\/(.+)\.svelte$/.exec(path);
		if (!match) continue;
		const src = `${MODULE_PREFIX}${match[1]}`;
		(out[src] ??= []).push({ route: `/${match[2]}`, load });
	}
	for (const [src, parts] of Object.entries(out)) {
		const own = `/${src.slice(MODULE_PREFIX.length)}`;
		const order = (route: string) => (route === own ? 0 : route.split("/").length);
		parts.sort((a, b) => order(a.route) - order(b.route) || a.route.localeCompare(b.route));
	}
	return out;
}

/** A project's base address: the old `/<org>/w/<workspace>`, or the shell's `/<org>/<KEY>`. */
const PROJECT_BASE = /^\/[^/]+\/(?:w\/[^/]+|[A-Z][A-Z0-9]{1,5})(?=\/|$)/;

/** The address under the project a pathname is (`/plan`), or null outside one (`/<org>/<KEY>`, `/<org>/w/<workspace>`). */
export function workspacePath(pathname: string | null | undefined): string | null {
	const match = new RegExp(`${PROJECT_BASE.source}(\\/.*)?$`).exec(pathname ?? "");
	if (!match) return null;
	return (match[1] ?? "/").replace(/(.)\/$/, "$1");
}

/**
 * Where an address a mod names opens. A mod names it under the workspace (`/c/x`, an entity's `Preview`), so it goes
 * under the workspace the page is in (`/<org>/w/<workspace>/c/x`). An address already in a workspace stays; outside a
 * workspace, or for anything but a path, it is null. A project named the way the docs once had it (`/projects/x`) opens
 * at its route (`/c/x`): there is no page at `/projects/x`.
 */
export function inWorkspace(href: string, pathname: string | null | undefined): string | null {
	if (!href.startsWith("/") || href.startsWith("//")) return null;
	if (workspacePath(href.split(/[?#]/)[0]) != null) return href;
	const base = PROJECT_BASE.exec(pathname ?? "")?.[0];
	const to = href.replace(/^\/projects\/(?=[^/?#]+(?:[?#]|$))/, "/c/");
	return base ? `${base}${to === "/" ? "" : to}` : null;
}

/**
 * The params of `route` at `path` (`/actions/[action]` at `/actions/deploy` is `{ action: "deploy" }`), or null when
 * it is not that address.
 */
export function matchRoute(route: string, path: string): Record<string, string> | null {
	const want = route.split("/").filter(Boolean);
	const have = path.split("/").filter(Boolean);
	if (want.length !== have.length) return null;
	const params: Record<string, string> = {};
	for (let i = 0; i < want.length; i++) {
		const name = /^\[([a-zA-Z_][\w]*)\]$/.exec(want[i]!)?.[1];
		if (name) {
			try {
				params[name] = decodeURIComponent(have[i]!);
			} catch {
				return null;
			}
		} else if (want[i] !== have[i]) return null;
	}
	return params;
}

/** How exact a route is: a fixed part of the address counts over a `[name]` one, so `/a/new` wins over `/a/[id]`. */
export const routeRank = (route: string): number => route.split("/").filter((p) => p && !p.startsWith("[")).length;

/**
 * The part of a module to draw at a pathname, and the address's params: the part whose address it is (the most exact
 * one), or, at an address the module has no part for, its first part, the page itself.
 */
export function modulePart(modules: Modules, src: string, pathname: string | null | undefined): { part: ModulePart; params: Record<string, string> } | null {
	const parts = modules[src];
	if (!parts?.length) return null;
	const path = workspacePath(pathname);
	let best: { part: ModulePart; params: Record<string, string> } | null = null;
	if (path) {
		for (const part of parts) {
			const params = matchRoute(part.route, path);
			if (params && (!best || routeRank(part.route) > routeRank(best.part.route))) best = { part, params };
		}
	}
	return best ?? { part: parts[0]!, params: {} };
}

/** The addresses a module draws (`/plan`, `/calendar`). */
export const moduleRoutes = (modules: Modules, src: string): string[] => (modules[src] ?? []).map((part) => part.route);

/** What a module is drawn with: the view's mod (its id, its key–value cache, its actions), the view's arguments, the address's params. */
export interface ModuleProps {
	mod: ModContext;
	with: Record<string, unknown>;
	params: Record<string, string>;
}

/**
 * A mod as its module sees it: Yard's own pages run in Yard's document, but what they keep goes through the same
 * doors a mod's frame uses (the mod's key–value cache, as the person; its actions, through the API).
 */
export interface ModContext {
	id: string;
	workspaceId: string;
	kv: {
		get: (key: string, scope?: "member" | "project" | "org") => Promise<unknown>;
		set: (key: string, value: unknown, scope?: "member" | "project" | "org") => Promise<void>;
	};
	run: (action: string, args?: Record<string, unknown>) => Promise<unknown>;
}

const loaded = new Map<string, Promise<Component<any>>>();
const refs = new Map<string, { ref: ViewModuleRef; props: ModuleProps }>();

/**
 * The ref the renderer draws for `src` at a pathname: the same object (and the same import) for the same module, part,
 * params, mod and arguments, so drawing again does not load again. Null for a module this app does not have.
 */
export function moduleRef(modules: Modules, src: string, pathname: string | null | undefined, mod: ModContext, args: Record<string, unknown>): ViewModuleRef | null {
	const found = modulePart(modules, src, pathname);
	if (!found) return null;
	const { part, params } = found;
	const importKey = `${src}${part.route}`;
	const key = `${importKey}|${JSON.stringify(params)}|${mod.workspaceId}|${mod.id}|${JSON.stringify(args)}`;
	const cached = refs.get(key);
	if (cached && cached.props.mod === mod) return cached.ref;
	const load = () => {
		let promise = loaded.get(importKey);
		if (!promise) {
			promise = part.load().then((m) => m.default);
			// A failed load (the network, a new deploy) is tried again the next time it is drawn.
			promise.catch(() => loaded.delete(importKey));
			loaded.set(importKey, promise);
		}
		return promise;
	};
	const props: ModuleProps = { mod, with: args, params };
	const ref: ViewModuleRef = { load, props: props as unknown as Record<string, unknown> };
	refs.set(key, { ref, props });
	return ref;
}
