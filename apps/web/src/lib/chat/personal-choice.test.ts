import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";
import type * as ChoiceModule from "./personal-choice.svelte.ts";
import type * as FeedbackModule from "#lib/feedback/feedback.svelte.ts";

/*
 * The personal-data popover's state: reading a dropped thing's fields, the chip's word, saving a choice on its
 * `PersonalData` (per member), This chat refused before the chat exists, and Report a leak filling in feedback.
 */

const calls: { method: string; path: string; body?: unknown }[] = [];
let entity: unknown = null;
let patchFails = false;
const answer = (method: string) => (path: string, init?: { body?: unknown }) => {
	calls.push({ method, path, body: init?.body });
	if (method === "PATCH" && patchFails) return Promise.resolve({ error: { error: "forbidden", message: "No" }, response: { ok: false, status: 403 } });
	const data = method === "GET" ? entity : {};
	return Promise.resolve(data ? { data, response: { ok: true, status: 200 } } : { error: { error: "not here", message: "Not here" }, response: { ok: false, status: 404 } });
};
mock.module("#lib/api.ts", () => ({ api: { GET: answer("GET"), POST: answer("POST"), PUT: answer("PUT"), PATCH: answer("PATCH"), DELETE: answer("DELETE") }, ApiRequestError, settle, unwrap }));

let PersonalChoices: typeof ChoiceModule.PersonalChoices;
let feedback: typeof FeedbackModule.feedback;
beforeAll(async () => {
	({ PersonalChoices } = await import("./personal-choice.svelte.ts"));
	({ feedback } = await import("#lib/feedback/feedback.svelte.ts"));
});

const toasts: string[] = [];
const make = () => new PersonalChoices({ workspaceId: () => "ws_1", me: () => "usr_ann", toast: (text) => toasts.push(text) });

beforeEach(() => {
	calls.length = 0;
	toasts.length = 0;
	patchFails = false;
	entity = { components: { PersonalData: { data: { fields: ["Contact.email", "Contact.name"], allowed: [], allowedIn: [], never: [] } } } };
});

describe("the personal-data popover", () => {
	test("a dropped thing's hidden fields set the chip's word; one without them has none", async () => {
		const model = make();
		expect(await model.load("contact:1", "cnv_1")).toBe(2);
		expect(model.chipKind("contact:1", undefined)).toBe("2 personal hidden ·");
		entity = { components: {} };
		expect(await model.load("contact:2", "cnv_1")).toBe(0);
		expect(model.chipKind("contact:2", undefined)).toBeNull();
	});

	test("Never is saved for this member and shows as chosen", async () => {
		const model = make();
		await model.load("contact:1", "cnv_1");
		model.show("contact:1", "Ann Lee", "cnv_1", null);
		expect(model.props?.choice).toBe("ask");
		const state = await model.choose("never");
		expect(state?.choice).toBe("never");
		const patch = calls.find((call) => call.method === "PATCH");
		expect((patch?.body as { data: { never: string[] } }).data.never).toEqual(["usr_ann"]);
		expect(model.props?.choice).toBe("never");
	});

	test("This chat lets the chat read them and the chip says so", async () => {
		const model = make();
		await model.load("contact:1", "cnv_1");
		model.show("contact:1", "Ann Lee", "cnv_1", null);
		expect((await model.choose("chat"))?.hidden).toBe(0);
		expect(model.chipKind("contact:1", 2)).toBe("Personal allowed ·");
	});

	test("before the chat exists nothing is saved and This chat is unavailable", async () => {
		const model = make();
		model.show("contact:1", "Ann Lee", null, null);
		expect(model.props?.unavailable.chat).toBeTruthy();
		expect(await model.choose("chat")).toBeNull();
		expect(calls.some((call) => call.method === "PATCH")).toBe(false);
		expect(toasts.length).toBe(1);
	});

	test("a choice that cannot be saved says so", async () => {
		patchFails = true;
		const model = make();
		model.show("contact:1", "Ann Lee", "cnv_1", null);
		expect(await model.choose("never")).toBeNull();
		expect(toasts[0]).toContain("Couldn't save");
	});

	test("Report a leak closes the popover and opens feedback filled in as a bug", () => {
		const model = make();
		model.show("contact:1", "Ann Lee", "cnv_1", null);
		model.report();
		expect(model.open).toBeNull();
		expect(feedback.open).toBe(true);
		expect(feedback.kind).toBe("bug");
		expect(feedback.title).toContain("Ann Lee");
	});
});
