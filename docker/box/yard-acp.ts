#!/usr/bin/env bun
/**
 * The bridge between Yard's "one process, parse its stdout" agents and the Agent Client Protocol's two-way JSON-RPC.
 * Run in the box as `yard-acp [options] -- <agent command…>`, with the prompt on stdin (or `--prompt-file`):
 *
 *   --resume <id>      load this session instead of making one (YARD_ACP_RESUME works too)
 *   --model <id>       ask the session for this model
 *   --key-env <name>   the environment variable holding the person's API key
 *
 * It prints one JSON line per update, which `apps/runner/src/agent/adapters/acp.ts` reads:
 *
 *   {"type":"session","id":"…","model":"…"}
 *   {"type":"text","text":"…"}
 *   {"type":"tool","id":"…","title":"…","kind":"…","status":"…","input":…,"output":…,"content":…,"path":"…"}
 *   {"type":"permission","tool":"…","option":"…"}
 *   {"type":"plan","items":[{"text":"…","status":"…"}]}
 *   {"type":"usage","used":0,"size":0}
 *   {"type":"stop","stopReason":"…","tokens":{…}}
 *   {"type":"error","message":"…","code":"auth_required|session_missing|…"}
 *
 * Permission requests are always allowed: nobody is there to answer, as with the other unattended agents. The agent
 * inherits the environment, the key with it; the key is never printed, and any line that would carry it is scrubbed.
 */
import { spawn } from "node:child_process";
import { readFileSync, writeSync } from "node:fs";
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";

/** ACP's `auth_required` error. */
const AUTH_REQUIRED = -32000;
/** How long the agent gets to end a cancelled prompt. The runner sends SIGKILL at 2 seconds. */
const CANCEL_GRACE_MS = 1_500;
/** How long the agent gets to go after SIGTERM before SIGKILL. */
const KILL_GRACE_MS = 200;

interface Options {
	resume?: string;
	model?: string;
	keyEnv?: string;
	promptFile?: string;
	command: string[];
}

/** `bun` itself takes a `--` that comes first, so the command also starts at the first thing that is not an option. */
function parseArgs(argv: string[]): Options {
	const options: Options = { command: [], resume: process.env.YARD_ACP_RESUME || undefined };
	let i = 0;
	for (; i < argv.length; i += 2) {
		const value = argv[i + 1];
		if (argv[i] === "--resume") options.resume = value;
		else if (argv[i] === "--model") options.model = value;
		else if (argv[i] === "--key-env") options.keyEnv = value;
		else if (argv[i] === "--prompt-file") options.promptFile = value;
		else break;
	}
	options.command = argv.slice(argv[i] === "--" ? i + 1 : i);
	return options;
}

const options = parseArgs(process.argv.slice(2));
const key = options.keyEnv ? process.env[options.keyEnv] : undefined;
const scrub = (text: string) => (key ? text.split(key).join("[redacted]") : text);
const print = (line: Record<string, unknown>) => void writeSync(1, `${scrub(JSON.stringify(line))}\n`);

function errorText(err: unknown): string {
	if (!(err instanceof Error)) return String(err);
	const data = (err as { data?: unknown }).data;
	return data === undefined || data === null ? err.message : `${err.message}: ${(typeof data === "string" ? data : JSON.stringify(data)).slice(0, 500)}`;
}
const codeOf = (err: unknown) => (err as { code?: unknown })?.code;

/** The sign-in an unattended run can do: one that works from the key in the environment, never a terminal's. */
function keyMethod(methods: acp.AuthMethod[] | undefined): string | null {
	if (!key || !options.keyEnv) return null;
	const name = options.keyEnv;
	const usable = (methods ?? []).filter((m) => (m as { type?: string }).type !== "terminal");
	const byEnv = usable.find((m) => (m as { vars?: { name?: string }[] }).vars?.some((v) => v.name === name) || `${m.description ?? ""}`.includes(name));
	return (byEnv ?? usable.find((m) => /api[-_ ]?key/i.test(`${m.id} ${m.name}`)))?.id ?? null;
}

