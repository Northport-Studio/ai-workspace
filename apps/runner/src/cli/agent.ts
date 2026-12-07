/**
 * `yard agent …`: a workspace's agents (its crew: Settings → Agents in Yard) from a terminal, and giving one a task.
 * A task is a chat message to that agent, in your own chat of the workspace or of a project, with things as context
 * by their keys (`doc:doc_…`, as `yard search` prints them).
 */
import { contextEntityOf, type ContextEntity } from "@yard/shared/contract";
import { refOfEntityKey } from "@yard/shared/entity";
import { explain, session, unwrap } from "./api.ts";
import { flagValues, webUrlOf } from "./mod.ts";
import { arg, fail, has, positionals, say } from "./util.ts";
import { currentWorkspace, orgOf, projectIdOf } from "./workspace.ts";

const VALUE_FLAGS = ["server", "api", "org", "workspace", "project", "context", "title"];
const USAGE = `usage:
  yard agent list [--json]                            The workspace's agents: provider, model, what each is for
  yard agent show <name|id> [--json]                  Its spec (instructions), tags, computer and notes
  yard agent run <name|id> "<task>" [--project <slug>] [--context <key>]… [--new [--title "<title>"]] [--json]
                                                      Give it a task in your chat (of the project with --project; a new
                                                      chat with --new). --context takes keys as yard search prints them
The workspace is --workspace <slug|ws_…>, or $YARD_WORKSPACE inside a workspace's box.`;

/** Things given by their keys, as the API takes context; a key of no known kind is refused. */
export function contextOfKeys(keys: string[]): ContextEntity[] {
	return keys.map((key) => {
		const ref = refOfEntityKey(key);
		if (!ref) throw new Error(`${key} is not a key Yard knows: give one as yard search prints it (doc:doc_…, file:uploads/…)`);
		return contextEntityOf(ref);
	});
}

export function agentCommand(): Promise<number> {
	const [action, ref, ...words] = positionals(1, VALUE_FLAGS);
	const run = async (): Promise<number> => {
		if (!action || action === "help" || has("help")) {
			say(USAGE);
			return action ? 0 : 1;
		}
		const s = await session();
		const workspace = await currentWorkspace(s);
		const ws = workspace.id;
		const agents = (await unwrap(s.client.GET("/v1/workspaces/{ws}/agents", { params: { path: { ws } } }))).agents;
		if (action === "list" || action === "ls") {
			if (has("json")) say(JSON.stringify(agents, null, 2));
			else if (!agents.length) say("no agents in this workspace yet: add them in Settings → Agents");
			else for (const a of agents) say(`${a.enabled ? "  " : "- "}${a.name.padEnd(20)} ${a.provider.padEnd(8)} ${(a.model ?? "default").padEnd(22)} ${[a.lead ? "lead" : "", ...a.tags].filter(Boolean).join(", ")}${a.enabled ? "" : " (off)"}`);
			return 0;
		}
		if (action !== "show" && action !== "run") {
			say(USAGE);
			return 1;
		}
		if (!ref) throw new Error(`usage: yard agent ${action} <name|id>`);
		const agent = agents.find((a) => a.id === ref) ?? agents.find((a) => a.name.toLowerCase() === ref.toLowerCase().replace(/^@/, ""));
		if (!agent) throw new Error(`no agent ${ref} here. This workspace's: ${agents.map((a) => a.name).join(", ") || "none"}`);
		if (action === "show") {
			if (has("json")) {
				say(JSON.stringify(agent, null, 2));
				return 0;
			}
			say(`${agent.name} (${agent.id}) · ${agent.provider} ${agent.model ?? "default model"}${agent.effort ? `, effort ${agent.effort}` : ""}${agent.lead ? " · lead" : ""}${agent.enabled ? "" : " · off"}`);
			if (agent.tags.length) say(`  tags       ${agent.tags.join(", ")}`);
			if (agent.firstFor.length) say(`  first for  ${agent.firstFor.join(", ")}`);
			say(`  computer   ${agent.computer ?? "the workspace's"}`);
			if (agent.notes) say(`  notes      ${agent.notes}`);
			if (agent.instructions) say(`\n${agent.instructions}`);
			return 0;
		}
		const text = words.join(" ").trim();
		if (!text) throw new Error(`say what to do: yard agent run ${ref} "<task>"`);
		if (!agent.enabled) throw new Error(`${agent.name} is turned off in this workspace`);
		const projectRef = arg("project");
		const container = projectRef ? await projectIdOf(s, ws, projectRef) : undefined;
		const context = contextOfKeys(flagValues("context"));
		const chat = has("new")
			? await unwrap(s.client.POST("/v1/workspaces/{ws}/chats", { params: { path: { ws }, query: { container } }, body: { title: arg("title") ?? text.slice(0, 80) } }))
			: await unwrap(s.client.GET("/v1/workspaces/{ws}/chat", { params: { path: { ws }, query: { container } } }));
		const queued = await unwrap(s.client.POST("/v1/chats/{id}/messages", { params: { path: { id: chat.id } }, body: { text, agentId: agent.id, attachments: [], ...(context.length ? { context } : {}) } }));
		const where = `${await webUrlOf(s)}/${await orgOf(s)}/w/${workspace.slug}${projectRef && !projectRef.startsWith("ctr_") ? `/c/${projectRef}` : ""}`;
		if (has("json")) say(JSON.stringify({ chatId: chat.id, message: queued, url: where }, null, 2));
		else say(`Sent to ${agent.name} in chat ${chat.id}${context.length ? ` with ${context.length} thing${context.length === 1 ? "" : "s"} as context` : ""}.\nFollow it in Yard: ${where}`);
		return 0;
	};
	return run().catch((err) => {
		fail(explain(err));
		return 1;
	});
}
