/**
 * "Also send feedback to the Yard team": off by default, what travels when it is on (never who sent it), the form
 * addresses an admin may set, and that the official Yard does not offer it. The routes' access is authz.test.ts's.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { feedback, setting, user } from "../db/schema/index.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";
import { FEEDBACK_TO_YARD_KEY, feedbackToYard, forwardedEntry, forwardToYard, OFFICIAL_FEEDBACK_SUBMIT_URL, retryFeedbackToYard, setFeedbackToYard, validSubmitUrl } from "./feedback-to-yard.ts";

let t: TestApp;
let admin: TestUser;

beforeAll(async () => {
	t = await createTestApp();
	admin = await t.signUp("alex@northport.dev", "Alex Kim");
	await t.deps.db.update(user).set({ isAdmin: true }).where(eq(user.id, admin.id));
});
afterAll(() => t.close());

/** A fetch that records what it was sent. */
function recorder() {
	const sent: { url: string; body: Record<string, unknown> }[] = [];
	const fetcher = (async (url: string, init: RequestInit) => {
		sent.push({ url, body: JSON.parse(String(init.body)) });
		return new Response("{}", { status: 200 });
	}) as unknown as typeof fetch;
	return { sent, fetcher };
}

describe("feedback to the Yard team", () => {
	test("the default form exists on the official instance and stores anonymous submissions in its admin inbox", async () => {
		const original = t.deps.env.PUBLIC_API_URL;
		try {
			t.deps.env.PUBLIC_API_URL = "https://api.useyard.app";
			const form = await t.request("/v1/feedback-forms/yard");
			expect(form.status).toBe(200);
			expect(await form.json()).toMatchObject({ slug: "yard", email: "off" });
			const response = await admin.post("/v1/feedback-forms/yard", { kind: "bug", title: "Forwarded by an install", body: "A problem", name: "Must not be kept", email: "private@example.com", page: "/project/items" });
			expect(response.status).toBe(200);
			const { id } = await response.json() as { id: string };
			const [entry] = await t.deps.db.select().from(feedback).where(eq(feedback.id, id));
			expect(entry).toMatchObject({ userId: null, title: "Forwarded by an install", context: { path: "/project/items" } });
		} finally { t.deps.env.PUBLIC_API_URL = original; }
	});

	test("is off by default, with the official form, and nothing is sent", async () => {
		await t.deps.db.delete(setting).where(eq(setting.key, FEEDBACK_TO_YARD_KEY));
		expect(await feedbackToYard(t.deps)).toEqual({ on: false, submitUrl: OFFICIAL_FEEDBACK_SUBMIT_URL, defaultSubmitUrl: OFFICIAL_FEEDBACK_SUBMIT_URL, official: false });
		const { sent, fetcher } = recorder();
		await forwardToYard(t.deps, { kind: "bug", title: "Export fails", body: "" }, fetcher);
		expect(sent).toEqual([]);
		expect(await json<unknown>(await admin.get("/v1/feedback/destination"))).toEqual({ official: false, yardTeam: false });
	});

	test("when on, the entry goes to the form without who sent it", async () => {
		await setFeedbackToYard(t.deps, { on: true, submitUrl: "https://feedback.example.com/v1/feedback-forms/yard" }, (async () => Response.json({ slug: "yard", email: "optional" })) as unknown as typeof fetch);
		const { sent, fetcher } = recorder();
		const runner = { kind: "own", version: "1.2.3", driver: "docker", os: "linux", arch: "x64", gpu: false, useGpu: false } as never;
		await forwardToYard(t.deps, { kind: "feature", title: "No ffmpeg", body: "Needed for video", area: "environment", context: { path: "/w/product", runner } }, fetcher);
		expect(sent).toHaveLength(0); // delivery runs after the request returns
		await retryFeedbackToYard(t.deps, fetcher);
		expect(sent).toHaveLength(1);
		expect(sent[0]!.url).toBe("https://feedback.example.com/v1/feedback-forms/yard");
		expect(sent[0]!.body).toMatchObject({ kind: "feature", title: "[environment] No ffmpeg", page: "/w/product" });
		expect(String(sent[0]!.body.body)).toStartWith("Needed for video\n\nRunner: ");
		expect(Object.keys(sent[0]!.body).sort()).toEqual(["body", "kind", "page", "title"]);
		expect(await json<unknown>(await admin.get("/v1/feedback/destination"))).toEqual({ official: false, yardTeam: true });

		// An empty address is the official form again; turning it off keeps that.
		expect((await setFeedbackToYard(t.deps, { on: false, submitUrl: "" })).submitUrl).toBe(OFFICIAL_FEEDBACK_SUBMIT_URL);
	});

	test("an unpublished destination is refused and failed deliveries survive for retry", async () => {
		await expect(setFeedbackToYard(t.deps, { on: true }, (async () => new Response("", { status: 404 })) as unknown as typeof fetch)).rejects.toMatchObject({ code: "feedback_destination_unavailable" });
		await setFeedbackToYard(t.deps, { on: true }, (async () => Response.json({ slug: "yard", email: "off" })) as unknown as typeof fetch);
		await forwardToYard(t.deps, { kind: "bug", title: "Retain me", body: "Anonymous details" }, (async () => new Response("", { status: 503 })) as unknown as typeof fetch);
		await retryFeedbackToYard(t.deps); // joins the delivery the forward started
		expect((await feedbackToYard(t.deps)).delivery).toMatchObject({ pending: 1, error: "Error: HTTP 503" });
		const { sent, fetcher } = recorder();
		await retryFeedbackToYard(t.deps, fetcher);
		expect(sent).toHaveLength(1);
		expect(sent[0]!.body.title).toBe("Retain me");
		expect((await feedbackToYard(t.deps)).delivery).toBeUndefined();
	});

	test("only an https feedback form address is taken", async () => {
		expect(validSubmitUrl(OFFICIAL_FEEDBACK_SUBMIT_URL)).toBe(true);
		for (const bad of ["http://api.useyard.app/v1/feedback-forms/yard", "https://user:pw@api.useyard.app/v1/feedback-forms/yard", "https://hooks.example.com/anything", "not a url"]) expect(validSubmitUrl(bad)).toBe(false);
		const res = await admin.put("/v1/admin/feedback/to-yard", { on: true, submitUrl: "https://hooks.example.com/anything" });
		expect(res.status).toBe(400);
		expect((await json(res)).code).toBe("invalid_submit_url");
		expect((await json(await admin.put("/v1/admin/feedback/to-yard", { on: false }))).on).toBe(false);
	});

	test("the official Yard does not offer it: its admins are the Yard team", async () => {
		const official = { ...t.deps, env: { ...t.deps.env, PUBLIC_API_URL: "https://api.useyard.app" } };
		await t.deps.db.insert(setting).values({ key: FEEDBACK_TO_YARD_KEY, value: { on: true } }).onConflictDoUpdate({ target: setting.key, set: { value: { on: true } } });
		expect(await feedbackToYard(official)).toMatchObject({ on: false, official: true });
		await expect(setFeedbackToYard(official, { on: true })).rejects.toMatchObject({ code: "official_instance" });
	});

	test("what is forwarded is cut to the form's limits", () => {
		const entry = forwardedEntry({ kind: "other", title: "x".repeat(300), body: "y".repeat(9000) });
		expect(entry.title).toHaveLength(140);
		expect(entry.body).toHaveLength(5000);
		expect(entry).not.toHaveProperty("page");
	});
});