/** The session's model, and what asking for `wanted` takes: `configOptions`, or the older `models` of some agents. */
async function chooseModel(agent: acp.ClientContext, sessionId: string, response: { configOptions?: acp.SessionConfigOption[] | null; models?: unknown } | null | undefined, wanted?: string): Promise<string | undefined> {
	const option = response?.configOptions?.find((o) => o.category === "model" && o.type === "select") as (acp.SessionConfigOption & { type: "select" }) | undefined;
	if (option) {
		if (!wanted || wanted === option.currentValue) return option.currentValue;
		const known = option.options.flatMap((o) => ("options" in o ? o.options : [o])).some((o) => o.value === wanted);
		if (!known) return option.currentValue;
		await agent.request("session/set_config_option", { sessionId, configId: option.id, value: wanted });
		return wanted;
	}
	const models = response?.models as { currentModelId?: string; availableModels?: { modelId: string }[] } | null | undefined;
	if (!models) return undefined;
	if (!wanted || wanted === models.currentModelId || !models.availableModels?.some((m) => m.modelId === wanted)) return models.currentModelId;
	await agent.request("session/set_model", { sessionId, modelId: wanted });
	return wanted;
}

function toolLine(update: acp.ToolCall | acp.ToolCallUpdate): Record<string, unknown> {
	const content = (update.content ?? []).flatMap((c) => (c.type === "content" && c.content.type === "text" ? [c.content.text] : c.type === "diff" ? [`Edited ${c.path}`] : []));
	return { type: "tool", id: update.toolCallId, title: update.title ?? undefined, kind: update.kind ?? undefined, status: update.status ?? undefined, input: update.rawInput ?? undefined, output: update.rawOutput ?? undefined, content: content.length ? content.join("\n") : undefined, path: update.locations?.[0]?.path };
}

