/**
 * Yard's own actions a view may call (`core.*`). The entity store's are here; features add theirs as they become
 * built-in mods (plan 5).
 */
import { api, unwrap } from "#lib/api.ts";
import { runModWithApproval } from "#lib/mods/run-action.ts";
import type { ViewRegistry } from "./registry.svelte.ts";

/** Tasks and projects (`core.task.*`, `core.project.*`) run on the API, as the person, checked against the calling mod's needs. */
const SERVER_ACTIONS: [string, string][] = [
	["core.task.create", "Create task"],
	["core.task.set", "Save task"],
	["core.task.start", "Start task"],
	["core.task.attach", "Attach context"],
	["core.task.detach", "Remove context"],
	["core.project.create", "Start project"],
	["core.project.approve", "Approve plan"],
	["core.project.reply", "Reply"],
];

const idOf = (value: unknown): string | null => (typeof value === "string" ? value : value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string" ? (value as { id: string }).id : null);

export function registerCoreActions(registry: ViewRegistry): void {
	registry.registerAction("core.entity.create", {
		label: "Create",
		writes: true,
		run: (args, ctx) => unwrap(api.POST("/v1/workspaces/{ws}/entities", { params: { path: { ws: ctx.workspaceId } }, body: { kind: String(args.kind ?? ""), components: (args.components as Record<string, unknown>) ?? {} } })),
	});
	registry.registerAction("core.entity.set", {
		label: "Save",
		writes: true,
		run: (args, ctx) => {
			const id = idOf(args.id ?? args.entity ?? args.row);
			if (!id) throw new Error("Which one? No entity was given.");
			return unwrap(api.PATCH("/v1/workspaces/{ws}/entities/{entity}/components/{type}", { params: { path: { ws: ctx.workspaceId, entity: id, type: String(args.type ?? "") } }, body: { data: args.data ?? {} } }));
		},
	});
	registry.registerAction("core.entity.delete", {
		label: "Delete",
		writes: true,
		run: (args, ctx) => {
			const id = idOf(args.id ?? args.entity ?? args.row);
			if (!id) throw new Error("Which one? No entity was given.");
			return unwrap(api.DELETE("/v1/workspaces/{ws}/entities/{entity}", { params: { path: { ws: ctx.workspaceId, entity: id } } }));
		},
	});
	registry.registerAction("core.entity.list", {
		label: "List",
		writes: false,
		run: async (args, ctx) => (await unwrap(api.GET("/v1/workspaces/{ws}/entities", { params: { path: { ws: ctx.workspaceId }, query: { kind: args.kind ? String(args.kind) : undefined, limit: 100 } } }))).entities,
	});
	for (const [name, label] of SERVER_ACTIONS)
		registry.registerAction(name, {
			label,
			writes: true,
			run: async (args, ctx) => {
				const out = await runModWithApproval(ctx.workspaceId, name, args, { approved: ctx.approved, confirm: ctx.confirm, caller: ctx.caller, project: idOf(ctx.project) ?? undefined });
				return out.result;
			},
		});
}
