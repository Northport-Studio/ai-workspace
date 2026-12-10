/**
 * `yard entity …`: a workspace's entities (docs, chats, monitors, projects, tasks and what mods add) from a terminal,
 * through the API's entity routes (docs/public/features/entities.md).
 */
/** An entity as the API sends it (the generated client's shape: `data` may be absent). */
type StoredEntity = { id: string; kind: string; source: string; components: Record<string, { data?: unknown; visibleTo: string[] | null }> };
import { ApiRequestError } from "@yard/shared/client";
import { explain, session, unwrap } from "./api.ts";
import { arg, fail, has, positionals, say } from "./util.ts";
import { workspaceOf } from "./workspace.ts";

const VALUE_FLAGS = ["server", "api", "org", "workspace", "kind", "place", "q", "limit", "version"];
const USAGE = `usage:
  yard entity list [--kind <kind>] [--place <key>] [--q <words>] [--limit n] [--json]
  yard entity get <id> [--json]
  yard entity set <id> <Component> <json> [--version n]
  yard entity delete <id>
The workspace is --workspace <slug|ws_…>, or $YARD_WORKSPACE inside a workspace's box.`;

/** One line of a list: id, kind, status and title. */
export function entityLine(e: StoredEntity): string {
	const title = (e.components.Title?.data as { text?: string } | undefined)?.text ?? "";
	const status = (e.components.Status?.data as { state?: string } | undefined)?.state ?? "";
	return `${e.id.padEnd(40)} ${status.padEnd(10)} ${title}`;
}

/** An entity's components, one per line: `Title  {"text":"…"}`. */
export function entityText(e: StoredEntity): string {
	const lines = [`${e.id}  (${e.kind}, from ${e.source})`];
	for (const [type, c] of Object.entries(e.components)) lines.push(`  ${type.padEnd(14)} ${JSON.stringify(c.data)}${c.visibleTo ? `  (only ${c.visibleTo.length} ${c.visibleTo.length === 1 ? "person" : "people"})` : ""}`);
	return lines.join("\n");
}

export function entityCommand(): Promise<number> {
	const [action, id, type, json] = positionals(1, VALUE_FLAGS);
	const run = async (): Promise<number> => {
		if (!action || action === "help" || has("help")) {
			say(USAGE);
			return action ? 0 : 1;
		}
		const s = await session();
		const ref = arg("workspace") ?? process.env.YARD_WORKSPACE;
		if (!ref) throw new Error("which workspace? Give --workspace <slug>, as `yard workspace list` shows it");
		const ws = (await workspaceOf(s, ref)).id;
		switch (action) {
			case "list": {
				const query = { kind: arg("kind"), place: arg("place"), q: arg("q"), limit: arg("limit") ? Number(arg("limit")) : undefined };
				const data = await unwrap(s.client.GET("/v1/workspaces/{ws}/entities", { params: { path: { ws }, query } }));
				if (has("json")) say(JSON.stringify(data, null, 2));
				else if (!data.entities.length) say("no entities");
				else for (const e of data.entities) say(entityLine(e));
				return 0;
			}
			case "get": {
				if (!id) throw new Error("usage: yard entity get <id>");
				const data = await unwrap(s.client.GET("/v1/workspaces/{ws}/entities/{entity}", { params: { path: { ws, entity: id } } }));
				say(has("json") ? JSON.stringify(data, null, 2) : entityText(data));
				return 0;
			}
			case "set": {
				if (!id || !type || json === undefined) throw new Error("usage: yard entity set <id> <Component> <json>");
				let value: unknown;
				try {
					value = JSON.parse(json);
				} catch {
					throw new Error(`${json} is not JSON: quote it, like '{"text":"Launch plan"}'`);
				}
				const version = arg("version") ? Number(arg("version")) : undefined;
				const data = await unwrap(s.client.PATCH("/v1/workspaces/{ws}/entities/{entity}/components/{type}", { params: { path: { ws, entity: id, type } }, body: { data: value, ...(version !== undefined ? { version } : {}) } }));
				say(has("json") ? JSON.stringify(data, null, 2) : `${id} ${type} is now version ${data.version}`);
				return 0;
			}
			case "delete":
			case "rm": {
				if (!id) throw new Error("usage: yard entity delete <id>");
				await unwrap(s.client.DELETE("/v1/workspaces/{ws}/entities/{entity}", { params: { path: { ws, entity: id } } }));
				say(`deleted ${id}`);
				return 0;
			}
			default:
				say(USAGE);
				return 1;
		}
	};
	return run().catch((err) => {
		// A doc, chat, monitor, project or task is changed where it lives; the store refuses it with this code.
		if (err instanceof ApiRequestError && err.code === "kind_has_own_routes") fail("this is changed on its own page in Yard (or with its own command), not with yard entity set/delete");
		else if (err instanceof ApiRequestError && err.status === 409) fail(`${explain(err)}. Read it again with yard entity get, then set it with --version`);
		else fail(explain(err));
		return 1;
	});
}