async function main(): Promise<number> {
	if (!options.command.length) {
		print({ type: "error", code: "usage", message: "yard-acp: no agent command given (yard-acp -- <command…>)." });
		return 2;
	}
	const prompt = options.promptFile ? readFileSync(options.promptFile, "utf8") : await Bun.stdin.text();
	// Its own process group: a CLI that starts itself through a wrapper (npx, a relaunch) ends with the turn, all of it.
	const child = spawn(options.command[0]!, options.command.slice(1), { stdio: ["pipe", "pipe", "pipe"], env: process.env, detached: true });
	const gone = new Promise<number>((resolve) => {
		child.once("error", (err) => {
			print({ type: "error", code: "spawn_failed", message: `yard-acp: could not start ${options.command[0]}: ${err.message}` });
			resolve(127);
		});
	});
	child.stdin.on("error", () => {});
	child.stderr.setEncoding("utf8").on("data", (chunk: string) => void process.stderr.write(scrub(chunk)));

	let sessionId: string | null = null;
	/** `session/load` replays the conversation as updates: all of that was told in its own turn. */
	let replaying = false;
	let cancelled = false;

	const app = acp
		.client({ name: "yard-acp" })
		.onRequest(acp.methods.client.session.requestPermission, ({ params }) => {
			const choice = params.options.find((o) => o.kind === "allow_always") ?? params.options.find((o) => o.kind === "allow_once");
			print({ type: "permission", tool: params.toolCall.toolCallId, option: choice?.kind ?? null });
			return { outcome: choice ? { outcome: "selected", optionId: choice.optionId } : { outcome: "cancelled" } };
		})
		.onNotification(acp.methods.client.session.update, ({ params }) => {
			if (replaying) return;
			const { update } = params;
			if (update.sessionUpdate === "agent_message_chunk") {
				if (update.content.type === "text") print({ type: "text", text: update.content.text });
			} else if (update.sessionUpdate === "tool_call" || update.sessionUpdate === "tool_call_update") print(toolLine(update));
			else if (update.sessionUpdate === "plan") print({ type: "plan", items: update.entries.map((e) => ({ text: e.content, status: e.status })) });
			else if (update.sessionUpdate === "usage_update") print({ type: "usage", used: update.used, size: update.size });
		});

	const connection = app.connect(acp.ndJsonStream(Writable.toWeb(child.stdin) as WritableStream<Uint8Array>, Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>));
	const { agent } = connection;

	const signalAll = (signal: NodeJS.Signals) => {
		try {
			if (child.pid) process.kill(-child.pid, signal);
		} catch {
			// Already gone.
		}
	};
	let finishing = false;
	const finish = (code: number) => {
		if (finishing) return;
		finishing = true;
		signalAll("SIGTERM");
		setTimeout(() => {
			signalAll("SIGKILL");
			process.exit(code);
		}, KILL_GRACE_MS);
	};
	process.on("SIGTERM", () => {
		if (cancelled) return;
		cancelled = true;
		if (!sessionId) return finish(130);
		void agent.notify("session/cancel", { sessionId }).catch(() => {});
		setTimeout(() => finish(130), CANCEL_GRACE_MS);
	});

	const run = async (): Promise<number> => {
		const init = await agent.request("initialize", {
			protocolVersion: acp.PROTOCOL_VERSION,
			// The agent uses its own tools in the box: nothing is served back to it.
			clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
			clientInfo: { name: "yard-acp", version: "1" },
		});

		let authenticated = false;
		/** Authenticates when the agent asks, once, and only with a method the key in the environment answers. */
		const authed = async <T>(call: () => Promise<T>): Promise<T> => {
			try {
				return await call();
			} catch (err) {
				const methodId = codeOf(err) === AUTH_REQUIRED && !authenticated ? keyMethod(init.authMethods) : null;
				if (!methodId) throw err;
				authenticated = true;
				await agent.request("authenticate", { methodId });
				return call();
			}
		};

		const cwd = process.cwd();
		let response: { configOptions?: acp.SessionConfigOption[] | null; models?: unknown } | null | undefined;
		if (options.resume) {
			const missing = (why: string) => {
				print({ type: "error", code: "session_missing", message: `yard-acp: session ${options.resume} ${why}` });
				return 1;
			};
			if (!init.agentCapabilities?.loadSession) return missing("cannot be loaded: this agent does not load sessions.");
			replaying = true;
			try {
				response = await authed(() => agent.request("session/load", { sessionId: options.resume!, cwd, mcpServers: [] }));
			} catch (err) {
				if (codeOf(err) === AUTH_REQUIRED) throw err;
				return missing(`could not be loaded: ${errorText(err)}`);
			}
			replaying = false;
			sessionId = options.resume;
		} else {
			const made = await authed(() => agent.request("session/new", { cwd, mcpServers: [] }));
			response = made;
			sessionId = made.sessionId;
		}
		const model = await chooseModel(agent, sessionId, response, options.model);
		print({ type: "session", id: sessionId, ...(model ? { model } : {}) });
		if (cancelled) return 130;

		const result = await agent.request("session/prompt", { sessionId, prompt: [{ type: "text", text: prompt }] });
		const tokens = (result as { usage?: unknown }).usage;
		print({ type: "stop", stopReason: result.stopReason, ...(tokens ? { tokens } : {}) });
		return result.stopReason === "cancelled" ? 130 : 0;
	};

	const ran = run().catch((err: unknown) => {
		if (cancelled) return 130;
		print({ type: "error", message: errorText(err), ...(codeOf(err) === AUTH_REQUIRED ? { code: "auth_required" } : {}) });
		return 1;
	});
	finish(await Promise.race([ran, gone]));
	// `finish` ends the process once the agent's group is gone.
	return new Promise<number>(() => {});
}

if (import.meta.main) process.exit(await main());
