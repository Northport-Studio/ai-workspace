/**
 * Yard's own modules: what a view's `module: { src: "yard:<mod>" }` draws. Each is a By Yard mod's page, its code
 * loaded by dynamic import only when a view draws it, so the page is the mod's view (mods/<mod>/views/page.json): a
 * mod that is off loads none of it, and a copy of the mod may draw it next to elements of its own, or not at all.
 *
 * A page with addresses under it (a flow, an incident) picks the part for the address it is at, by the route's id: the
 * routes stay so the router knows the addresses, and draw nothing themselves.
 */
import { yardModules } from "@yard/shared/mod";
import type { ViewModuleRef } from "@yard/shared/ui";
import type { Component } from "svelte";

type Load = () => Promise<{ default: Component<any> }>;

/** The workspace's routes start with this; a part is named by what follows. */
const WORKSPACE_ROUTE = "/(app)/[org]/w/[workspace]";

/** Each module's parts, by the route under the workspace they draw. */
export const MODULE_PARTS: Record<string, Record<string, Load>> = {
	"yard:plan": {
		"/plan": () => import("./pages/plan/Plan.svelte"),
		"/calendar": () => import("./pages/plan/Calendar.svelte"),
	},
	"yard:actions": {
		"/actions": () => import("./pages/actions/Actions.svelte"),
		"/actions/[action]": () => import("./pages/actions/Action.svelte"),
		"/actions/[action]/edit": () => import("./pages/actions/ActionEdit.svelte"),
		"/actions/[action]/runs/[run]": () => import("./pages/actions/ActionRun.svelte"),
	},
	"yard:insights": { "/insights": () => import("./pages/insights/Insights.svelte") },
	"yard:health-checks": {
		"/monitors": () => import("./pages/health-checks/Monitors.svelte"),
		"/monitors/flows/[id]": () => import("./pages/health-checks/Flow.svelte"),
		"/monitors/flows/[id]/edit": () => import("./pages/health-checks/FlowEdit.svelte"),
		"/monitors/cron/[id]": () => import("./pages/health-checks/Cron.svelte"),
		"/monitors/incidents/[id]": () => import("./pages/health-checks/Incident.svelte"),
		"/monitors/insights/[id]": () => import("./pages/health-checks/Insight.svelte"),
		"/monitors/runs/[id]": () => import("./pages/health-checks/Run.svelte"),
		"/monitors/status/[id]": () => import("./pages/health-checks/StatusPage.svelte"),
	},
	"yard:feedback": { "/feedback": () => import("./pages/feedback/Feedback.svelte") },
	"yard:prototypes": {
		"/prototypes": () => import("./pages/prototypes/Prototypes.svelte"),
		"/prototypes/[block]": () => import("./pages/prototypes/Prototype.svelte"),
	},
	"yard:hosting": { "/apps": () => import("./pages/hosting/Apps.svelte") },
	"yard:running": { "/running": () => import("./pages/running/Running.svelte") },
	"yard:everything": { "/everything": () => import("./pages/everything/Everything.svelte") },
	"yard:docs": { "/docs/[doc]": () => import("./pages/docs/Doc.svelte") },
	"yard:studio": { "/studio": () => import("./pages/studio/Studio.svelte") },
};

/** The part of the workspace a route id is (`/plan`), or null outside a workspace. */
export function routePart(routeId: string | null | undefined): string | null {
	if (!routeId?.startsWith(WORKSPACE_ROUTE)) return null;
	return routeId.slice(WORKSPACE_ROUTE.length) || "/";
}

/**
 * The part of a module to draw at a route: the route's own, or, at an address the module has no part for (its page
 * drawn in another mod's slot, say), its first part, the page itself.
 */
export function modulePart(src: string, routeId: string | null | undefined): { key: string; load: Load } | null {
	const parts = MODULE_PARTS[src];
	if (!parts) return null;
	const part = routePart(routeId);
	const key = part && parts[part] ? part : Object.keys(parts)[0]!;
	return { key, load: parts[key]! };
}

/** What a module is drawn with: the view's mod (its id, its key–value cache, its actions) and the view's arguments. */
export interface ModuleProps {
	mod: ModContext;
	with: Record<string, unknown>;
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
 * The ref the renderer draws for `src` at a route: the same object (and the same import) for the same module, part,
 * mod and arguments, so drawing again does not load again. Null for a module this app does not have.
 */
export function moduleRef(src: string, routeId: string | null | undefined, mod: ModContext, args: Record<string, unknown>): ViewModuleRef | null {
	const part = modulePart(src, routeId);
	if (!part) return null;
	const key = `${src}${part.key}|${mod.workspaceId}|${mod.id}|${JSON.stringify(args)}`;
	const found = refs.get(key);
	if (found && found.props.mod === mod) return found.ref;
	const importKey = `${src}${part.key}`;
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
	const props: ModuleProps = { mod, with: args };
	const ref: ViewModuleRef = { load, props: props as unknown as Record<string, unknown> };
	refs.set(key, { ref, props });
	return ref;
}

/** Every module the shared contract knows has its parts here (checked by the tests). */
export const modulesMissing = (): string[] => yardModules().filter((src) => !MODULE_PARTS[src]);
