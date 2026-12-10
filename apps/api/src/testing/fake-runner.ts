/**
 * A stand-in for a connected runner, for API tests: always online, canvas documents in memory, and agent turns that
 * keep their prompt and end when the test says so. A test that needs more replaces the `links` member it cares about.
 */
import * as Y from "yjs";
import { caps, type TestApp } from "./harness.ts";

export interface FakeRunner {
	/** Prompts of the agent turns that started, in order. */
	prompts: string[];
	/** What ends each turn, in order: the runner's `done` event with the agent's exit code (0 unless given). */
	ends: ((info?: { code?: number }) => void)[];
	/** Sends a runner event to each turn, in order (`{ type: "message", text }`, …). */
	events: ((event: unknown) => void)[];
	/** A canvas document by id, empty until something writes to it. */
	docOf(docId: string): Y.Doc;
}

export interface FakeRunnerOptions {
	/** Each turn ends (exit code 0) as soon as the API listens to it. */
	autoEnd?: boolean;
	/** Agents are resolved as in production (accounts, crews), not as a stand-in. */
	realAgents?: boolean;
}

/** Answers every runner call with `call` (by default `{ ok: true }`). */
export function fakeRunner(t: TestApp, runnerId: string, call: (method: string, params: never) => unknown = () => ({ ok: true }), options: FakeRunnerOptions = {}): FakeRunner {
	const { links, agents, rooms } = t.deps;
	const docs = new Map<string, Y.Doc>();
	const docOf = (docId: string) => docs.get(docId) ?? docs.set(docId, new Y.Doc()).get(docId)!;
	const prompts: string[] = [];
	const ends: FakeRunner["ends"] = [];
	const events: FakeRunner["events"] = [];
	links.isOnline = () => true;
	links.version = () => "0.66.0";
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string, params: never) => call(method, params)) as never;
	links.openStream = (async (_runner: string, _method: string, params: { prompt: string }) => {
		prompts.push(params.prompt);
		const onData = (listener: (event: unknown) => void) => {
			events.push(listener);
			const end = (info?: { code?: number }) => listener({ type: "done", code: info?.code ?? 0 });
			ends.push(end);
			if (options.autoEnd) queueMicrotask(end);
		};
		return { sid: `s${prompts.length}`, runnerId, write() {}, close() {}, onData, onEnd() {} };
	}) as never;
	if (!options.realAgents) {
		agents.resolve = (async () => ({ provider: "fake", model: null, effort: null })) as never;
		agents.beginTurn = (async (_turn: string, _user: string, agent: unknown) => agent) as never;
	}
	rooms.read = (async (docId: string, _runner: string, read: (doc: Y.Doc) => unknown) => read(docOf(docId))) as never;
	rooms.edit = (async (docId: string, _runner: string, change: (doc: Y.Doc) => unknown) => {
		const doc = docOf(docId);
		let result: unknown;
		doc.transact(() => {
			result = change(doc);
		});
		return result;
	}) as never;
	rooms.drop = () => {};
	return { prompts, ends, events, docOf };
}

/** Polls `ok` until it holds, for up to six seconds. */
export async function until(ok: () => boolean | Promise<boolean>, what: string): Promise<void> {
	for (let i = 0; i < 600; i++) {
		if (await ok()) return;
		await Bun.sleep(10);
	}
	throw new Error(`timed out waiting for ${what}`);
}
