import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { ModSetupDto, ModSetupStep, ModWebhookDto } from "@yard/shared/contract";
import "#lib/testing/runes.ts";
import type * as SetupModule from "./mod-setup.svelte.ts";

/*
 * The setup's field and mapping steps (the Jira site, which statuses mean what) and a webhook step waiting for its
 * first event. The API is faked: each call is kept, and answered from `answers` by its path.
 */

const calls: { method: string; path: string; body?: unknown }[] = [];
let answers: Record<string, unknown> = {};
const answer = (method: string) => (path: string, init?: { body?: unknown }) => {
	calls.push({ method, path, body: init?.body });
	const data = answers[`${method} ${path}`];
	return Promise.resolve(data === undefined ? { error: { error: "not here", message: "Not here" }, response: { ok: false, status: 404 } } : { data, response: { ok: true, status: 200 } });
};

mock.module("#lib/api.ts", () => ({ api: { GET: answer("GET"), POST: answer("POST"), PUT: answer("PUT"), PATCH: answer("PATCH"), DELETE: answer("DELETE") }, ApiRequestError, settle, unwrap }));

let ModSetupState: typeof SetupModule.ModSetupState;
beforeAll(async () => {
	({ ModSetupState } = await import("./mod-setup.svelte.ts"));
});
beforeEach(() => {
	calls.length = 0;
	answers = {};
});

const SITE: ModSetupStep = { type: "field", key: "site", label: "Your Jira site", inputs: [{ name: "host", label: "Site", required: true }, { name: "projects", label: "Projects", required: false }] };
const STATUSES: ModSetupStep = { type: "mapping", key: "statuses", label: "Which statuses mean what", from: { label: "Jira status", options: ["To Do", "Done"] }, to: { label: "Yard status", options: ["Ready to start", "Done"] } };
const HOOK: ModSetupStep = { type: "webhook", system: "jira.inbound" };

function setupDto(answersKept: ModSetupDto["answers"] = {}): ModSetupDto {
	return { steps: [SITE, HOOK, STATUSES], secrets: [], networks: [], rateLimitedUntil: null, problems: [], oauth: [], answers: answersKept };
}
function hook(over: Partial<ModWebhookDto> = {}): ModWebhookDto {
	return { id: "hk_1", system: "jira.inbound", url: "https://hooks/x", verify: "hmac-sha256", header: null, hasSecret: true, scope: "workspace", lastAt: null, failCount: 0, lastError: null, createdAt: "2026-12-07T10:00:00Z", ...over };
}
const SETUP = "GET /v1/workspaces/{ws}/mods/{mod}/setup";
const HOOKS = "GET /v1/workspaces/{ws}/mods/{mod}/webhooks";
const ANSWER = "PUT /v1/workspaces/{ws}/mods/{mod}/setup/{key}";

async function loaded(dto = setupDto(), hooks: ModWebhookDto[] = []) {
	answers[SETUP] = dto;
	answers[HOOKS] = { webhooks: hooks };
	const model = new ModSetupState("ws_1", "jira");
	await model.load();
	return model;
}

describe("field steps", () => {
	test("not answered: edited, saved only with its required boxes, then shown as kept", async () => {
		const model = await loaded();
		expect(model.stepDone(0)).toBe(false);
		expect(model.editing(SITE as never)).toBe(true);
		model.setAnswer("site", "projects", "ENG");
		expect(model.canSave(SITE as never)).toBe(false);
		model.setAnswer("site", "host", "acme.atlassian.net");
		expect(model.canSave(SITE as never)).toBe(true);

		answers[ANSWER] = setupDto({ site: { host: "acme.atlassian.net", projects: "ENG" } });
		await model.saveAnswer(SITE as never);
		expect(calls.at(-1)).toMatchObject({ method: "PUT", body: { value: { host: "acme.atlassian.net", projects: "ENG" } } });
		expect(model.stepDone(0)).toBe(true);
		expect(model.editing(SITE as never)).toBe(false);
		expect(model.drafts.site).toBeUndefined();
	});

	test("Change starts from what is kept; Cancel drops the draft", async () => {
		const model = await loaded(setupDto({ site: { host: "acme.atlassian.net" } }));
		model.edit("site");
		expect(model.answer("site")).toEqual({ host: "acme.atlassian.net" });
		model.setAnswer("site", "host", "other.atlassian.net");
		model.cancel("site");
		expect(model.answer("site")).toEqual({ host: "acme.atlassian.net" });
	});

	test("a refused save keeps the draft", async () => {
		const model = await loaded();
		model.setAnswer("site", "host", "acme.atlassian.net");
		await model.saveAnswer(SITE as never);
		expect(model.drafts.site).toEqual({ host: "acme.atlassian.net" });
	});
});

describe("mapping steps", () => {
	test("rows from the step, an added row, and only mapped rows saved", async () => {
		const model = await loaded();
		const step = STATUSES as Extract<ModSetupStep, { type: "mapping" }>;
		expect(model.rows(step)).toEqual([
			{ from: "To Do", to: "" },
			{ from: "Done", to: "" },
		]);
		expect(model.canSave(step)).toBe(false);
		model.newRow = { statuses: " In QA " };
		model.addRow(step);
		model.newRow = { statuses: "Done" };
		model.addRow(step);
		expect(model.rows(step).map((r) => r.from)).toEqual(["To Do", "Done", "In QA"]);
		model.setAnswer("statuses", "In QA", "Done");
		expect(model.canSave(step)).toBe(true);

		answers[ANSWER] = setupDto({ statuses: { "In QA": "Done" } });
		await model.saveAnswer(step);
		expect(calls.at(-1)?.body).toEqual({ value: { "In QA": "Done" } });
		expect(model.stepDone(2)).toBe(true);
	});
});

describe("webhook steps", () => {
	test("none, waiting, received, refused", async () => {
		expect((await loaded()).hookWait("jira.inbound")).toEqual({ state: "none" });
		const waiting = await loaded(setupDto(), [hook()]);
		expect(waiting.hookWait("jira.inbound")).toEqual({ state: "waiting" });
		expect(waiting.waiting).toBe(true);
		expect((await loaded(setupDto(), [hook({ lastAt: "2026-12-07T10:05:00Z" })])).hookWait("jira.inbound")).toEqual({ state: "received", at: "2026-12-07T10:05:00Z" });
		expect((await loaded(setupDto(), [hook({ lastAt: "2026-12-07T10:05:00Z", failCount: 2, lastError: "bad signature" })])).hookWait("jira.inbound")).toEqual({ state: "refused", error: "bad signature" });
	});

	test("while waiting it asks again, and stops once the event came", async () => {
		const model = await loaded(setupDto(), [hook()]);
		calls.length = 0;
		const stop = model.watchHooks(5);
		answers[HOOKS] = { webhooks: [hook({ lastAt: "2026-12-07T10:06:00Z" })] };
		await new Promise((r) => setTimeout(r, 30));
		expect(model.hookWait("jira.inbound").state).toBe("received");
		const asked = calls.filter((c) => c.path.endsWith("/webhooks")).length;
		expect(asked).toBeGreaterThanOrEqual(1);
		await new Promise((r) => setTimeout(r, 30));
		expect(calls.filter((c) => c.path.endsWith("/webhooks")).length).toBe(asked);
		stop();
	});
});
