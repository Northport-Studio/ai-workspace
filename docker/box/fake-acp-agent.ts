#!/usr/bin/env bun
/**
 * A scripted ACP agent for tests, built on the SDK's agent side: what `yard-acp` talks to in place of a real one. The
 * prompt is the script, one directive a line:
 *
 *   @@say <text>            a text chunk
 *   @@tool <name>           a tool call that asks permission, runs, and completes with what permission said
 *   @@usage <used> <size>   how full the context is
 *   @@hang                  wait until cancelled
 *   @@env <NAME>            says the sha256 of that variable, or "unset"
 *   @@leak <NAME>           says that variable as it is, as a careless tool might
 *   @@remember              says what this session was told earlier
 *   @@file <ENV> <name>     says that file under the directory in that variable, or "absent"
 *   @@stop <reason>         ends the turn with that stop reason
 *
 * Sessions are files under FAKE_ACP_DIR, so a later process can load them. FAKE_ACP_AUTH=1: nothing works until
 * `authenticate` was called with the `api-key` method.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

const dir = process.env.FAKE_ACP_DIR ?? "/tmp/fake-acp";
mkdirSync(dir, { recursive: true });
const file = (id: string) => join(dir, `${id.replace(/[^\w-]/g, "")}.json`);
const told = (id: string): string[] => JSON.parse(readFileSync(file(id), "utf8"));

let authenticated = process.env.FAKE_ACP_AUTH !== "1";
const requireAuth = () => {
	if (!authenticated) throw new acp.RequestError(-32000, "Authentication required");
};
const hanging = new Map<string, () => void>();
const configOptions = (current: string): acp.SessionConfigOption[] => [{ id: "model", name: "Model", category: "model", type: "select", currentValue: current, options: [{ value: "small", name: "Small" }, { value: "large", name: "Large" }] }];

const app = acp
	.agent({ name: "fake-acp-agent" })
	.onRequest(acp.methods.agent.initialize, () => ({ protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: { loadSession: process.env.FAKE_ACP_NO_LOAD !== "1" }, authMethods: [{ id: "browser", name: "Sign in", type: "terminal", args: [] }, { id: "api-key", name: "API key" }] }))
	.onRequest(acp.methods.agent.authenticate, ({ params }) => {
		if (params.methodId !== "api-key") throw new acp.RequestError(-32000, "That method needs a person");
		authenticated = true;
		return {};
	})
	.onRequest(acp.methods.agent.session.new, () => {
		requireAuth();
		const sessionId = `acp-${crypto.randomUUID()}`;
		writeFileSync(file(sessionId), "[]");
		return { sessionId, configOptions: configOptions("small") };
	})
	.onRequest(acp.methods.agent.session.load, async ({ params, client }) => {
		requireAuth();
		if (!existsSync(file(params.sessionId))) throw new acp.RequestError(-32002, "Session not found");
		// As the protocol asks: the whole conversation again, before answering.
		for (const text of told(params.sessionId)) await client.notify("session/update", { sessionId: params.sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } });
		return { configOptions: configOptions("small") };
	})
	.onRequest(acp.methods.agent.session.setConfigOption, ({ params }) => ({ configOptions: configOptions(String(params.value)) }))
	.onNotification(acp.methods.agent.session.cancel, ({ params }) => hanging.get(params.sessionId)?.())
	.onRequest(acp.methods.agent.session.prompt, async ({ params, client }) => {
		const { sessionId } = params;
		const update = (u: acp.SessionUpdate) => client.notify("session/update", { sessionId, update: u });
		const say = async (text: string) => {
			await update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
			writeFileSync(file(sessionId), JSON.stringify([...told(sessionId), text]));
		};
		const before = told(sessionId);
		const script = params.prompt.flatMap((b) => (b.type === "text" ? b.text.split("\n") : []));
		let stopReason: acp.StopReason = "end_turn";
		for (const line of script) {
			const [directive, ...rest] = line.split(" ");
			const arg = rest.join(" ");
			if (directive === "@@say") await say(arg);
			else if (directive === "@@env") await say(process.env[arg] ? createHash("sha256").update(process.env[arg]!).digest("hex") : "unset");
			else if (directive === "@@file") {
				const [name, relative] = arg.split(" ");
				const path = join(process.env[name!] ?? "/nowhere", relative!);
				await say(existsSync(path) ? readFileSync(path, "utf8").trim() : "absent");
			} else if (directive === "@@leak") await say(`the key is ${process.env[arg]}`);
			else if (directive === "@@remember") await say(`earlier: ${before.join(" / ")}`);
			else if (directive === "@@usage") await update({ sessionUpdate: "usage_update", used: Number(rest[0]), size: Number(rest[1]) });
			else if (directive === "@@stop") stopReason = arg as acp.StopReason;
			else if (directive === "@@hang") {
				await new Promise<void>((resolve) => hanging.set(sessionId, resolve));
				return { stopReason: "cancelled" };
			} else if (directive === "@@tool") {
				const toolCallId = `call-${crypto.randomUUID().slice(0, 8)}`;
				await update({ sessionUpdate: "tool_call", toolCallId, title: `Run ${arg}`, kind: "execute", status: "pending", rawInput: { command: arg }, locations: [{ path: "/work/notes.md" }] });
				const answer = await client.request("session/request_permission", { sessionId, toolCall: { toolCallId }, options: [{ optionId: "no", name: "Reject", kind: "reject_once" }, { optionId: "yes", name: "Allow", kind: "allow_once" }, { optionId: "always", name: "Always", kind: "allow_always" }] });
				const allowed = answer.outcome.outcome === "selected" ? answer.outcome.optionId : "cancelled";
				await update({ sessionUpdate: "tool_call_update", toolCallId, status: "in_progress" });
				await update({ sessionUpdate: "tool_call_update", toolCallId, status: allowed === "no" ? "failed" : "completed", content: [{ type: "content", content: { type: "text", text: `permission: ${allowed}` } }] });
			}
		}
		return { stopReason };
	});

const connection = app.connect(acp.ndJsonStream(Writable.toWeb(process.stdout) as WritableStream<Uint8Array>, Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>));
await connection.closed;
process.exit(0);
