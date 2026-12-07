/**
 * `yard context …` and `yard search`: what an agent is given. Things are named by their keys (`doc:doc_…`,
 * `file:uploads/…`), as `yard search` prints them. A project keeps what it was given (its Context, `.yard/context.json`);
 * a chat is given context per message (`yard agent run … --context <key>`), so `preview` sizes a set before sending it.
 */
import { explain, session, unwrap } from "./api.ts";
import { contextOfKeys } from "./agent.ts";
import { flagValues } from "./mod.ts";
import { arg, fail, has, positionals, say } from "./util.ts";
import { currentWorkspace, projectIdOf } from "./workspace.ts";

const VALUE_FLAGS = ["server", "api", "org", "workspace", "project", "path", "provider", "model", "kinds", "limit", "cursor"];
const USAGE = `usage:
  yard context list --project <slug> [--json]                  What the project was given, and what pulled each in
  yard context add <key>… [--path <file>]… --project <slug>    Give the project things (each with what it depends on)
  yard context forget <key>… --project <slug>                  Take given things out again
  yard context preview <key>… [--path <file>]… [--provider p] [--model m] [--json]
                                                               What an agent would get of them, in tokens, against its budget
Keys are as yard search prints them (doc:doc_…, file:uploads/…). --path is a file under the workspace home.
The workspace is --workspace <slug|ws_…>, or $YARD_WORKSPACE inside a workspace's box.`;
const SEARCH_USAGE = `usage: yard search "<words>" [--kinds doc,task,file,…] [--limit n] [--json]
The workspace is --workspace <slug|ws_…>, or $YARD_WORKSPACE inside a workspace's box.`;

const run = (work: () => Promise<number>): Promise<number> =>
	work().catch((err) => {
		fail(explain(err));
		return 1;
	});

export function contextCommand(): Promise<number> {
	const [action, ...keys] = positionals(1, VALUE_FLAGS);
	return run(async () => {
		if (!action || action === "help" || has("help")) {
			say(USAGE);
			return action ? 0 : 1;
		}
		const s = await session();
		const ws = (await currentWorkspace(s)).id;
		const paths = flagValues("path");
		const json = has("json");
		if (action === "preview") {
			if (!keys.length && !paths.length) throw new Error("usage: yard context preview <key>… [--path <file>]…");
			const p = await unwrap(s.client.POST("/v1/workspaces/{ws}/context/preview", { params: { path: { ws } }, body: { context: contextOfKeys(keys), contextPaths: paths, provider: arg("provider"), model: arg("model") } }));
			if (json) say(JSON.stringify(p, null, 2));
			else {
				for (const i of p.items) say(`${String(i.tokens).padStart(8)} tokens  ${i.title}${i.hidden ? ` (left out: ${i.hidden})` : ""}${i.partial ? " (estimate low)" : ""}${i.hiddenFields ? ` (${i.hiddenFields} personal field${i.hiddenFields === 1 ? "" : "s"} not read)` : ""}`);
				say(`${String(p.total).padStart(8)} tokens  in all, of ${p.budget} (${Math.round((p.total / p.budget) * 100)}%)${p.partial ? ", some files could not be sized" : ""}`);
			}
			return 0;
		}
		if (!["list", "ls", "add", "forget", "remove", "rm"].includes(action)) {
			say(USAGE);
			return 1;
		}
		const projectRef = arg("project");
		if (!projectRef) throw new Error(`which project? yard context ${action} … --project <slug>`);
		const id = await projectIdOf(s, ws, projectRef);
		if (action === "add") {
			if (!keys.length && !paths.length) throw new Error("usage: yard context add <key>… [--path <file>]… --project <slug>");
			await unwrap(s.client.POST("/v1/containers/{id}/links", { params: { path: { id } }, body: { blockIds: [], context: contextOfKeys(keys), ...(paths.length ? { contextPaths: paths } : {}) } }));
			say(`gave ${projectRef} ${keys.length + paths.length} thing${keys.length + paths.length === 1 ? "" : "s"}. yard context list --project ${projectRef} shows its Context.`);
			return 0;
		}
		if (action !== "list" && action !== "ls") {
			if (!keys.length) throw new Error(`usage: yard context forget <key>… --project <slug>`);
			const r = await unwrap(s.client.POST("/v1/containers/{id}/context/forget", { params: { path: { id } }, body: { keys } }));
			say(`took ${r.removed} out of ${projectRef}.`);
			return 0;
		}
		const project = await unwrap(s.client.GET("/v1/containers/{id}", { params: { path: { id } } }));
		if (json) say(JSON.stringify(project.context, null, 2));
		else if (!project.context.length) say(`${project.title} was given nothing yet`);
		else for (const c of project.context) say(`${c.key.padEnd(44)} ${c.title}${c.via ? `  (for ${c.via})` : ""}${c.files.length ? `  ${c.files.length} file${c.files.length === 1 ? "" : "s"}` : ""}`);
		return 0;
	});
}

export function searchCommand(): Promise<number> {
	const words = positionals(1, VALUE_FLAGS);
	return run(async () => {
		if (!words.length || has("help")) {
			say(SEARCH_USAGE);
			return words.length ? 0 : 1;
		}
		const s = await session();
		const ws = (await currentWorkspace(s)).id;
		const query = { q: words.join(" "), kinds: arg("kinds"), cursor: arg("cursor"), limit: arg("limit") ? Number(arg("limit")) : undefined };
		const data = await unwrap(s.client.GET("/v1/workspaces/{ws}/entities/search", { params: { path: { ws }, query } }));
		if (has("json")) say(JSON.stringify(data, null, 2));
		else if (!data.results.length) say("nothing found");
		else {
			for (const r of data.results) say(`${r.ref.padEnd(44)} ${r.kind.padEnd(12)} ${r.title}${r.snippet ? `\n${" ".repeat(46)}${r.snippet.replace(/\s+/g, " ").slice(0, 120)}` : ""}`);
			if (data.cursor) say(`more: --cursor ${data.cursor}`);
		}
		return 0;
	});
}
