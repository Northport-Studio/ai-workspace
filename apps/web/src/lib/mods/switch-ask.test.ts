import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { ModSummary } from "@yard/shared/contract";
import "#lib/testing/runes.ts";
import type * as AskModule from "./switch-ask.svelte.ts";
import type * as ListModule from "./list/mods-list.svelte.ts";
import { answerBody, nameList, switchConflict, switchQuestion } from "./switch-ask.ts";

/*
 * Mod dependencies at a switch: a 409 `mod_needed_by` / `mod_needs_off` becomes a question, the switch waits for the
 * answer and sends again with `confirm` or `withNeeded`; Cancel sends nothing. The API is faked: each PUT is kept and
 * answered from `replies` in turn.
 */

const calls: { method: string; path: string; body?: unknown }[] = [];
let replies: { status: number; body: unknown }[] = [];
let list: unknown = { mods: [] };
const answer = (method: string) => (path: string, init?: { body?: unknown }) => {
	calls.push({ method, path, body: init?.body });
	if (method === "GET") return Promise.resolve({ data: list, response: { ok: true, status: 200 } });
	const next = replies.shift() ?? { status: 404, body: { error: "Not here", code: "not_found" } };
	return Promise.resolve(next.status === 200 ? { data: next.body, response: { ok: true, status: 200 } } : { error: next.body, response: { ok: false, status: next.status } });
};
mock.module("#lib/api.ts", () => ({ api: { GET: answer("GET"), POST: answer("POST"), PUT: answer("PUT"), PATCH: answer("PATCH"), DELETE: answer("DELETE") }, ApiRequestError, settle, unwrap }));

let ModSwitchAsk: typeof AskModule.ModSwitchAsk;
let ModsListState: typeof ListModule.ModsListState;
beforeAll(async () => {
	({ ModSwitchAsk } = await import("./switch-ask.svelte.ts"));
	({ ModsListState } = await import("./list/mods-list.svelte.ts"));
});
beforeEach(() => {
	calls.length = 0;
	replies = [];
});

const mod = (over: Partial<ModSummary> = {}): ModSummary => ({
	id: "checklist",
	name: "Checklist",
	description: "",
	by: "Yard",
	icon: null,
	version: "1.0.0",
	source: "byyard",
	home: "byyard",
	on: true,
	feature: null,
	foldedInto: null,
	installs: [],
	surfaces: [],
	copiedTo: null,
	copiedFrom: null,
	origin: null,
	openDrafts: 0,
	problems: [],
	...over,
});
const neededBy = { status: 409, body: { error: "List digest needs Checklist.", code: "mod_needed_by", mods: [{ id: "list-digest", name: "List digest", on: true }] } };
const needsOff = { status: 409, body: { error: "Digest needs Checklist.", code: "mod_needs_off", mods: [{ id: "checklist", name: "Checklist", on: false }] } };
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("the question", () => {
	test("only the two dependency conflicts are questions", () => {
		expect(switchConflict(new ApiRequestError(409, "mod_needed_by", "x", neededBy.body))).toEqual({ code: "mod_needed_by", mods: neededBy.body.mods });
		expect(switchConflict(new ApiRequestError(409, "mod_exists", "x"))).toBeNull();
		expect(switchConflict(new ApiRequestError(403, "mod_needed_by", "x"))).toBeNull();
		expect(switchConflict(new Error("x"))).toBeNull();
	});

	test("names the mods and offers the right buttons", () => {
		expect(nameList([{ name: "A" }, { name: "B" }, { name: "C" }])).toBe("A, B and C");
		const off = switchQuestion("Checklist", { code: "mod_needed_by", mods: neededBy.body.mods });
		expect(off).toMatchObject({ title: "Turn Checklist off?", confirmLabel: "Turn Checklist off", aloneLabel: null, tone: "danger" });
		expect(off.body).toContain("List digest needs Checklist");
		const on = switchQuestion("Digest", { code: "mod_needs_off", mods: needsOff.body.mods });
		expect(on).toMatchObject({ title: "Digest needs Checklist", confirmLabel: "Turn on both", aloneLabel: "Only Digest" });
		expect(answerBody({ code: "mod_needs_off", mods: [] }, "alone")).toEqual({ withNeeded: false });
		expect(answerBody({ code: "mod_needs_off", mods: [] }, "confirm")).toEqual({ withNeeded: true });
		expect(answerBody({ code: "mod_needed_by", mods: [] }, "confirm")).toEqual({ confirm: true });
	});
});

describe("a switch that asks", () => {
	test("waits for the answer and sends again with it", async () => {
		const ask = new ModSwitchAsk();
		const sent: unknown[] = [];
		let first = true;
		const running = ask.run("Checklist", async (extra) => {
			sent.push(extra);
			if (first) {
				first = false;
				throw new ApiRequestError(409, "mod_needed_by", "x", neededBy.body);
			}
			return "done";
		});
		await tick();
		expect(ask.question?.title).toBe("Turn Checklist off?");
		expect(ask.conflict?.mods.map((m) => m.id)).toEqual(["list-digest"]);
		ask.answer("confirm");
		expect(await running).toEqual({ value: "done", asked: true });
		expect(sent).toEqual([{}, { confirm: true }]);
		expect(ask.question).toBeNull();
	});

	test("Cancel sends nothing more, and other errors pass through", async () => {
		const ask = new ModSwitchAsk();
		let tries = 0;
		const running = ask.run("Checklist", async () => {
			tries++;
			throw new ApiRequestError(409, "mod_needed_by", "x", neededBy.body);
		});
		await tick();
		ask.answer("cancel");
		expect(await running).toBeNull();
		expect(tries).toBe(1);
		await expect(ask.run("Checklist", async () => Promise.reject(new ApiRequestError(500, "boom", "Boom")))).rejects.toThrow("Boom");
	});

	test("the Mods page turns the needed mods on too, and reads the list again", async () => {
		list = { mods: [mod({ id: "digest", name: "Digest", on: false }), mod({ on: false })] };
		const state = new ModsListState("ws_1");
		await state.load();
		replies = [needsOff, { status: 200, body: mod({ id: "digest", name: "Digest", on: true }) }];
		list = { mods: [mod({ id: "digest", name: "Digest", on: true }), mod({ on: true })] };
		const turning = state.turn(state.mods[0]!, "workspace", true);
		await tick();
		expect(state.ask.question?.confirmLabel).toBe("Turn on both");
		state.ask.answer("confirm");
		expect(await turning).toBe(true);
		const puts = calls.filter((c) => c.method === "PUT").map((c) => c.body);
		expect(puts).toEqual([
			{ scope: "workspace", enabled: true },
			{ scope: "workspace", enabled: true, withNeeded: true },
		]);
		expect(calls.at(-1)?.method).toBe("GET");
		expect(state.mods.every((m) => m.on)).toBe(true);
	});

	test("cancelled on the Mods page: nothing changes", async () => {
		list = { mods: [mod()] };
		const state = new ModsListState("ws_1");
		await state.load();
		replies = [neededBy];
		const turning = state.turn(state.mods[0]!, "workspace", false);
		await tick();
		state.ask.answer("cancel");
		expect(await turning).toBe(false);
		expect(state.mods[0]!.on).toBe(true);
	});
});
